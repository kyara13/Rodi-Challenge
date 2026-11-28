"""Modelos del dominio = contrato JSON (docs/contrato-json.md).

Son la única fuente de verdad: los usan el script de corrección, la API y
(vía OpenAPI) los tipos TypeScript del frontend. Cambiar aquí primero y avisar.
"""
from datetime import datetime
from typing import Literal

from pydantic import BaseModel, Field

TirePosition = Literal["FL", "FR", "RL", "RR"]
TireStatus = Literal["ok", "watch", "replace"]
WearPattern = Literal["even", "edges", "center", "inner", "outer"]
Severity = Literal["low", "medium", "high"]
Language = Literal["fr", "es", "ca", "pt", "en"]
CarStatus = Literal["registered", "in_progress", "delivered", "rejected"]  # registrado, en proceso, entregado, rechazado


# ---------- Niveles 1 y 2: flanco ----------
class DotDate(BaseModel):
    week: int = Field(ge=1, le=53)
    year: int
    age_years: int


class Sidewall(BaseModel):
    element: Literal["tire_sidewall"] = "tire_sidewall"
    image: str | None = None
    raw_text: str | None = None
    width_mm: int | None = None
    aspect_ratio: int | None = None
    construction: str | None = None
    rim_inches: int | None = None
    load_index: int | None = None
    load_kg: int | None = None
    speed_rating: str | None = None
    speed_kmh: int | None = None
    brand: str | None = None
    model: str | None = None
    dot: DotDate | None = None
    extra_load: bool | None = None       # XL
    winter: bool | None = None           # M+S / 3PMSF
    age_status: str | None = None        # "ok" < 6 años, "revisar" 6-10, "sustituir" >= 10
    notes: list[str] = []
    confidence: float = 0.0


# ---------- Nivel 3: profundidad ----------
class TreadDepth(BaseModel):
    inner: float | None = None
    center: float | None = None
    outer: float | None = None


class Tread(BaseModel):
    element: Literal["tire_tread"] = "tire_tread"
    images: list[str] = []
    depth_mm: TreadDepth = TreadDepth()
    min_depth_mm: float | None = None
    wear_pattern: WearPattern | None = None
    confidence: float = 0.0
    method: str = "none"                 # "cv" (moneda), "vlm" (IA), "mixed", "manual", "none"
    debug_images: list[str] = []         # URLs /media/... con lo que detectó la cámara (moneda + línea de la banda)
    notes: list[str] = []


class GrooveReading(BaseModel):
    """Una foto de una ranura (una zona): lo que usa la app paso a paso."""
    zone: Literal["inner", "center", "outer"]
    depth_mm: float | None = None
    method: str = "none"
    image: str | None = None             # URL de la foto subida
    debug_image: str | None = None       # URL de la foto con la moneda y la banda marcadas
    quality_warnings: list[str] = []     # borrosa, oscura, reflejos...


# ---------- Nivel 4: rueda completa ----------
class TireResult(BaseModel):
    position: TirePosition
    sidewall: Sidewall | None = None
    tread: Tread | None = None
    status: TireStatus = "ok"
    reasons: list[str] = []
    recommended_actions: list[str] = []
    wear_explanation: str | None = None   # texto para personas: "Desgaste en el lado interior: posible alineación"
    remaining_km_estimate: int | None = None  # km aproximados hasta 1,6 mm


# ---------- Nivel 5: daños ----------
class BBox(BaseModel):
    x: float
    y: float
    w: float
    h: float


class Damage(BaseModel):
    element: Literal["damage"] = "damage"
    number: int
    zone: str
    damage_type: Literal["scratch", "dent", "crack", "chip", "rim_scuff", "other"] = "other"
    description: str = ""
    severity: Severity = "low"
    video_second: float | None = None
    frame: str | None = None
    bbox: BBox | None = None
    confidence: float = 0.0
    status: Literal["pending", "confirmed", "discarded"] = "pending"


# ---------- Presupuesto e inspección ----------
class QuoteLine(BaseModel):
    action: Literal["replace", "repair", "watch", "service"]
    price_code: str
    quantity: int = 1
    unit_price_eur: float
    label: str | None = None             # "Neumático 16\"", en el idioma del cliente
    reason: str | None = None            # el porqué, para recepción y para el cliente


class Vehicle(BaseModel):
    brand: str | None = None
    model: str | None = None
    color: str | None = None


class ActiveCar(BaseModel):
    """Una fila de "Coches en el taller": última entrada de cada matrícula y su estado."""
    plate: str
    brand: str | None = None
    model: str | None = None
    entry_id: str
    entry_at: datetime
    status: CarStatus = "registered"
    status_updated_at: datetime | None = None
    exit_id: str | None = None
    exit_at: datetime | None = None
    tires_replace: int = 0
    damages: int = 0
    client_name: str | None = None


class InspectionRow(BaseModel):
    """Una visita en el historial: entrada o salida de un coche."""
    id: str
    plate: str
    brand: str | None = None
    model: str | None = None
    kind: Literal["entry", "exit"]
    created_at: datetime
    entry_id: str | None = None
    status: CarStatus | None = None
    mechanic: str | None = None
    client_name: str | None = None
    duration_seconds: int | None = None
    tires_replace: int = 0
    damages: int = 0
    total_eur: float = 0.0
    report_sent: bool = False


class PlateState(BaseModel):
    """Qué toca hacer al escanear una matrícula."""
    plate: str
    known: bool = False                      # ya vino alguna vez
    brand: str | None = None
    model: str | None = None
    client_name: str | None = None
    active_entry_id: str | None = None       # tiene una entrada abierta (registrado / en proceso) → toca la salida
    active_status: CarStatus | None = None
    active_since: datetime | None = None
    next_step: Literal["entry", "exit"] = "entry"


class Summary(BaseModel):
    tires_ok: int = 0
    tires_watch: int = 0
    tires_replace: int = 0
    damages: int = 0


class ReportOptions(BaseModel):
    """Lo que el mecánico elige en Ajustes sobre el reporte que recibe recepción."""
    reception_email: str | None = None   # si no, RECEPTION_EMAIL del .env
    include_prices: bool = True
    include_photos: bool = True
    include_whatsapp: bool = True


class Inspection(BaseModel):
    inspection_id: str | None = None
    kind: Literal["entry", "exit"] = "entry"
    plate: str
    vehicle: Vehicle = Vehicle()
    created_at: datetime | None = None
    duration_seconds: int | None = None
    client_language: Language = "es"
    tires: list[TireResult] = []
    damages: list[Damage] = []
    quote: list[QuoteLine] = []
    summary: Summary = Summary()
    mechanic: str | None = None
    client_name: str | None = None
    client_phone: str | None = None
    mechanic_notes: str | None = None
    total_eur: float | None = None
    status: CarStatus | None = None          # solo en la entrada; la salida pone la entrada en "delivered"
    entry_id: str | None = None              # en la salida: la entrada a la que corresponde
    report_options: ReportOptions = ReportOptions()
    # Entrada: el mecánico marca si el cliente acepta el presupuesto.
    # accepted → "En proceso" + correo a recepción · rejected → se guarda como "Rechazado", sin correo
    decision: Literal["accepted", "rejected"] | None = None
