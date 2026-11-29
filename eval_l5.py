"""Run and score level-5 video inspection against the local labelled examples."""
from __future__ import annotations

import hashlib
import json
import re
import time
import unicodedata
from dataclasses import dataclass
from pathlib import Path
from threading import Lock

from rodi import level5
from rodi.schemas import VehicleCheckin

ROOT = Path(__file__).resolve().parent
VIDEO_DIR = ROOT / "data" / "videos-360"
CACHE_DIR = ROOT / "out" / "cache"
CACHE_VERSION = 2
TIME_RE = re.compile(r"(?<!\d)(\d{1,2}):(\d{2})(?:\s*[-–]\s*(\d{1,2}):(\d{2}))?")


@dataclass(frozen=True)
class Label:
    zone: str
    description: str
    severity: str
    t_start: float
    t_end: float


def _plain(text: str) -> str:
    text = unicodedata.normalize("NFKD", text.casefold())
    return "".join(char for char in text if not unicodedata.combining(char))


def _minute_second(minute: str, second: str) -> float:
    return int(minute) * 60 + int(second)


def parse_labels(text: str, duration: float | None = None) -> list[Label]:
    """Parse the markdown-style zone/description/severity/time table in a label file."""
    labels: list[Label] = []
    for raw_line in text.lstrip("\ufeff").splitlines():
        if "|" not in raw_line:
            continue
        columns = [column.strip() for column in raw_line.strip().strip("|").split("|")]
        if len(columns) < 5 or columns[0].strip("# ").lower() in {"", "-"}:
            continue
        zone, description, severity, time_text = columns[1:5]
        if not zone or _plain(zone) == "zona" or set(zone) <= {"-", ":"}:
            continue
        time_plain = _plain(time_text)
        if "todo el video" in time_plain:
            ranges = [(0.0, duration if duration is not None else float("inf"))]
        else:
            ranges = []
            for match in TIME_RE.finditer(time_text):
                start = _minute_second(match.group(1), match.group(2))
                end = (_minute_second(match.group(3), match.group(4))
                       if match.group(3) is not None else start)
                ranges.append((float(start), float(max(start, end))))
        for start, end in ranges:
            labels.append(Label(zone, description, severity, start, end))
    return labels


def _hash_file(path: Path) -> str:
    digest = hashlib.sha256()
    with path.open("rb") as video:
        for block in iter(lambda: video.read(1024 * 1024), b""):
            digest.update(block)
    return digest.hexdigest()


def _inspect_cached(video_path: Path, out_dir: Path):
    """Cache whole-video and frame-window answers by the exact video contents."""
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    cache_path = CACHE_DIR / f"{_hash_file(video_path)}.json"
    original_ask_video = level5.vlm.ask_video
    original_ask_images = level5.vlm.ask_images
    cache_lock = Lock()

    def load_cache() -> dict:
        if cache_path.exists():
            try:
                value = json.loads(cache_path.read_text(encoding="utf-8"))
                if value.get("cache_version") == CACHE_VERSION:
                    return value
            except (OSError, ValueError, TypeError, AttributeError):
                pass
        return {"cache_version": CACHE_VERSION, "video_answer": None, "frame_answers": {}}

    def save_cache(value: dict) -> None:
        cache_path.write_text(json.dumps(value, ensure_ascii=False, indent=2), encoding="utf-8")

    def _cache_key(prompt, kwargs):
        # Same prompt with another model or image size is a different question: don't reuse the answer
        if not kwargs.get("model") and not kwargs.get("max_side"):
            return hashlib.sha256(prompt.encode("utf-8")).hexdigest()  # old key: existing caches still hit
        model = kwargs.get("model") or level5.vlm.GEMINI_MODEL
        return hashlib.sha256(f"{prompt}|{model}|{kwargs.get('max_side')}".encode("utf-8")).hexdigest()

    def serialize(answer):
        return answer.model_dump() if hasattr(answer, "model_dump") else answer

    def validate(answer, schema):
        return schema.model_validate(answer).model_dump() if schema else answer

    def cached_ask_video(prompt, path, schema=None, **kwargs):
        prompt_key = _cache_key(prompt, kwargs)
        with cache_lock:
            value = load_cache()
            if value["video_answer"] is not None and value.get("video_prompt_key") == prompt_key:
                return validate(value["video_answer"], schema)
        answer = original_ask_video(prompt, path, schema=schema, **kwargs)
        with cache_lock:
            value = load_cache()
            value["video_answer"] = serialize(answer)
            value["video_prompt_key"] = prompt_key
            save_cache(value)
        return validate(serialize(answer), schema)

    def cached_ask_images(prompt, images, schema=None, **kwargs):
        prompt_key = _cache_key(prompt, kwargs)
        with cache_lock:
            value = load_cache()
            cached = value["frame_answers"].get(prompt_key)
            if cached is not None:
                return validate(cached, schema)
        answer = original_ask_images(prompt, images, schema=schema, **kwargs)
        with cache_lock:
            value = load_cache()
            cached = value["frame_answers"].get(prompt_key)
            if cached is None:
                cached = serialize(answer)
                value["frame_answers"][prompt_key] = cached
                save_cache(value)
        return validate(cached, schema)

    level5.vlm.ask_video = cached_ask_video
    level5.vlm.ask_images = cached_ask_images
    try:
        return level5.inspect_video(str(video_path), out_dir)
    finally:
        level5.vlm.ask_video = original_ask_video
        level5.vlm.ask_images = original_ask_images


def _zone_keywords(zone: str) -> set[str]:
    words = set(re.findall(r"[a-z]+", _plain(zone)))
    found: set[str] = set()
    aliases = {
        "front": {"delantero", "delantera", "delanteros", "delanteras", "frontal"},
        "rear": {"trasero", "trasera", "traseros", "traseras"},
        "left": {"izquierda", "izquierdo", "izquierdas", "izquierdos", "izq", "izdo"},
        "right": {"derecha", "derecho", "derechas", "derechos", "dcha", "dcho"},
        "door": {"puerta", "puertas"},
        "bumper": {"paragolpes", "parachoques"},
        "wing": {"aleta", "aletas"},
        "hood": {"capo"},
        "roof": {"techo"},
        "rim": {"llanta", "llantas", "rueda", "ruedas"},
        "headlight": {"faro", "faros", "optica", "opticas"},
        "mirror": {"retrovisor", "retrovisores"},
        "tailgate": {"porton"},
    }
    for keyword, variants in aliases.items():
        if words & variants:
            found.add(keyword)
    return found


def _time_gap(a_start: float, a_end: float, b_start: float, b_end: float) -> float:
    if a_end < b_start:
        return b_start - a_end
    if b_end < a_start:
        return a_start - b_end
    return 0.0


def match_damages(predictions, labels: list[Label], tolerance: float = 2.0):
    """Return maximum-cardinality one-to-one prediction/label matches."""
    candidates: list[list[int]] = []
    for prediction in predictions:
        overlaps = []
        p_start, p_end = float(prediction.t_start), float(prediction.t_end)
        p_keywords = _zone_keywords(prediction.zone)
        for label_index, label in enumerate(labels):
            shared = p_keywords & _zone_keywords(label.zone)
            gap = _time_gap(p_start, p_end, label.t_start, label.t_end)
            if shared and gap <= tolerance:
                overlaps.append((gap, -len(shared), label_index))
        candidates.append([item[2] for item in sorted(overlaps)])

    label_to_prediction: dict[int, int] = {}

    def assign(prediction_index: int, seen: set[int]) -> bool:
        for label_index in candidates[prediction_index]:
            if label_index in seen:
                continue
            seen.add(label_index)
            previous = label_to_prediction.get(label_index)
            if previous is None or assign(previous, seen):
                label_to_prediction[label_index] = prediction_index
                return True
        return False

    for prediction_index in sorted(range(len(predictions)), key=lambda i: len(candidates[i])):
        assign(prediction_index, set())

    prediction_to_label = {prediction: label for label, prediction in label_to_prediction.items()}
    matches = sorted(prediction_to_label.items())
    unmatched_predictions = [i for i in range(len(predictions)) if i not in prediction_to_label]
    unmatched_labels = [i for i in range(len(labels)) if i not in label_to_prediction]
    return matches, unmatched_predictions, unmatched_labels


def _scores(true_positive: int, prediction_count: int, label_count: int) -> tuple[float, float, float]:
    precision = true_positive / prediction_count if prediction_count else (1.0 if label_count == 0 else 0.0)
    recall = true_positive / label_count if label_count else 1.0
    f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
    return precision, recall, f1


def _severity_matches(predictions, labels: list[Label], matches: list[tuple[int, int]]) -> int:
    def key(value: str) -> str:
        return re.sub(r"\s+", "-", _plain(value).strip())

    return sum(key(predictions[prediction].severity) == key(labels[label].severity)
               for prediction, label in matches)


def main() -> None:
    videos = sorted(VIDEO_DIR.glob("*.mp4"))
    if not videos:
        print(f"No .mp4 files found in {VIDEO_DIR}")
        return

    totals = {"tp": 0, "predictions": 0, "labels": 0, "severity_matches": 0}
    completed = 0
    for video_path in videos:
        started = time.perf_counter()
        label_path = video_path.with_suffix(".txt")
        try:
            checkin = _inspect_cached(video_path, ROOT / "out" / "l5" / video_path.stem)
        except Exception as error:
            elapsed = time.perf_counter() - started
            print(f"\n{video_path.name}: inspection failed: {type(error).__name__}: {error} "
                  f"(runtime={elapsed:.2f}s)")
            continue

        labels = parse_labels(label_path.read_text(encoding="utf-8-sig")) if label_path.exists() else []
        matches, unmatched_predictions, unmatched_labels = match_damages(checkin.damages, labels)
        precision, recall, f1 = _scores(len(matches), len(checkin.damages), len(labels))
        severity_matches = _severity_matches(checkin.damages, labels, matches)
        totals["tp"] += len(matches)
        totals["severity_matches"] += severity_matches
        totals["predictions"] += len(checkin.damages)
        totals["labels"] += len(labels)
        completed += 1
        elapsed = time.perf_counter() - started

        print(f"\n{video_path.name}: precision={precision:.3f} recall={recall:.3f} F1={f1:.3f} "
              f"(TP={len(matches)}, pred={len(checkin.damages)}, labels={len(labels)}, "
              f"severity matches={severity_matches}/{len(matches)}, runtime={elapsed:.2f}s)")
        for index in unmatched_predictions:
            damage = checkin.damages[index]
            print(f"  Unmatched prediction #{damage.id}: {damage.zone} — {damage.description} "
                  f"[{damage.t_start:g}-{damage.t_end:g}s]")
        for index in unmatched_labels:
            label = labels[index]
            print(f"  Unmatched label: {label.zone} — {label.description} "
                  f"[{label.t_start:g}-{label.t_end:g}s]")

    precision, recall, f1 = _scores(totals["tp"], totals["predictions"], totals["labels"])
    print(f"\nOverall ({completed}/{len(videos)} videos): precision={precision:.3f} "
          f"recall={recall:.3f} F1={f1:.3f} (TP={totals['tp']}, "
          f"pred={totals['predictions']}, labels={totals['labels']}, "
          f"severity matches={totals['severity_matches']}/{totals['tp']})")


if __name__ == "__main__":
    main()
