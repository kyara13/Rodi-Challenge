"""Conexión a PostgreSQL (Tiger Data, local o Docker: solo cambia DATABASE_URL)."""
import os
from contextlib import contextmanager

import psycopg
from dotenv import load_dotenv
from psycopg.rows import dict_row

load_dotenv()

DEFAULT_DATABASE_URL = "postgresql://rodi:rodi@localhost:5432/rodi_vision"
DATABASE_URL = (os.getenv("DATABASE_URL") or "").strip() or DEFAULT_DATABASE_URL


@contextmanager
def get_conn():
    url = (os.getenv("DATABASE_URL") or "").strip() or DATABASE_URL
    with psycopg.connect(url, row_factory=dict_row, connect_timeout=2) as conn:
        yield conn
