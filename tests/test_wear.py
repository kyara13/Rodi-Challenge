"""Historial del dibujo y predicción del desgaste (Tiger Data). Sin base de datos, salvo el último test."""
import os
from datetime import date, timedelta
from pathlib import Path

import pytest

from business.domain.models import Inspection, WearPoint
from business.services import wear_service
from business.services.wear_service import forecast_tire

TODAY = date(2026, 11, 28)
ROOT = Path(__file__).resolve().parents[1]


def point(days_ago: int, mm: float, km: int | None = None, demo: bool = False) -> WearPoint:
    return WearPoint(day=TODAY - timedelta(days=days_ago), min_mm=mm, mileage_km=km, demo=demo)


def test_two_visits_give_rate_dates_and_km():
    f = forecast_tire("RL", [point(365, 6.0, 60000), point(0, 4.0, 75000)])
    assert f.mm_per_month == pytest.approx(0.17, abs=0.01)
    assert abs((f.replace_date - TODAY).days - 183) <= 1
    assert abs((f.legal_date - TODAY).days - 438) <= 1
    assert f.mm_per_10000_km == pytest.approx(1.33, abs=0.01) and f.replace_km == 82500


@pytest.mark.parametrize("points", [[point(0, 5.0)], [point(100, 5.0), point(0, 5.0)]])
def test_no_prediction_without_enough_wear(points):
    f = forecast_tire("FL", points)
    assert f.replace_date is None and f.legal_date is None


def test_new_tire_restarts_the_history():
    f = forecast_tire("FL", [point(380, 6.8), point(190, 3.6), point(2, 6.9)])
    assert f.replaced_since == TODAY - timedelta(days=2) and len(f.points) == 1 and f.replace_date is None


def test_visits_too_close_together_give_no_rate():
    f = forecast_tire("FL", [point(2, 6.9), point(0, 6.8)])
    assert f.mm_per_month is None and f.replace_date is None


def test_already_worn_tire_is_due_on_its_last_visit():
    f = forecast_tire("RR", [point(200, 4.5), point(0, 2.5)])
    assert f.replace_date == TODAY and f.legal_date > TODAY


def test_forecast_adds_the_current_inspection_once_per_day(monkeypatch):
    rows = [{"day": TODAY - timedelta(days=190), "position": "RL", "min_mm": 5.9, "mileage_km": 78950, "demo": True},
            {"day": TODAY, "position": "RL", "min_mm": 3.6, "mileage_km": 89400, "demo": True}]
    monkeypatch.setattr(wear_service.wear_repository, "per_day", lambda plate: rows)
    current = Inspection(plate="4821KLM", tires=[{"position": "RL", "tread": {"depth_mm": {"inner": 3.4, "center": 3.7,
                                                                                         "outer": 3.5},
                                                                            "min_depth_mm": 3.4}}])
    rl = wear_service.forecast("4821KLM", current=current, today=TODAY)[0]
    assert [p.min_mm for p in rl.points] == [5.9, 3.4] and rl.demo and rl.replace_date


def test_wear_endpoint_without_database_returns_empty(tmp_path, monkeypatch):
    from fastapi.testclient import TestClient
    monkeypatch.setenv("DATABASE_URL", "postgresql://x:y@127.0.0.1:1/none")
    import business.media as media
    monkeypatch.setattr(media, "MEDIA_DIR", tmp_path)
    from presentation.api.main import app
    client = TestClient(app)
    assert client.get("/vehicles/1234ABC/wear").json() == []
    assert client.get("/vehicles/dashboard").status_code == 503


@pytest.mark.skipif(not os.getenv("TEST_DATABASE_URL"), reason="TEST_DATABASE_URL: PostgreSQL vacía para probar el SQL")
def test_migration_trigger_and_demo_history_in_postgres(monkeypatch):
    import psycopg

    from persistence import database
    url = os.environ["TEST_DATABASE_URL"]
    sql = ROOT / "persistence" / "sql"
    with psycopg.connect(url, autocommit=True) as conn:
        conn.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public")
        for name in ["schema.sql", "seed.sql", "migration_002_fr_reporte.sql", "migration_003_estado_coche.sql",
                     "migration_004_rechazado.sql", "migration_005_historial_desgaste.sql", "demo_data.sql",
                     "migration_005_historial_desgaste.sql"]:
            conn.execute((sql / name).read_text(encoding="utf-8"))
        assert conn.execute("SELECT count(*), count(DISTINCT tire_id), bool_and(demo) FROM tread_readings").fetchone() \
            == (72, 24, True)
    monkeypatch.setattr(database, "DATABASE_URL", url)
    by_position = {f.position: f for f in wear_service.forecast("4821KLM", today=date(2026, 11, 28))}
    assert by_position["FL"].replaced_since == date(2026, 11, 26) and by_position["FL"].replace_date is None
    assert by_position["RL"].replace_date and by_position["RL"].replace_km and by_position["RL"].demo
