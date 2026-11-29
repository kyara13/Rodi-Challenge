"""Copia los datos que ya teníais en Supabase a la base de datos nueva (Tiger Data).

Uso, desde la carpeta del proyecto con el .venv activado:
    1. En el .env, DATABASE_URL = la de Tiger Data y SUPABASE_URL = la DATABASE_URL antigua de Supabase.
    2. python -m scripts.migrate --init         (crea las tablas en Tiger)
    3. python -m scripts.copy_from_supabase

Se puede ejecutar varias veces: lo que ya está en Tiger no se duplica (ON CONFLICT DO NOTHING).
Cada neumático copiado pasa por el trigger de tires, así que también se llena el historial tread_readings.
"""
import os

import psycopg
from dotenv import load_dotenv
from psycopg.types.json import Jsonb

from rodi.storage import CREATE_SQL

# Los datos de demo (ids 'a0000000-...') no se copian: migrate --init ya los carga en Tiger.
NOT_DEMO = "inspection_id::text NOT LIKE 'a0000000-%%'"

# Orden de las claves foráneas: primero lo que otras tablas referencian
TABLES = [
    ("vehicles", "TRUE", "created_at"),
    ("price_catalog", "TRUE", "code"),
    ("inspections", "id::text NOT LIKE 'a0000000-%%'", "(kind = 'exit'), created_at"),  # entradas antes que salidas
    ("tires", NOT_DEMO, "id"),
    ("damages", NOT_DEMO, "(previous_damage_id IS NOT NULL), number"),
    ("quote_lines", NOT_DEMO, "id"),
    ("media", NOT_DEMO, "created_at"),
    ("rodi_inspections", "TRUE", "id"),
]


def columns(conn: psycopg.Connection, table: str) -> list[str]:
    rows = conn.execute("""SELECT column_name FROM information_schema.columns
                           WHERE table_schema = 'public' AND table_name = %s ORDER BY ordinal_position""",
                        (table,)).fetchall()
    return [r[0] for r in rows]


def adapt(value):
    result = value
    if isinstance(value, (dict, list)):
        result = Jsonb(value)
    return result


def copy_table(source: psycopg.Connection, target: psycopg.Connection, table: str, where: str, order: str) -> int:
    source_cols = columns(source, table)
    common = [c for c in columns(target, table) if c in source_cols]
    copied = 0
    if common:
        col_list = ", ".join(common)
        rows = source.execute(f"SELECT {col_list} FROM {table} WHERE {where} ORDER BY {order}").fetchall()
        placeholders = ", ".join(["%s"] * len(common))
        sql = f"INSERT INTO {table} ({col_list}) VALUES ({placeholders}) ON CONFLICT DO NOTHING"
        for row in rows:
            copied += target.execute(sql, [adapt(v) for v in row]).rowcount
    print(f"OK  {table}: {copied} filas nuevas")
    return copied


def main() -> None:
    load_dotenv()
    source_url = os.getenv("SUPABASE_URL")
    target_url = os.getenv("DATABASE_URL")
    if not source_url or not target_url:
        raise SystemExit("Falta SUPABASE_URL (la antigua) o DATABASE_URL (Tiger Data) en el .env")
    if source_url == target_url:
        raise SystemExit("SUPABASE_URL y DATABASE_URL son la misma base de datos")
    with psycopg.connect(source_url) as source, psycopg.connect(target_url) as target:
        target.execute(CREATE_SQL.format(id_type="SERIAL PRIMARY KEY"))
        for table, where, order in TABLES:
            copy_table(source, target, table, where, order)
        target.execute("""SELECT setval(pg_get_serial_sequence('rodi_inspections', 'id'),
                                        GREATEST((SELECT COALESCE(max(id), 0) FROM rodi_inspections), 1))""")
    print("Datos copiados a Tiger Data.")


if __name__ == "__main__":
    main()
