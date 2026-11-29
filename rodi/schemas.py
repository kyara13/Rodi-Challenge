"""Shared contract for every level. Changes need team approval: all versions plug into these models."""
from typing import Literal

from pydantic import BaseModel, Field

Position = Literal["DI", "DD", "TI", "TD"]  # delantero/trasero izquierdo/derecho
TyreStatus = Literal["ilegal", "cambiar", "planificar", "correcto"]
Severity = Literal["alta", "media-alta", "media", "media-baja", "baja"]

POSITION_NAMES = {
    "DI": "Delantero izquierdo",
    "DD": "Delantero derecho",
    "TI": "Trasero izquierdo",
    "TD": "Trasero derecho",
}


class TyreSpec(BaseModel):
    """Everything the sidewall says (levels 1 and 2)."""

    raw_text: str | None = None
    width_mm: int | None = None
    aspect_ratio: int | None = None  # sidewall height as % of width
    construction: str | None = None  # "R" radial, "ZR", "RF" run-flat, "D" diagonal, "B" bias-belted
    rim_in: int | None = None
    load_index: int | None = None
    load_index_dual: int | None = None  # second index on "91/88" style markings
    load_kg: int | None = None
    speed_symbol: str | None = None
    max_speed_kmh: int | None = None
    dot_code: str | None = None  # full printed DOT string, e.g. "DOT 1UA BEFD11" or "DOT 4B2X 3423"
    dot_week: int | None = None
    dot_year: int | None = None
    age_years: float | None = None
    brand: str | None = None
    model: str | None = None
    mounting_side: str | None = None  # "OUTSIDE" or "INSIDE" on asymmetric tyres
    extra_load: bool | None = None  # XL / Reinforced
    winter: bool | None = None  # M+S or 3PMSF
    runflat: bool | None = None
    prefix: str | None = None  # "P" (P-metric) or "LT" (light truck)
    commercial: bool | None = None  # "C" after the rim: van / light commercial tyre
    load_kg_dual: int | None = None  # max load per tyre when mounted in pairs (115/113)
    age_status: str | None = None  # "ok" < 6 years, "revisar" 6-10, "sustituir" >= 10
    confidence: float = 0.0
    notes: list[str] = Field(default_factory=list)


class TreadDepth(BaseModel):
    """Level 3: groove depth per zone, in mm."""

    inner_mm: float | None = None
    center_mm: float | None = None
    outer_mm: float | None = None
    method: str = "none"  # "cv", "vlm", "mixed", "manual", "none"
    confidence: float = 0.0
    notes: list[str] = Field(default_factory=list)

    def min_mm(self) -> float | None:
        vals = [v for v in (self.inner_mm, self.center_mm, self.outer_mm) if v is not None]
        return min(vals) if vals else None


class TyreResult(BaseModel):
    position: Position
    spec: TyreSpec | None = None
    tread: TreadDepth | None = None
    status: TyreStatus | None = None
    wear_pattern: str | None = None
    remaining_km_estimate: int | None = None


class TyreReport(BaseModel):
    """Level 4: what the customer gets."""

    tyres: list[TyreResult]
    recommendations: list[str]
    summary: str
    generated_at: str | None = None


class Damage(BaseModel):
    id: int
    zone: str
    description: str
    severity: Severity
    t_start: float
    t_end: float
    frame_path: str | None = None
    bbox: list[float] | None = None  # normalized x, y, w, h
    status: Literal["confirmado", "pendiente"] = "pendiente"


class VehicleCheckin(BaseModel):
    """Level 5: workshop check-in sheet."""

    plate: str | None = None
    vehicle: str | None = None
    color: str | None = None
    damages: list[Damage] = Field(default_factory=list)
    notes: list[str] = Field(default_factory=list)
