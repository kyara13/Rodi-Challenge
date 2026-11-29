-- =========================================================
-- Rodi Vision · Esquema de base de datos (PostgreSQL / Tiger Data)
-- Idea: tablas relacionales para lo que se consulta (historial,
-- costes, comparativa entrada/salida) + columna JSONB "raw" con
-- la salida completa del análisis, por si cambia el formato.
-- Las fotos/vídeos NO van en la BD: solo la ruta en el storage.
-- =========================================================

-- ---------- Vehículos ----------
CREATE TABLE vehicles (
    plate        TEXT PRIMARY KEY,             -- matrícula normalizada: "1543LBN"
    brand        TEXT,
    model        TEXT,
    color        TEXT,
    created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Inspecciones (cada visita genera 1 de entrada y, opcionalmente, 1 de salida) ----------
CREATE TABLE inspections (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    plate            TEXT NOT NULL REFERENCES vehicles(plate),
    kind             TEXT NOT NULL CHECK (kind IN ('entry', 'exit')),
    entry_id         UUID REFERENCES inspections(id),  -- si kind='exit', apunta a su entrada
    mileage_km       INTEGER,
    receptionist     TEXT,
    mechanic         TEXT,                      -- quien escanea el coche
    mechanic_notes   TEXT,                      -- nota del mecánico para recepción
    client_name      TEXT,
    client_phone     TEXT,
    client_language  TEXT NOT NULL DEFAULT 'es' CHECK (client_language IN ('fr', 'es', 'ca', 'pt', 'en')),
    report_sent_at   TIMESTAMPTZ,               -- cuándo salió el correo a recepción
    status           TEXT NOT NULL DEFAULT 'registered'   -- en la ENTRADA: estado del coche en el taller
                     CHECK (status IN ('registered', 'in_progress', 'delivered', 'rejected')),
    status_updated_at TIMESTAMPTZ,
    duration_seconds INTEGER,                   -- cronómetro del flujo (<180 s = objetivo Rodi)
    signature_path   TEXT,                      -- imagen de la firma en el storage
    client_agrees    TEXT CHECK (client_agrees IN ('agree', 'agree_with_notes')),
    client_notes     TEXT,
    created_at       TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX idx_inspections_plate ON inspections(plate, created_at DESC);

-- ---------- Neumáticos (4 por inspección) · Niveles 1, 2 y 3 ----------
CREATE TABLE tires (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    inspection_id    UUID NOT NULL REFERENCES inspections(id) ON DELETE CASCADE,
    position         TEXT NOT NULL CHECK (position IN ('FL', 'FR', 'RL', 'RR')),
    -- Nivel 1/2: flanco (ej. 205/55 R16 91V DOT 3423)
    width_mm         INTEGER,
    aspect_ratio     INTEGER,
    construction     TEXT,                      -- 'R'
    rim_inches       INTEGER,
    load_index       INTEGER,
    speed_rating     TEXT,
    brand            TEXT,
    dot_week         INTEGER CHECK (dot_week BETWEEN 1 AND 53),
    dot_year         INTEGER,
    -- Nivel 3: profundidad del dibujo
    depth_inner_mm   NUMERIC(3,1),
    depth_center_mm  NUMERIC(3,1),
    depth_outer_mm   NUMERIC(3,1),
    -- Resultado calculado
    status           TEXT CHECK (status IN ('ok', 'watch', 'replace')),
    wear_pattern     TEXT CHECK (wear_pattern IN ('even', 'edges', 'center', 'inner', 'outer')),
    confidence       NUMERIC(3,2),              -- 0..1, para avisar "revisa a mano"
    manual_override  BOOLEAN NOT NULL DEFAULT false, -- el recepcionista corrigió algún dato
    raw              JSONB,                     -- salida completa del analizador
    UNIQUE (inspection_id, position)
);

-- ---------- Daños de carrocería · Nivel 5 ----------
CREATE TABLE damages (
    id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    inspection_id    UUID NOT NULL REFERENCES inspections(id) ON DELETE CASCADE,
    number           INTEGER NOT NULL,          -- 1, 2, 3... como en la ficha
    zone             TEXT NOT NULL,             -- de una lista fija (ver zones.json): 'front_bumper_left'...
    damage_type      TEXT CHECK (damage_type IN ('scratch', 'dent', 'crack', 'chip', 'rim_scuff', 'other')),
    description      TEXT,
    severity         TEXT CHECK (severity IN ('low', 'medium', 'high')),
    status           TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'confirmed', 'discarded')),
    video_second     NUMERIC(6,2),              -- dónde se ve en el vídeo 360°
    photo_path       TEXT,
    bbox             JSONB,                     -- {"x":..,"y":..,"w":..,"h":..} sobre la foto
    previous_damage_id UUID REFERENCES damages(id), -- en la salida: "ya estaba en la entrada"
    confidence       NUMERIC(3,2),
    raw              JSONB
);

-- ---------- Tarifas orientativas (editables por el taller) ----------
CREATE TABLE price_catalog (
    code         TEXT PRIMARY KEY,              -- 'tire_replace_16', 'alignment', 'scratch_polish'...
    label_es     TEXT NOT NULL,
    label_ca     TEXT,
    label_pt     TEXT,
    label_en     TEXT,
    label_fr     TEXT,
    price_eur    NUMERIC(8,2) NOT NULL
);

-- ---------- Presupuesto / recomendaciones ----------
CREATE TABLE quote_lines (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    inspection_id  UUID NOT NULL REFERENCES inspections(id) ON DELETE CASCADE,
    tire_id        UUID REFERENCES tires(id),
    damage_id      UUID REFERENCES damages(id),
    action         TEXT NOT NULL CHECK (action IN ('replace', 'repair', 'watch', 'service')),
    price_code     TEXT REFERENCES price_catalog(code),
    quantity       INTEGER NOT NULL DEFAULT 1,
    unit_price_eur NUMERIC(8,2),                -- copiado del catálogo en ese momento
    reason         TEXT,                        -- el porqué ("traseras a 2,1 y 2,8 mm...")
    accepted       BOOLEAN NOT NULL DEFAULT false -- el cliente lo aceptó → cuenta como "cambio" en el historial
);

-- ---------- Fotos y vídeos ----------
CREATE TABLE media (
    id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    inspection_id  UUID NOT NULL REFERENCES inspections(id) ON DELETE CASCADE,
    kind           TEXT NOT NULL CHECK (kind IN ('sidewall', 'tread', 'video360', 'damage', 'overview')),
    tire_position  TEXT CHECK (tire_position IN ('FL', 'FR', 'RL', 'RR')),
    path           TEXT NOT NULL,               -- ruta en Supabase Storage / carpeta local
    quality_ok     BOOLEAN,                     -- pasó el filtro de borrosa/oscura
    created_at     TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ---------- Vista para la pantalla de historial ----------
CREATE VIEW vehicle_history AS
SELECT
    v.plate, v.brand, v.model,
    COUNT(DISTINCT i.id) FILTER (WHERE i.kind = 'entry')                    AS visits,
    COUNT(q.id) FILTER (WHERE q.accepted AND q.action = 'replace' AND q.tire_id IS NOT NULL) AS tires_replaced,
    COUNT(q.id) FILTER (WHERE q.accepted)                                   AS total_jobs,
    MAX(i.created_at)                                                       AS last_visit
FROM vehicles v
LEFT JOIN inspections i ON i.plate = v.plate
LEFT JOIN quote_lines q ON q.inspection_id = i.id
GROUP BY v.plate, v.brand, v.model;
