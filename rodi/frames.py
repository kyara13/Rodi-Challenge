"""OpenCV frame sampling and representative damage-frame extraction for level 5."""
from pathlib import Path

import cv2
from PIL import Image


def extract_video_windows(
    video_path: str,
    sample_fps: float = 1.0,
    window_size: int = 6,
    overlap: int = 0,
    max_side: int | None = None,
) -> list[tuple[list[float], list[Image.Image]]]:
    """Sample a video at ``sample_fps`` and return frame windows.

    overlap: frames shared by consecutive windows, so a damage seen at a window edge is also seen
    with its neighbours. max_side: shrink big (4K) frames to this size to keep memory low."""
    if sample_fps <= 0 or window_size <= 0:
        raise ValueError("sample_fps and window_size must be positive")
    overlap = max(0, min(overlap, window_size - 1))

    capture = cv2.VideoCapture(str(video_path))
    if not capture.isOpened():
        raise RuntimeError(f"could not open video: {video_path}")

    samples: list[tuple[float, Image.Image]] = []
    try:
        source_fps = capture.get(cv2.CAP_PROP_FPS)
        if not source_fps or source_fps <= 0:
            raise RuntimeError(f"video has invalid frame rate: {video_path}")

        frame_index = 0
        sample_index = 0
        next_sample_index = 0
        while True:
            ok, frame = capture.read()
            if not ok:
                break
            if frame_index >= next_sample_index:
                timestamp = frame_index / source_fps
                h, w = frame.shape[:2]
                if max_side and max(h, w) > max_side:
                    scale = max_side / max(h, w)
                    frame = cv2.resize(frame, (int(w * scale), int(h * scale)), interpolation=cv2.INTER_AREA)
                rgb = cv2.cvtColor(frame, cv2.COLOR_BGR2RGB)
                samples.append((timestamp, Image.fromarray(rgb)))
                sample_index += 1
                next_sample_index = round(sample_index * source_fps / sample_fps)
            frame_index += 1
    finally:
        capture.release()

    windows = []
    step = window_size - overlap
    for start in range(0, len(samples), step):
        window = samples[start:start + window_size]
        if start > 0 and len(window) <= overlap:
            break  # only frames the previous window already had
        windows.append(([timestamp for timestamp, _ in window], [image for _, image in window]))
    return windows


def save_damage_frames(video_path: str, damages, out_dir: str | Path) -> None:
    """Save the middle frame of every damage time range and set ``frame_path``."""
    output = Path(out_dir)
    output.mkdir(parents=True, exist_ok=True)
    capture = cv2.VideoCapture(str(video_path))
    if not capture.isOpened():
        raise RuntimeError(f"could not open video: {video_path}")

    try:
        fps = capture.get(cv2.CAP_PROP_FPS)
        frame_count = capture.get(cv2.CAP_PROP_FRAME_COUNT)
        duration = frame_count / fps if fps and fps > 0 else None

        for damage in damages:
            middle = max(0.0, (float(damage.t_start) + float(damage.t_end)) / 2)
            if duration is not None:
                middle = min(middle, max(0.0, duration - 0.001))
            capture.set(cv2.CAP_PROP_POS_MSEC, middle * 1000)
            ok, frame = capture.read()
            if not ok and fps and fps > 0:
                frame_index = int(round(middle * fps))
                if frame_count:
                    frame_index = min(frame_index, int(frame_count) - 1)
                capture.set(cv2.CAP_PROP_POS_FRAMES, frame_index)
                ok, frame = capture.read()
            if not ok:
                damage.frame_path = None  # keep the damage, just without a photo
                continue

            frame_path = output / f"damage_{damage.id}.jpg"
            if not cv2.imwrite(str(frame_path), frame):
                raise RuntimeError(f"could not save damage frame: {frame_path}")
            damage.frame_path = str(frame_path)
    finally:
        capture.release()
