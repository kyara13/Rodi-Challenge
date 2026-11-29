-- Lo aplica python -m scripts.migrate (Tiger Data o PostgreSQL). Estado del coche en el taller, guardado en su inspección de ENTRADA:
--   registered  = registrado (escaneado a la entrada)
--   in_progress = en proceso (en reparación)
--   delivered   = entregado (se hizo el vídeo 360° de salida o se marcó a mano)
--   rejected    = rechazado (el cliente no aceptó el presupuesto; ver migration_004)
ALTER TABLE inspections ADD COLUMN IF NOT EXISTS status TEXT NOT NULL DEFAULT 'registered';
ALTER TABLE inspections DROP CONSTRAINT IF EXISTS inspections_status_check;
ALTER TABLE inspections ADD CONSTRAINT inspections_status_check
    CHECK (status IN ('registered', 'in_progress', 'delivered', 'rejected'));
ALTER TABLE inspections ADD COLUMN IF NOT EXISTS status_updated_at TIMESTAMPTZ;
