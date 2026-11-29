# Arquitectura · 3 capas

```
┌──────────────────────────── PRESENTATION ────────────────────────────┐
│  presentation/web  (React PWA: móvil del recepcionista + informe)    │
│  presentation/api  (FastAPI: endpoints REST, solo traduce HTTP ↔ dominio) │
└───────────────────────────────┬───────────────────────────────────────┘
                                │ llama a
┌──────────────────────────── BUSINESS ────────────────────────────────┐
│  domain/     modelos Pydantic = contrato JSON (fuente de verdad)     │
│  analyzers/  visión: flanco (N1-N2), banda (N3), daños 360° (N5)     │
│  rules/      reglas: estado de la rueda, desgaste, antigüedad        │
│  services/   casos de uso: crear inspección, presupuesto, comparar   │
│  ai/         cliente de modelos con visión                           │
└───────────────────────────────┬───────────────────────────────────────┘
                                │ llama a
┌──────────────────────────── PERSISTENCE ─────────────────────────────┐
│  database.py      conexión PostgreSQL                                │
│  repositories/    SQL puro (inspecciones, precios, historial, desgaste) │
│  sql/             schema.sql + seed.sql                              │
└──────────────────────────────────────────────────────────────────────┘
```

**Reglas para no liarla:**
- Las dependencias solo van hacia abajo: presentation → business → persistence.
  Nunca SQL en un router, nunca HTTP en un servicio.
- `scripts/evaluate.py` (corrección de Rodi) usa directamente `business/analyzers`:
  mismo código que la app, sin pasar por la API ni la BD.
- El frontend no conoce la BD: solo habla con la API.

## Quién toca qué

| Carpeta | Responsable |
|---|---|
| `presentation/web` | Kyara |
| `presentation/api` | TODO |
| `business/analyzers` | TODO (análisis de ruedas / daños) |
| `business/rules`, `business/services` | TODO |
| `persistence` | TODO |
