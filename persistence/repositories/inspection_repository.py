"""Acceso a datos de inspecciones. Solo SQL, sin lógica de negocio."""
from psycopg.types.json import Jsonb

from business.domain.models import ActiveCar, Damage, Inspection, InspectionRow, PlateState, QuoteLine, TireResult, Vehicle
from persistence.database import get_conn

_status_column: bool | None = None


def _has_status(conn) -> bool:
    """¿Se ejecutó migration_003_estado_coche.sql? Si no, todo sigue funcionando sin el estado."""
    global _status_column
    if _status_column is None:
        row = conn.execute(
            """SELECT 1 FROM information_schema.columns
               WHERE table_name = 'inspections' AND column_name = 'status'""").fetchone()
        _status_column = row is not None
    return _status_column


def save(inspection: Inspection) -> str:
    with get_conn() as conn:
        conn.execute(
            """INSERT INTO vehicles (plate, brand, model, color) VALUES (%s, %s, %s, %s)
               ON CONFLICT (plate) DO UPDATE SET
                   brand = COALESCE(EXCLUDED.brand, vehicles.brand),
                   model = COALESCE(EXCLUDED.model, vehicles.model),
                   color = COALESCE(EXCLUDED.color, vehicles.color)""",
            (inspection.plate, inspection.vehicle.brand, inspection.vehicle.model, inspection.vehicle.color),
        )
        entry_id = inspection.entry_id if inspection.kind == "exit" else None
        if inspection.kind == "exit" and not entry_id:
            prev = conn.execute(
                "SELECT id FROM inspections WHERE plate = %s AND kind = 'entry' ORDER BY created_at DESC LIMIT 1",
                (inspection.plate,),
            ).fetchone()
            entry_id = prev["id"] if prev else None
        if inspection.kind == "exit" and not entry_id:
            # Una salida sin entrada previa no se puede comparar con nada: se guarda como entrada
            inspection.kind = "entry"
        with_status = _has_status(conn)
        cols = ["plate", "kind", "entry_id", "client_language", "duration_seconds",
                "mechanic", "mechanic_notes", "client_name", "client_phone"]
        vals = [inspection.plate, inspection.kind, entry_id, inspection.client_language, inspection.duration_seconds,
                inspection.mechanic, inspection.mechanic_notes, inspection.client_name, inspection.client_phone]
        if with_status and inspection.kind == "entry":
            cols += ["status", "status_updated_at"]
            status = {"accepted": "in_progress", "rejected": "rejected"}.get(inspection.decision or "",
                                                                               inspection.status or "registered")
            vals += [status, None]
        row = conn.execute(
            f"INSERT INTO inspections ({', '.join(cols)}) VALUES ({', '.join(['%s'] * len(cols))}) RETURNING id",
            vals,
        ).fetchone()
        inspection_id = row["id"]
        # La salida cierra la visita: el coche pasa a "entregado"
        if with_status and inspection.kind == "exit" and entry_id:
            conn.execute("UPDATE inspections SET status = 'delivered', status_updated_at = now() WHERE id = %s",
                         (entry_id,))
        inspection.entry_id = str(entry_id) if entry_id else None

        tire_ids: dict[str, str] = {}
        for t in inspection.tires:
            d = t.tread.depth_mm if t.tread else None
            s = t.sidewall
            r = conn.execute(
                """INSERT INTO tires (inspection_id, position, width_mm, aspect_ratio, construction, rim_inches,
                                      load_index, speed_rating, brand, dot_week, dot_year,
                                      depth_inner_mm, depth_center_mm, depth_outer_mm,
                                      status, wear_pattern, confidence, manual_override, raw)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)
                   RETURNING id""",
                (inspection_id, t.position,
                 s and s.width_mm, s and s.aspect_ratio, s and s.construction, s and s.rim_inches,
                 s and s.load_index, s and s.speed_rating, s and s.brand,
                 s and s.dot and s.dot.week, s and s.dot and s.dot.year,
                 d and d.inner, d and d.center, d and d.outer,
                 t.status, t.tread and t.tread.wear_pattern, t.tread and t.tread.confidence,
                 bool(t.tread and t.tread.method == "manual"),
                 Jsonb(t.model_dump(mode="json"))),
            ).fetchone()
            tire_ids[t.position] = r["id"]

        for dmg in inspection.damages:
            conn.execute(
                """INSERT INTO damages (inspection_id, number, zone, damage_type, description, severity, status,
                                        video_second, photo_path, bbox, confidence, raw)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s)""",
                (inspection_id, dmg.number, dmg.zone, dmg.damage_type, dmg.description, dmg.severity, dmg.status,
                 dmg.video_second, dmg.frame, Jsonb(dmg.bbox.model_dump()) if dmg.bbox else None,
                 dmg.confidence, Jsonb(dmg.model_dump(mode="json"))),
            )

        for q in inspection.quote:
            tire_id = None
            if q.action == "replace":
                tire_id = next((tire_ids[t.position] for t in inspection.tires
                                if q.price_code in t.recommended_actions), None)
            conn.execute(
                """INSERT INTO quote_lines (inspection_id, tire_id, action, price_code, quantity, unit_price_eur, reason,
                                            accepted)
                   VALUES (%s, %s, %s, %s, %s, %s, %s, %s)""",
                (inspection_id, tire_id, q.action, q.price_code if q.unit_price_eur else None,
                 q.quantity, q.unit_price_eur, q.reason, inspection.decision == "accepted"),
            )
    return str(inspection_id)


def get(inspection_id: str) -> Inspection | None:
    with get_conn() as conn:
        i = conn.execute(
            """SELECT i.*, v.brand, v.model, v.color FROM inspections i JOIN vehicles v USING (plate)
               WHERE i.id = %s""", (inspection_id,)).fetchone()
        if not i:
            return None
        tires = conn.execute("SELECT raw FROM tires WHERE inspection_id = %s ORDER BY position", (inspection_id,)).fetchall()
        damages = conn.execute("SELECT raw FROM damages WHERE inspection_id = %s ORDER BY number", (inspection_id,)).fetchall()
        quote = conn.execute(
            """SELECT q.action, COALESCE(q.price_code, '') AS price_code, q.quantity,
                      COALESCE(q.unit_price_eur, 0) AS unit_price_eur, q.reason, p.label_es AS label
               FROM quote_lines q LEFT JOIN price_catalog p ON p.code = q.price_code
               WHERE q.inspection_id = %s""", (inspection_id,)).fetchall()
    return Inspection(
        inspection_id=str(i["id"]), kind=i["kind"], plate=i["plate"],
        vehicle=Vehicle(brand=i["brand"], model=i["model"], color=i["color"]),
        created_at=i["created_at"], duration_seconds=i["duration_seconds"],
        client_language=i["client_language"], mechanic=i.get("mechanic"),
        mechanic_notes=i.get("mechanic_notes"), client_name=i["client_name"], client_phone=i.get("client_phone"),
        tires=[TireResult.model_validate(r["raw"]) for r in tires if r["raw"]],
        damages=[Damage.model_validate(r["raw"]) for r in damages if r["raw"]],
        quote=[QuoteLine(action=q["action"], price_code=q["price_code"], quantity=q["quantity"],
                         unit_price_eur=float(q["unit_price_eur"]), reason=q["reason"], label=q["label"])
               for q in quote],
    )


def latest_entry_damages(plate: str) -> list[Damage]:
    """Daños de la última entrada de esta matrícula (para marcar los NUEVOS en la salida)."""
    with get_conn() as conn:
        rows = conn.execute(
            """SELECT d.raw FROM damages d JOIN inspections i ON i.id = d.inspection_id
               WHERE i.id = (SELECT id FROM inspections WHERE plate = %s AND kind = 'entry'
                             ORDER BY created_at DESC LIMIT 1)
               ORDER BY d.number""", (plate,)).fetchall()
    return [Damage.model_validate(r["raw"]) for r in rows if r["raw"]]


def set_status(entry_id: str, status: str) -> None:
    with get_conn() as conn:
        if not _has_status(conn):
            raise RuntimeError("Falta ejecutar persistence/sql/migration_003_estado_coche.sql (python -m scripts.migrate)")
        conn.execute(
            "UPDATE inspections SET status = %s, status_updated_at = now() WHERE id = %s AND kind = 'entry'",
            (status, entry_id))


def active_cars(limit: int = 30) -> list[ActiveCar]:
    """Última entrada de cada matrícula, con su estado y su salida (si la hay)."""
    with get_conn() as conn:
        status_sql = "e.status, e.status_updated_at" if _has_status(conn) else \
            "CASE WHEN x.id IS NULL THEN 'registered' ELSE 'delivered' END AS status, NULL AS status_updated_at"
        rows = conn.execute(
            f"""SELECT DISTINCT ON (e.plate)
                       e.plate, v.brand, v.model, e.id AS entry_id, e.created_at AS entry_at, e.client_name,
                       {status_sql}, x.id AS exit_id, x.created_at AS exit_at,
                       (SELECT COUNT(*) FROM tires t WHERE t.inspection_id = e.id AND t.status = 'replace') AS tires_replace,
                       (SELECT COUNT(*) FROM damages d WHERE d.inspection_id = e.id) AS damages
                FROM inspections e
                JOIN vehicles v ON v.plate = e.plate
                LEFT JOIN LATERAL (SELECT id, created_at FROM inspections
                                   WHERE entry_id = e.id AND kind = 'exit'
                                   ORDER BY created_at DESC LIMIT 1) x ON true
                WHERE e.kind = 'entry'
                ORDER BY e.plate, e.created_at DESC""").fetchall()
    # Un presupuesto rechazado no es un coche en el taller
    rows = [r for r in rows if r["status"] != "rejected"]
    cars = [ActiveCar(**{**r, "entry_id": str(r["entry_id"]), "exit_id": str(r["exit_id"]) if r["exit_id"] else None})
            for r in rows]
    cars.sort(key=lambda c: c.entry_at, reverse=True)
    return cars[:limit]


def list_recent(plate: str | None = None, limit: int = 100) -> list[InspectionRow]:
    """Historial: todas las entradas y salidas, de la más reciente a la más antigua."""
    with get_conn() as conn:
        status_sql = "i.status" if _has_status(conn) else "NULL AS status"
        where, params = ("WHERE i.plate = %s", [plate]) if plate else ("", [])
        rows = conn.execute(
            f"""SELECT i.id, i.plate, v.brand, v.model, i.kind, i.created_at, i.entry_id, {status_sql},
                       i.mechanic, i.client_name, i.duration_seconds, (i.report_sent_at IS NOT NULL) AS report_sent,
                       (SELECT COUNT(*) FROM tires t WHERE t.inspection_id = i.id AND t.status = 'replace') AS tires_replace,
                       (SELECT COUNT(*) FROM damages d WHERE d.inspection_id = i.id) AS damages,
                       (SELECT COALESCE(SUM(q.unit_price_eur * q.quantity), 0) FROM quote_lines q
                         WHERE q.inspection_id = i.id) AS total_eur
                FROM inspections i JOIN vehicles v ON v.plate = i.plate
                {where}
                ORDER BY i.created_at DESC LIMIT %s""", params + [limit]).fetchall()
    return [InspectionRow(**{**r, "id": str(r["id"]), "entry_id": str(r["entry_id"]) if r["entry_id"] else None,
                             "total_eur": float(r["total_eur"] or 0)}) for r in rows]


def plate_state(plate: str) -> PlateState:
    """Al escanear: ¿es un coche nuevo, uno que vuelve otro día o uno que está ahora en el taller?"""
    with get_conn() as conn:
        v = conn.execute("SELECT brand, model FROM vehicles WHERE plate = %s", (plate,)).fetchone()
        if not v:
            return PlateState(plate=plate)
        status_sql = "e.status" if _has_status(conn) else "'registered' AS status"
        e = conn.execute(
            f"""SELECT e.id, e.created_at, e.client_name, {status_sql},
                       EXISTS (SELECT 1 FROM inspections x WHERE x.entry_id = e.id AND x.kind = 'exit') AS has_exit
                FROM inspections e WHERE e.plate = %s AND e.kind = 'entry'
                ORDER BY e.created_at DESC LIMIT 1""", (plate,)).fetchone()
    state = PlateState(plate=plate, known=True, brand=v["brand"], model=v["model"],
                       client_name=e["client_name"] if e else None)
    if e and not e["has_exit"] and e["status"] in ("registered", "in_progress"):
        state.active_entry_id, state.active_status, state.active_since = str(e["id"]), e["status"], e["created_at"]
        state.next_step = "exit"
    return state


def mark_report_sent(inspection_id: str) -> None:
    with get_conn() as conn:
        conn.execute("UPDATE inspections SET report_sent_at = now() WHERE id = %s", (inspection_id,))


def history() -> list[dict]:
    with get_conn() as conn:
        return conn.execute("SELECT * FROM vehicle_history ORDER BY last_visit DESC NULLS LAST").fetchall()
