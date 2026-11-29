"""Aplica las migraciones a la base de datos del .env (Tiger Data o PostgreSQL local).

Uso, desde C:\\Rodi-Challenge con el .venv activado:
    python -m scripts.migrate            # base de datos que ya tiene schema.sql
    python -m scripts.migrate --init     # base de datos vacía (p. ej. Tiger Data recién creada): esquema + demo

Se puede ejecutar varias veces: cada migración usa IF NOT EXISTS / DROP IF EXISTS.
Si la base de datos tiene TimescaleDB (Tiger Data), el historial del dibujo se convierte en hypertable
y se crea el resumen diario tire_daily. Si no, todo funciona igual con tablas normales.
"""
import os
import sys
from pathlib import Path

import psycopg
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
SQL = ROOT / "persistence" / "sql"
INIT = ["schema.sql", "seed.sql"]
MIGRATIONS = ["migration_002_fr_reporte.sql", "migration_003_estado_coche.sql", "migration_004_rechazado.sql",
              "migration_005_historial_desgaste.sql"]
DEMO = ["demo_data.sql"]
TIMESCALE = [
    "CREATE EXTENSION IF NOT EXISTS timescaledb",
    "SELECT create_hypertable('tread_readings', by_range('time'), if_not_exists => TRUE, migrate_data => TRUE)",
    """CREATE MATERIALIZED VIEW IF NOT EXISTS tire_daily WITH (timescaledb.continuous) AS
       SELECT time_bucket('1 day', time) AS day, plate, position,
              min(depth_mm) AS min_mm, max(mileage_km) AS mileage_km, max(demo::int) AS demo
       FROM tread_readings GROUP BY time_bucket('1 day', time), plate, position WITH NO DATA""",
    "ALTER MATERIALIZED VIEW tire_daily SET (timescaledb.materialized_only = false)",
    """SELECT add_continuous_aggregate_policy('tire_daily', start_offset => NULL, end_offset => INTERVAL '1 hour',
       schedule_interval => INTERVAL '10 minutes', if_not_exists => TRUE)""",
    "CALL refresh_continuous_aggregate('tire_daily', NULL, NULL)",
]


def run_files(conn: psycopg.Connection, names: list[str]) -> None:
    for name in names:
        conn.execute((SQL / name).read_text(encoding="utf-8"))
        print(f"OK  {name}")


def enable_timescale(url: str) -> bool:
    with psycopg.connect(url, autocommit=True) as conn:
        for statement in TIMESCALE:
            try:
                conn.execute(statement)
            except psycopg.Error as e:
                print(f"--  Sin TimescaleDB ({e.diag.message_primary}): el historial usa una tabla normal")
                return False
    print("OK  Tiger Data: tread_readings es hypertable y tire_daily resume cada día")
    return True


def _has_legacy_schema(conn: psycopg.Connection) -> bool:
    has_insp = conn.execute("SELECT to_regclass('public.inspections')").fetchone()[0] is not None
    if not has_insp:
        return False
    has_catalog = conn.execute("SELECT to_regclass('public.price_catalog')").fetchone()[0] is not None
    has_brand = conn.execute(
        "SELECT 1 FROM information_schema.columns WHERE table_schema='public' AND table_name='vehicles' AND column_name='brand'"
    ).fetchone() is not None
    return (not has_catalog) or (not has_brand)


def main() -> None:
    load_dotenv(ROOT / ".env", override=True)
    url = (os.getenv("DATABASE_URL") or "").strip() or "postgresql://rodi:rodi@localhost:5432/rodi_vision"
    init = "--init" in sys.argv
    reset = "--reset" in sys.argv
    with psycopg.connect(url) as conn:
        if reset or (init and _has_legacy_schema(conn)):
            print("--  Reemplazando esquema antiguo incompatible en public...")
            conn.execute("DROP SCHEMA public CASCADE; CREATE SCHEMA public;")
        if init and conn.execute("SELECT to_regclass('public.inspections')").fetchone()[0] is None:
            run_files(conn, INIT)
        elif init:
            run_files(conn, ["seed.sql"])
            print("--  El esquema ya existía: seed actualizado")
        run_files(conn, MIGRATIONS)
        if init:
            run_files(conn, DEMO)
    enable_timescale(url)
    print("Base de datos actualizada.")


if __name__ == "__main__":
    main()
