-- Ejecutar UNA vez (python -m scripts.migrate lo hace solo). Historial del dibujo para predecir el desgaste.
-- Cada ranura medida (interior, centro, exterior) de cada visita de ENTRADA queda como una fila con su fecha.
-- Con Tiger Data (TimescaleDB) scripts/migrate.py convierte la tabla en hypertable y crea el resumen diario
-- tire_daily (continuous aggregate). En PostgreSQL normal o Supabase funciona igual, sin esas dos piezas.
CREATE TABLE IF NOT EXISTS tread_readings (
    time           TIMESTAMPTZ NOT NULL,                 -- fecha de la inspección
    tire_id        UUID NOT NULL REFERENCES tires(id) ON DELETE CASCADE,
    inspection_id  UUID NOT NULL,
    plate          TEXT NOT NULL,
    position       TEXT NOT NULL CHECK (position IN ('FL', 'FR', 'RL', 'RR')),
    zone           TEXT NOT NULL CHECK (zone IN ('inner', 'center', 'outer')),
    depth_mm       REAL NOT NULL,
    mileage_km     INTEGER,
    demo           BOOLEAN NOT NULL DEFAULT false        -- datos inventados de demo_data.sql
);
CREATE INDEX IF NOT EXISTS idx_tread_readings_plate ON tread_readings (plate, time DESC);

-- Cada neumático que se guarda (la app, demo_data.sql o a mano) añade sus 3 lecturas automáticamente
CREATE OR REPLACE FUNCTION record_tread_readings() RETURNS trigger AS $$
DECLARE
    i inspections%ROWTYPE;
BEGIN
    SELECT * INTO i FROM inspections WHERE id = NEW.inspection_id;
    IF i.kind <> 'entry' THEN
        RETURN NEW;
    END IF;
    INSERT INTO tread_readings (time, tire_id, inspection_id, plate, position, zone, depth_mm, mileage_km, demo)
    SELECT i.created_at, NEW.id, i.id, i.plate, NEW.position, z.zone, z.depth, i.mileage_km,
           i.id::text LIKE 'a0000000-%'
    FROM (VALUES ('inner', NEW.depth_inner_mm), ('center', NEW.depth_center_mm), ('outer', NEW.depth_outer_mm))
         AS z(zone, depth)
    WHERE z.depth IS NOT NULL;
    RETURN NEW;
END;
$$ LANGUAGE plpgsql;

DROP TRIGGER IF EXISTS tires_record_tread_readings ON tires;
CREATE TRIGGER tires_record_tread_readings AFTER INSERT ON tires
    FOR EACH ROW EXECUTE FUNCTION record_tread_readings();

-- Lecturas de las visitas que ya estaban guardadas
INSERT INTO tread_readings (time, tire_id, inspection_id, plate, position, zone, depth_mm, mileage_km, demo)
SELECT i.created_at, t.id, i.id, i.plate, t.position, z.zone, z.depth, i.mileage_km, i.id::text LIKE 'a0000000-%'
FROM tires t
JOIN inspections i ON i.id = t.inspection_id AND i.kind = 'entry'
CROSS JOIN LATERAL (VALUES ('inner', t.depth_inner_mm), ('center', t.depth_center_mm), ('outer', t.depth_outer_mm))
     AS z(zone, depth)
WHERE z.depth IS NOT NULL
  AND NOT EXISTS (SELECT 1 FROM tread_readings r WHERE r.tire_id = t.id);
