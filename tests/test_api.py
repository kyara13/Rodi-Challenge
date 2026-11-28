"""La API de la app: medir una ranura, evaluar las 4 ruedas y generar el correo (sin IA ni base de datos)."""
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

FIX = Path(__file__).parent / "fixtures"


@pytest.fixture()
def client(tmp_path, monkeypatch):
    monkeypatch.setenv("DATABASE_URL", "postgresql://x:y@127.0.0.1:1/none")
    import business.media as media
    monkeypatch.setattr(media, "MEDIA_DIR", tmp_path)
    from presentation.api.main import app
    return TestClient(app)


def car(rl_inner=2.1):
    tread = lambda i, c, o: {"depth_mm": {"inner": i, "center": c, "outer": o}, "min_depth_mm": min(i, c, o)}  # noqa: E731
    side = {"width_mm": 205, "aspect_ratio": 55, "rim_inches": 16}
    return {"plate": "1256MNP", "vehicle": {"brand": "Renault", "model": "Clio"}, "client_phone": "600111222",
            "tires": [{"position": "FL", "sidewall": side, "tread": tread(4.6, 4.9, 4.8)},
                      {"position": "FR", "sidewall": side, "tread": tread(4.3, 4.5, 4.4)},
                      {"position": "RL", "sidewall": side, "tread": tread(rl_inner, 2.7, 3.2)},
                      {"position": "RR", "sidewall": side, "tread": tread(2.8, 2.9, 3.0)}],
            "damages": [{"number": 1, "zone": "Paragolpes delantero izquierdo", "description": "Rozaduras", "severity": "medium"}]}


def test_groove_returns_depth_and_detection_image(client):
    with open(FIX / "tread_a1_replace_2_3mm.png", "rb") as f:
        r = client.post("/analyze/groove", params={"zone": "inner", "use_vlm": False}, files={"file": ("inner.png", f, "image/png")})
    body = r.json()
    assert r.status_code == 200 and body["method"] == "cv"
    assert abs(body["depth_mm"] - 2.3) <= 0.5
    assert client.get(body["debug_image"]).status_code == 200


def test_evaluate_gives_status_reason_and_price_without_database(client):
    e = client.post("/inspections/evaluate", json=car()).json()
    rl = next(t for t in e["tires"] if t["position"] == "RL")
    assert rl["status"] == "replace" and "alignment" in rl["recommended_actions"]
    assert "interior" in rl["wear_explanation"]
    tyres = next(q for q in e["quote"] if q["price_code"] == "tire_replace_16")
    assert tyres["quantity"] == 2 and tyres["unit_price_eur"] > 0 and "3 mm" in tyres["reason"]
    assert e["total_eur"] > 0


def test_email_preview_has_plate_reason_and_whatsapp(client):
    html = client.post("/inspections/email-preview", json=car()).text
    assert "1256MNP" in html and "Por qué" in html and "wa.me/34600111222" in html


def test_send_never_fails_without_database_or_email(client):
    r = client.post("/inspections", json=car()).json()
    assert r["status"]["database"].startswith("error") and r["status"]["email"] == "no configurado"
