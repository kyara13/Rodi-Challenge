"""Acceso a datos de inspecciones. Solo SQL, sin lógica de negocio."""
from psycopg.types.json import Jsonb

from business.domain.models import Inspection
from persistence.database import get_conn


def save(inspection: Inspection) -> str:
    with get_conn() as conn:
        conn.execute(
            """INSERT INTO vehicles (plate, brand, model, color) VALUES (%s, %s, %s, %s)
               ON CONFLICT (plate) DO NOTHING""",
            (inspection.plate, inspection.vehicle.brand, inspection.vehicle.model, inspection.vehicle.color),
        )
        row = conn.execute(
            """INSERT INTO inspections (plate, kind, client_language, duration_seconds)
               VALUES (%s, %s, %s, %s) RETURNING id""",
            (inspection.plate, inspection.kind, inspection.client_language, inspection.duration_seconds),
        ).fetchone()
        inspection_id = row["id"]
        for t in inspection.tires:
            d = t.tread.depth_mm if t.tread else None
            conn.execute(
                """INSERT INTO tires (inspection_id, position, depth_inner_mm, depth_center_mm, depth_outer_mm,
                                      status, raw)
                   VALUES (%s, %s, %s, %s, %s, %s, %s)""",
                (inspection_id, t.position, d and d.inner, d and d.center, d and d.outer,
                 t.status, Jsonb(t.model_dump(mode="json"))),
            )
        for dmg in inspection.damages:
            conn.execute(
                """INSERT INTO damages (inspection_id, number, zone, damage_type, description, severity,
                                        video_second, raw)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
                (inspection_id, dmg.number, dmg.zone, dmg.damage_type, dmg.description, dmg.severity,
                 dmg.video_second, Jsonb(dmg.model_dump(mode="json"))),
            )
        # TODO: guardar quote_lines y campos del flanco
    return str(inspection_id)


def history() -> list[dict]:
    with get_conn() as conn:
        return conn.execute("SELECT * FROM vehicle_history ORDER BY last_visit DESC NULLS LAST").fetchall()
