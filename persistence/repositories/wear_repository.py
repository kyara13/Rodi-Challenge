"""Historial del dibujo (tabla tread_readings, hypertable en Tiger Data). Solo SQL, sin lógica de negocio."""
from persistence.database import get_conn

_PER_DAY_TIGER = """SELECT day::date AS day, position, min_mm, mileage_km, demo::bool AS demo
                    FROM tire_daily WHERE plate = %s ORDER BY day"""
_PER_DAY_POSTGRES = """SELECT date_trunc('day', time)::date AS day, position, min(depth_mm) AS min_mm,
                              max(mileage_km) AS mileage_km, bool_or(demo) AS demo
                       FROM tread_readings WHERE plate = %s GROUP BY 1, 2 ORDER BY 1"""


def _exists(conn, relation: str) -> bool:
    return conn.execute("SELECT to_regclass(%s) IS NOT NULL AS ok", (relation,)).fetchone()["ok"]


def backend() -> str:
    with get_conn() as conn:
        return "Tiger Data (TimescaleDB)" if _exists(conn, "tire_daily") else "PostgreSQL"


def per_day(plate: str) -> list[dict]:
    """Por visita (día) y neumático: la ranura más gastada. En Tiger lo lee del resumen diario tire_daily."""
    with get_conn() as conn:
        if not _exists(conn, "tread_readings"):
            return []
        query = _PER_DAY_TIGER if _exists(conn, "tire_daily") else _PER_DAY_POSTGRES
        return conn.execute(query, (plate,)).fetchall()


def plates_with_history() -> list[str]:
    with get_conn() as conn:
        if not _exists(conn, "tread_readings"):
            return []
        return [r["plate"] for r in conn.execute("SELECT DISTINCT plate FROM tread_readings").fetchall()]


def week_counts(days: int, replace_mm: float) -> dict:
    """Coches con entrada, neumáticos por debajo de replace_mm y daños por día en los últimos `days` días."""
    since = f"now() - interval '{int(days)} days'"
    with get_conn() as conn:
        cars = conn.execute(f"""SELECT COUNT(DISTINCT plate) AS n FROM inspections
                                WHERE kind = 'entry' AND created_at >= {since}""").fetchone()["n"]
        if _exists(conn, "tire_daily"):
            worn_sql = f"SELECT COUNT(DISTINCT (plate, position)) AS n FROM tire_daily WHERE day >= {since} AND min_mm < %s"
        elif _exists(conn, "tread_readings"):
            worn_sql = f"SELECT COUNT(DISTINCT (plate, position)) AS n FROM tread_readings WHERE time >= {since} AND depth_mm < %s"
        else:
            worn_sql = None
        worn = conn.execute(worn_sql, (replace_mm,)).fetchone()["n"] if worn_sql else 0
        damages = conn.execute(f"""SELECT i.created_at::date AS day, COUNT(d.id) AS n
                                   FROM inspections i JOIN damages d ON d.inspection_id = i.id
                                   WHERE i.kind = 'entry' AND i.created_at >= {since}
                                   GROUP BY 1""").fetchall()
    return {"cars": cars, "worn": worn, "damages": {r["day"]: r["n"] for r in damages}}
