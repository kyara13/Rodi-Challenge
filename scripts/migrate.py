"""Aplica las migraciones a la base de datos del .env (Supabase o PostgreSQL local).

Uso, desde C:\\Rodi-Challenge con el .venv activado:
    python -m scripts.migrate

Se puede ejecutar varias veces: cada migración usa IF NOT EXISTS / DROP IF EXISTS.
"""
import os
from pathlib import Path

import psycopg
from dotenv import load_dotenv

ROOT = Path(__file__).resolve().parents[1]
MIGRATIONS = ["migration_002_fr_reporte.sql", "migration_003_estado_coche.sql", "migration_004_rechazado.sql"]


def main() -> None:
    load_dotenv(ROOT / ".env", override=True)
    url = os.getenv("DATABASE_URL")
    if not url:
        raise SystemExit("Falta DATABASE_URL en el .env")
    with psycopg.connect(url) as conn:
        for name in MIGRATIONS:
            sql = (ROOT / "persistence" / "sql" / name).read_text(encoding="utf-8")
            conn.execute(sql)
            print(f"OK  {name}")
    print("Base de datos actualizada.")


if __name__ == "__main__":
    main()
