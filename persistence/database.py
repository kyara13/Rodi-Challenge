"""Conexión a PostgreSQL (Tiger Data, local o Docker: solo cambia DATABASE_URL)."""
import os
from contextlib import contextmanager

import psycopg
from dotenv import load_dotenv
from psycopg.rows import dict_row

load_dotenv()

DATABASE_URL = os.getenv("DATABASE_URL", "postgresql://rodi:rodi@localhost:5432/rodi_vision")


@contextmanager
def get_conn():
    with psycopg.connect(DATABASE_URL, row_factory=dict_row) as conn:
        yield conn
