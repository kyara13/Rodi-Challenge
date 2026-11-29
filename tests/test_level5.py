import pytest
import eval_l5
from eval_l5 import parse_labels
from rodi import level5
from rodi.schemas import Damage, VehicleCheckin


def test_duplicate_damages_merge_and_renumber():
    damages = [
        Damage(id=8, zone="Paragolpes delantero, esquina izquierda", description="Rozadura",
               severity="media", t_start=10, t_end=13, status="confirmado"),
        Damage(id=3, zone="paragolpes DELANTERO, esquina izquierda", description="Marca bajo el faro",
               severity="alta", t_start=12, t_end=15, status="pendiente"),
        Damage(id=1, zone="Aleta trasera derecha", description="Rayada", severity="baja",
               t_start=20, t_end=21),
    ]

    merged = level5.merge_duplicate_damages(damages)

    assert len(merged) == 2
    assert [damage.id for damage in merged] == [1, 2]
    front = merged[0]
    assert front.zone.startswith("Paragolpes")
    assert (front.t_start, front.t_end, front.severity, front.status) == (10, 15, "alta", "pendiente")
    assert front.description == "Marca bajo el faro"


def test_parse_label_table_and_multiple_times():
    labels = parse_labels("""FICHA DE ENTRADA
#  | Zona | Desperfecto | Seguridad | Dónde se ve
---|---|---|---|---
1 | Retrovisores (los dos) | Carcasas grises | Media-alta | 0:10-0:14 y 0:46-0:48
2 | Techo | Pintura quemada | Alta | Todo el vídeo
""", duration=60)

    assert len(labels) == 3
    assert (labels[0].zone, labels[0].t_start, labels[0].t_end) == ("Retrovisores (los dos)", 10, 14)
    assert (labels[1].t_start, labels[1].t_end) == (46, 48)
    assert (labels[2].zone, labels[2].t_start, labels[2].t_end) == ("Techo", 0, 60)


def test_inspect_video_calls_whole_video_then_confirms_saved_frame(monkeypatch, tmp_path):
    calls = []
    image_calls = []

    def fake_ask_video(prompt, video_path, schema=None, **kwargs):
        calls.append((prompt, video_path, schema))
        return VehicleCheckin(
            plate="1234 ABC",
            damages=[Damage(id=7, zone="Capó", description="Picotazo", severity="media",
                            t_start=2, t_end=4)],
        ).model_dump()

    def fake_save(video, damages, out):
        for damage in damages:
            frame = tmp_path / f"damage_{damage.id}.jpg"
            frame.write_bytes(b"mock frame")
            damage.frame_path = str(frame)

    def fake_ask_images(prompt, images, schema=None, **kwargs):
        image_calls.append((prompt, images, schema))
        return {"answer": "yes", "bbox": [0.1, 0.2, 0.3, 0.4]}

    monkeypatch.setattr(level5.vlm, "ask_video", fake_ask_video)
    monkeypatch.setattr(level5.vlm, "ask_images", fake_ask_images)
    monkeypatch.setattr(level5.frames, "extract_video_windows", lambda *a, **k: [])
    monkeypatch.setattr(level5.frames, "save_damage_frames", fake_save)

    result = level5.inspect_video("walkaround.mp4", tmp_path)

    assert len(calls) == 1
    assert calls[0][1:] == ("walkaround.mp4", VehicleCheckin)
    assert "reflections, water drops, dirt" in calls[0][0].casefold()
    assert len(image_calls) == 1
    assert image_calls[0][1:] == ([str(tmp_path / "damage_1.jpg")], level5.DamageConfirmation)
    confirmation_prompt = " ".join(image_calls[0][0].casefold().split())
    assert "if you are not sure there is damage, still return the bbox of the area that best matches the described zone" in confirmation_prompt
    assert result.plate == "1234 ABC" and result.damages[0].id == 1
    assert result.damages[0].status == "confirmado"
    assert result.damages[0].bbox == [0.1, 0.2, 0.3, 0.4]


def test_frame_window_pass_merges_complementary_damage(monkeypatch, tmp_path):
    windows = [
        ([0, 1, 2, 3, 4, 5], [object() for _ in range(6)]),
        ([6, 7, 8, 9, 10, 11], [object() for _ in range(6)]),
    ]
    monkeypatch.setattr(level5.frames, "extract_video_windows", lambda *a, **k: windows)
    monkeypatch.setattr(level5.frames, "save_damage_frames", lambda *a, **k: None)
    monkeypatch.setattr(level5.vlm, "ask_video", lambda *a, **k: VehicleCheckin(damages=[
        Damage(id=4, zone="Paragolpes delantero, esquina izquierda", description="Marca",
               severity="baja", t_start=4, t_end=5),
    ]).model_dump())

    window_calls = []
    confirmation_calls = []

    def fake_ask_images(prompt, images, schema=None, **kwargs):
        if schema is level5.DamageBatch:
            window_calls.append((prompt, len(images), schema))
            timestamp = 5 if len(window_calls) == 1 else 6
            return level5.DamageBatch(damages=[Damage(
                id=9, zone="Parachoques delantero, izquierda", description="Rozadura",
                severity="media", t_start=timestamp, t_end=timestamp,
            )]).model_dump()
        confirmation_calls.append((prompt, images, schema))
        return {"answer": "yes", "bbox": [0.2, 0.3, 0.4, 0.2]}

    monkeypatch.setattr(level5.vlm, "ask_images", fake_ask_images)

    result = level5.inspect_video("walkaround.mp4", tmp_path)

    assert len(window_calls) == 2
    assert all(call[1:] == (6, level5.DamageBatch) for call in window_calls)
    assert "3-10" in window_calls[0][0] and "0.000, 1.000, 2.000" in window_calls[0][0]
    assert len(confirmation_calls) == 1
    assert confirmation_calls[0][2] is level5.DamageConfirmation
    assert len(result.damages) == 1
    damage = result.damages[0]
    assert (damage.id, damage.t_start, damage.t_end, damage.severity) == (1, 4, 6, "media")
    assert damage.description == "Rozadura" and damage.status == "confirmado"
    assert damage.bbox == [0.2, 0.3, 0.4, 0.2]


def test_confirmation_drops_reflection_and_dirt_but_keeps_non_yes_pending(monkeypatch, tmp_path):
    answers = {
        1: ("reflection", None),
        2: ("uncertain", [0.1, 0.2, 0.3, 0.4]),
        3: ("no", [0.2, 0.3, 0.25, 0.2]),
        4: ("dirt", None),
    }

    def fake_ask_images(prompt, images, schema=None, **kwargs):
        damage_id = next(identifier for identifier in answers if f"Damage ID: {identifier}" in prompt)
        answer, bbox = answers[damage_id]
        return {"answer": answer, "bbox": bbox}

    monkeypatch.setattr(level5.vlm, "ask_images", fake_ask_images)
    damages = [
        Damage(id=1, zone="Capó", description="Reflejo", severity="baja", t_start=0, t_end=1),
        Damage(id=2, zone="Puerta", description="Marca dudosa", severity="baja", t_start=2, t_end=3),
        Damage(id=3, zone="Aleta", description="No visible", severity="baja", t_start=4, t_end=5),
        Damage(id=4, zone="Puerta", description="Mancha", severity="baja", t_start=6, t_end=7),
    ]

    results = [level5._confirm_damage(damage, tmp_path) for damage in damages]

    assert results[0] == (None, None)
    assert results[1][0].status == "pendiente"
    assert results[1][0].bbox == [0.1, 0.2, 0.3, 0.4]
    assert results[2][0].status == "pendiente"
    assert results[2][0].bbox == [0.2, 0.3, 0.25, 0.2]
    assert results[3] == (None, None)


def test_severity_matches_compare_canonical_label_values():
    predictions = [
        Damage(id=1, zone="Capó", description="abolladura", severity="media-alta", t_start=0, t_end=1),
        Damage(id=2, zone="Techo", description="marca", severity="alta", t_start=2, t_end=3),
    ]
    labels = [
        eval_l5.Label("Capó", "golpe", "Media-alta", 0, 1),
        eval_l5.Label("Techo", "marca", "Baja", 2, 3),
    ]

    assert eval_l5._severity_matches(predictions, labels, [(0, 0), (1, 1)]) == 1


def test_eval_cache_reuses_whole_and_frame_answers(monkeypatch, tmp_path):
    video_path = tmp_path / "sample.mp4"
    video_path.write_bytes(b"video bytes for a stable test hash")
    monkeypatch.setattr(eval_l5, "CACHE_DIR", tmp_path / "cache")
    calls = {"video": 0, "images": 0}

    def fake_ask_video(*args, **kwargs):
        calls["video"] += 1
        return VehicleCheckin(plate="1234 ABC").model_dump()

    def fake_ask_images(*args, **kwargs):
        calls["images"] += 1
        return level5.DamageBatch().model_dump()

    prompts = {"video": "whole video", "images": "frame timestamps 0.000-5.000"}

    def fake_inspect(path, out_dir):
        answer = level5.vlm.ask_video(prompts["video"], path, schema=VehicleCheckin)
        level5.vlm.ask_images(prompts["images"], [], schema=level5.DamageBatch)
        return VehicleCheckin.model_validate(answer)

    monkeypatch.setattr(level5.vlm, "ask_video", fake_ask_video)
    monkeypatch.setattr(level5.vlm, "ask_images", fake_ask_images)
    monkeypatch.setattr(level5, "inspect_video", fake_inspect)

    eval_l5._inspect_cached(video_path, tmp_path / "out")
    eval_l5._inspect_cached(video_path, tmp_path / "out")
    assert calls == {"video": 1, "images": 1}

    prompts["video"] = "whole video with severity calibration"
    eval_l5._inspect_cached(video_path, tmp_path / "out")
    assert calls == {"video": 2, "images": 1}

    prompts["images"] = "frame timestamps 0.000-5.000 with severity calibration"
    eval_l5._inspect_cached(video_path, tmp_path / "out")
    assert calls == {"video": 2, "images": 2}


def test_bbox_accepts_gemini_0_1000_format():
    from rodi.level5 import _normalized_bbox
    box = _normalized_bbox([500, 200, 700, 300])
    assert box == pytest.approx([0.2, 0.5, 0.1, 0.2])
    assert _normalized_bbox([0.1, 0.2, 0.3, 0.4]) == [0.1, 0.2, 0.3, 0.4]
    assert _normalized_bbox([700, 200, 500, 300]) is None
