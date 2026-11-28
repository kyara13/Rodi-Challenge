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
Language = Literal["es", "ca", "pt", "en"]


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
    dot: DotDate | None = None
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


# ---------- Nivel 4: rueda completa ----------
class TireResult(BaseModel):
    position: TirePosition
    sidewall: Sidewall | None = None
    tread: Tread | None = None
    status: TireStatus = "ok"
    reasons: list[str] = []
    recommended_actions: list[str] = []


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


# ---------- Presupuesto e inspección ----------
class QuoteLine(BaseModel):
    action: Literal["replace", "repair", "watch", "service"]
    price_code: str
    quantity: int = 1
    unit_price_eur: float


class Vehicle(BaseModel):
    brand: str | None = None
    model: str | None = None
    color: str | None = None


class Summary(BaseModel):
    tires_ok: int = 0
    tires_watch: int = 0
    tires_replace: int = 0
    damages: int = 0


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
