-- Lo aplica python -m scripts.migrate (Tiger Data o PostgreSQL). Estado "rejected": el cliente no aceptó el presupuesto.
-- La visita queda en el historial, pero no cuenta como coche en el taller ni como trabajo.
ALTER TABLE inspections DROP CONSTRAINT IF EXISTS inspections_status_check;
ALTER TABLE inspections ADD CONSTRAINT inspections_status_check
    CHECK (status IN ('registered', 'in_progress', 'delivered', 'rejected'));
