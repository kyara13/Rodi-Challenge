"""Orquesta un caso de uso completo: analizar → aplicar reglas → presupuestar → guardar."""
from business.domain.models import Inspection, Summary
from business.rules import tire_rules
from business.services import quote_service
from persistence.repositories import inspection_repository


def build_and_save(inspection: Inspection) -> Inspection:
    inspection.tires = [tire_rules.evaluate(t) for t in inspection.tires]
    inspection.quote = quote_service.build_quote(inspection)
    inspection.summary = Summary(
        tires_ok=sum(t.status == "ok" for t in inspection.tires),
        tires_watch=sum(t.status == "watch" for t in inspection.tires),
        tires_replace=sum(t.status == "replace" for t in inspection.tires),
        damages=len(inspection.damages),
    )
    inspection.inspection_id = inspection_repository.save(inspection)
    return inspection
