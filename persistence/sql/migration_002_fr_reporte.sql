-- Lo aplica python -m scripts.migrate (Tiger Data o PostgreSQL) si la base de datos ya existía antes de este cambio.
-- Añade: francés, datos del mecánico y del correo a recepción, y el porqué de cada línea del presupuesto.
ALTER TABLE inspections ADD COLUMN IF NOT EXISTS mechanic TEXT;
ALTER TABLE inspections ADD COLUMN IF NOT EXISTS mechanic_notes TEXT;
ALTER TABLE inspections ADD COLUMN IF NOT EXISTS client_phone TEXT;
ALTER TABLE inspections ADD COLUMN IF NOT EXISTS report_sent_at TIMESTAMPTZ;
ALTER TABLE inspections DROP CONSTRAINT IF EXISTS inspections_client_language_check;
ALTER TABLE inspections ADD CONSTRAINT inspections_client_language_check
    CHECK (client_language IN ('fr', 'es', 'ca', 'pt', 'en'));

ALTER TABLE price_catalog ADD COLUMN IF NOT EXISTS label_fr TEXT;
UPDATE price_catalog SET label_fr = CASE code
    WHEN 'tire_replace_15' THEN 'Pneu 15"'
    WHEN 'tire_replace_16' THEN 'Pneu 16"'
    WHEN 'tire_replace_17' THEN 'Pneu 17"'
    WHEN 'tire_replace_18' THEN 'Pneu 18"'
    WHEN 'alignment' THEN 'Parallélisme'
    WHEN 'pressure_check' THEN 'Contrôle de pression'
    WHEN 'scratch_polish' THEN 'Polissage de rayure'
    ELSE label_fr END;

ALTER TABLE quote_lines ADD COLUMN IF NOT EXISTS reason TEXT;
