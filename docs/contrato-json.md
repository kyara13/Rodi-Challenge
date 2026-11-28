# Rodi Vision · Contrato JSON entre análisis y app

Regla de oro: **el script de corrección y la API devuelven exactamente estos objetos**.
Así lo que corrige Rodi y lo que pinta la app salen del mismo código.

Convenciones:
- Claves en inglés y `snake_case`. Los textos que ve el usuario se traducen en la app (i18n), no aquí.
- Medidas en mm con 1 decimal. Fechas en ISO 8601.
- Si un campo no se ha podido detectar → `null` (nunca inventar), y `confidence` baja.
- Posiciones de rueda: `FL` delantera izq., `FR` delantera dcha., `RL` trasera izq., `RR` trasera dcha.

---

## 1. Neumático: flanco (Niveles 1 y 2)

`POST /analyze/sidewall` (imagen) → o el script con una foto de flanco

```json
{
  "element": "tire_sidewall",
  "image": "flanc_01.jpg",
  "raw_text": "205/55 R16 91V DOT 3423",
  "width_mm": 205,
  "aspect_ratio": 55,
  "construction": "R",
  "rim_inches": 16,
  "load_index": 91,
  "load_kg": 615,
  "speed_rating": "V",
  "speed_kmh": 240,
  "brand": "Michelin",
  "dot": { "week": 34, "year": 2023, "age_years": 3 },
  "confidence": 0.92
}
```

## 2. Neumático: profundidad (Nivel 3)

`POST /analyze/tread` (1–3 imágenes de la banda) → o el script

```json
{
  "element": "tire_tread",
  "images": ["banda_01.jpg", "banda_02.jpg"],
  "depth_mm": { "inner": 4.6, "center": 4.9, "outer": 4.4 },
  "min_depth_mm": 4.4,
  "wear_pattern": "even",
  "confidence": 0.81
}
```

`wear_pattern`: `even` | `edges` (falta presión) | `center` (exceso presión) | `inner` / `outer` (alineación).

## 3. Neumático completo en la inspección (Nivel 4)

Lo que la app guarda/pinta por rueda = flanco + banda + veredicto:

```json
{
  "position": "RL",
  "sidewall": { "...": "objeto del punto 1" },
  "tread":    { "...": "objeto del punto 2" },
  "status": "replace",
  "reasons": ["below_3mm", "uneven_wear_inner"],
  "recommended_actions": ["tire_replace_16", "alignment"]
}
```

Reglas de `status` (ajustables en un único archivo de config):
- `replace` → profundidad mínima < 1,6 mm (mínimo legal UE) o recomendación del taller (< 3 mm), o edad DOT muy alta.
- `watch` → entre 3 y 4 mm, o desgaste irregular.
- `ok` → resto.

## 4. Daño de carrocería (Nivel 5)

`POST /analyze/video360` (vídeo) → lista de daños

```json
{
  "element": "damage",
  "number": 1,
  "zone": "rear_bumper_right",
  "damage_type": "dent",
  "description": "Paragolpes hundido bajo el piloto",
  "severity": "high",
  "video_second": 22.5,
  "frame": "frame_0225.jpg",
  "bbox": { "x": 0.41, "y": 0.55, "w": 0.18, "h": 0.12 },
  "confidence": 0.77
}
```

`zone` sale de una **lista fija** (`zones.json`) que la app mapea a un punto del coche 3D:
`front_bumper_left`, `front_bumper_center`, `front_bumper_right`, `hood`, `roof`, `windshield`,
`front_door_left`, `rear_door_left`, `front_door_right`, `rear_door_right`,
`front_fender_left`, `front_fender_right`, `rear_fender_left`, `rear_fender_right`,
`tailgate`, `rear_bumper_left`, `rear_bumper_center`, `rear_bumper_right`,
`mirror_left`, `mirror_right`, `rim_FL`, `rim_FR`, `rim_RL`, `rim_RR`, `headlight_left`,
`headlight_right`, `taillight_left`, `taillight_right`.

`bbox` va normalizado (0–1) para dibujar el círculo rojo sobre la foto sea cual sea su tamaño.

## 5. Inspección completa (lo que consume la pantalla de informe)

```json
{
  "inspection_id": "uuid",
  "kind": "entry",
  "plate": "1543LBN",
  "vehicle": { "brand": "Renault", "model": "Clio", "color": "Azul" },
  "created_at": "2026-11-28T13:05:00+01:00",
  "duration_seconds": 162,
  "client_language": "pt",
  "tires": [ { "position": "FL", "...": "objeto del punto 3" } ],
  "damages": [ { "number": 1, "...": "objeto del punto 4" } ],
  "quote": [
    { "action": "replace", "price_code": "tire_replace_16", "quantity": 2, "unit_price_eur": 95.0 },
    { "action": "service", "price_code": "alignment", "quantity": 1, "unit_price_eur": 45.0 }
  ],
  "summary": { "tires_ok": 2, "tires_watch": 0, "tires_replace": 2, "damages": 2 }
}
```

Precios = **orientativos**, salen de la tabla `price_catalog`, no del análisis.
