"""Check-in / check-out storage by plate (extra: "was this scratch already there?" across visits).

DATABASE_URL in .env: postgres(ql)://... (Tiger Data / PostgreSQL, needs psycopg) or empty for a local SQLite file.
One table, JSON columns as text, so the same SQL runs on both.
"""
import json
import os
import re
import sqlite3
from datetime import datetime, timezone
from pathlib import Path
from typing import Literal

from dotenv import load_dotenv
from pydantic import BaseModel

from rodi.schemas import TyreReport, VehicleCheckin

load_dotenv()

DEFAULT_SQLITE_PATH = "out/rodi.db"
Stage = Literal["entrada", "salida"]
PLATE_RE = re.compile(r"^[A-Z0-9]{4,8}$")

CREATE_SQL = """CREATE TABLE IF NOT EXISTS rodi_inspections (
    id {id_type},
    plate VARCHAR(20) NOT NULL,
    stage VARCHAR(10) NOT NULL,
    created_at VARCHAR(40) NOT NULL,
    tyre_report TEXT,
    vehicle_checkin TEXT,
    reception TEXT
)"""


class Inspection(BaseModel):
    id: int
    plate: str
    stage: Stage
    created_at: datetime
    tyre_report: TyreReport | None = None
    vehicle_checkin: VehicleCheckin | None = None
    reception: dict | None = None


def normalize_plate(plate: str) -> str:
    return re.sub(r"[\s\-]", "", plate or "").upper()


def is_valid_plate(plate: str) -> bool:
    return bool(PLATE_RE.match(normalize_plate(plate)))


def _connect(url: str | None = None):
    """Returns (connection, placeholder)."""
    url = url if url is not None else (os.getenv("DATABASE_URL") or "")
    if url.startswith(("postgres://", "postgresql://")):
        import psycopg

        conn = psycopg.connect(url.replace("postgresql+psycopg://", "postgresql://"), connect_timeout=8)
        with conn.cursor() as cur:
            cur.execute(CREATE_SQL.format(id_type="SERIAL PRIMARY KEY"))
        conn.commit()
        return conn, "%s"
    path = url.removeprefix("sqlite:///") if url.startswith("sqlite:///") else DEFAULT_SQLITE_PATH
    Path(path).parent.mkdir(parents=True, exist_ok=True)
    conn = sqlite3.connect(path)
    conn.execute(CREATE_SQL.format(id_type="INTEGER PRIMARY KEY AUTOINCREMENT"))
    conn.commit()
    return conn, "?"


def save_inspection(plate: str, stage: Stage, report: TyreReport | None = None,
                    checkin: VehicleCheckin | None = None, reception: dict | None = None,
                    url: str | None = None) -> int:
    values = (
        normalize_plate(plate),
        stage,
        datetime.now(timezone.utc).isoformat(),
        report.model_dump_json() if report else None,
        checkin.model_dump_json() if checkin else None,
        json.dumps(reception, ensure_ascii=False) if reception else None,
    )
    conn, ph = _connect(url)
    try:
        cur = conn.cursor()
        sql = ("INSERT INTO rodi_inspections (plate, stage, created_at, tyre_report, vehicle_checkin, reception) "
               f"VALUES ({', '.join([ph] * 6)})")
        if ph == "%s":
            cur.execute(sql + " RETURNING id", values)
            new_id = cur.fetchone()[0]
        else:
            cur.execute(sql, values)
            new_id = cur.lastrowid
        conn.commit()
        return int(new_id)
    finally:
        conn.close()


def latest_inspection(plate: str, stage: Stage, url: str | None = None) -> Inspection | None:
    conn, ph = _connect(url)
    try:
        cur = conn.cursor()
        cur.execute("SELECT id, plate, stage, created_at, tyre_report, vehicle_checkin, reception "
                    f"FROM rodi_inspections WHERE plate = {ph} AND stage = {ph} "
                    "ORDER BY created_at DESC, id DESC LIMIT 1", (normalize_plate(plate), stage))
        row = cur.fetchone()
    finally:
        conn.close()
    if not row:
        return None
    id_, plate_, stage_, created, report, checkin, reception = row
    return Inspection(
        id=id_, plate=plate_, stage=stage_, created_at=created,
        tyre_report=TyreReport.model_validate_json(report) if report else None,
        vehicle_checkin=VehicleCheckin.model_validate_json(checkin) if checkin else None,
        reception=json.loads(reception) if reception else None,
    )
