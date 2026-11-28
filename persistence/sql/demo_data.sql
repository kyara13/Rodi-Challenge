-- =========================================================
-- Rodi Vision · Datos de DEMO (inventados, no son datos de Rodi)
-- Ejecutar DESPUÉS de schema.sql y seed.sql.
-- Se puede volver a ejecutar: primero borra los datos de demo.
-- =========================================================

-- Limpieza de una ejecución anterior
DELETE FROM inspections WHERE plate IN ('4821KLM', '7390JHB', '1256MNP', '9043LCD');
DELETE FROM vehicles WHERE plate IN ('4821KLM', '7390JHB', '1256MNP', '9043LCD');

-- ---------- Vehículos ----------
INSERT INTO vehicles (plate, brand, model, color) VALUES
  ('4821KLM', 'Seat',    'León',     'Gris'),
  ('7390JHB', 'Toyota',  'Corolla',  'Blanco'),
  ('1256MNP', 'Renault', 'Clio',     'Azul'),
  ('9043LCD', 'Peugeot', '3008',     'Negro');

-- ---------- Inspecciones ----------
-- Seat León: 3 visitas (historial largo). La última con entrada + salida.
INSERT INTO inspections (id, plate, kind, entry_id, mileage_km, receptionist, client_name, client_language, duration_seconds, client_agrees, created_at) VALUES
  ('a0000000-0000-0000-0000-000000000001', '4821KLM', 'entry', NULL, 61200, 'Laura', 'Marc Puig', 'ca', 171, 'agree', '2025-11-14 09:12+01'),
  ('a0000000-0000-0000-0000-000000000002', '4821KLM', 'entry', NULL, 78950, 'Laura', 'Marc Puig', 'ca', 158, 'agree', '2026-05-20 10:30+02'),
  ('a0000000-0000-0000-0000-000000000003', '4821KLM', 'entry', NULL, 89400, 'Jordi', 'Marc Puig', 'ca', 149, 'agree', '2026-11-26 08:45+01'),
  ('a0000000-0000-0000-0000-000000000004', '4821KLM', 'exit',  'a0000000-0000-0000-0000-000000000003', 89412, 'Jordi', 'Marc Puig', 'ca', 95, 'agree', '2026-11-26 17:20+01');

-- Toyota Corolla: entrada + salida con un daño NUEVO en la salida (demo "¿esta raya ya estaba?")
INSERT INTO inspections (id, plate, kind, entry_id, mileage_km, receptionist, client_name, client_language, duration_seconds, client_agrees, client_notes, created_at) VALUES
  ('a0000000-0000-0000-0000-000000000005', '7390JHB', 'entry', NULL, 45300, 'Laura', 'Ana Ferreira', 'pt', 166, 'agree', NULL, '2026-11-27 09:05+01'),
  ('a0000000-0000-0000-0000-000000000006', '7390JHB', 'exit',  'a0000000-0000-0000-0000-000000000005', 45310, 'Laura', 'Ana Ferreira', 'pt', 102, 'agree_with_notes', 'Rozadura nueva en la puerta trasera derecha', '2026-11-27 18:40+01');

-- Renault Clio: 1 visita, ruedas traseras para cambiar (el ejemplo de la presentación)
INSERT INTO inspections (id, plate, kind, entry_id, mileage_km, receptionist, client_name, client_language, duration_seconds, client_agrees, created_at) VALUES
  ('a0000000-0000-0000-0000-000000000007', '1256MNP', 'entry', NULL, 102300, 'Jordi', 'Carlos Ruiz', 'es', 162, 'agree', '2026-11-28 11:15+01');

-- Peugeot 3008: 1 visita, neumático ILEGAL y desgaste por presión
INSERT INTO inspections (id, plate, kind, entry_id, mileage_km, receptionist, client_name, client_language, duration_seconds, client_agrees, created_at) VALUES
  ('a0000000-0000-0000-0000-000000000008', '9043LCD', 'entry', NULL, 134800, 'Laura', 'Sarah Miller', 'en', 177, 'agree', '2026-11-28 12:40+01');

-- ---------- Neumáticos ----------
INSERT INTO tires (inspection_id, position, width_mm, aspect_ratio, construction, rim_inches, load_index, speed_rating, brand, dot_week, dot_year,
                   depth_inner_mm, depth_center_mm, depth_outer_mm, status, wear_pattern, confidence) VALUES
  -- Seat León, visita 1 (todo bien)
  ('a0000000-0000-0000-0000-000000000001','FL',205,55,'R',16,91,'V','Michelin',12,2024, 6.8,7.0,6.9,'ok','even',0.91),
  ('a0000000-0000-0000-0000-000000000001','FR',205,55,'R',16,91,'V','Michelin',12,2024, 6.7,6.9,6.8,'ok','even',0.90),
  ('a0000000-0000-0000-0000-000000000001','RL',205,55,'R',16,91,'V','Michelin',12,2024, 7.1,7.2,7.1,'ok','even',0.92),
  ('a0000000-0000-0000-0000-000000000001','RR',205,55,'R',16,91,'V','Michelin',12,2024, 7.0,7.2,7.1,'ok','even',0.92),
  -- Seat León, visita 2 (delanteras con desgaste interior → alineación)
  ('a0000000-0000-0000-0000-000000000002','FL',205,55,'R',16,91,'V','Michelin',12,2024, 3.6,4.8,5.1,'watch','inner',0.88),
  ('a0000000-0000-0000-0000-000000000002','FR',205,55,'R',16,91,'V','Michelin',12,2024, 3.8,4.9,5.2,'watch','inner',0.87),
  ('a0000000-0000-0000-0000-000000000002','RL',205,55,'R',16,91,'V','Michelin',12,2024, 5.9,6.1,6.0,'ok','even',0.90),
  ('a0000000-0000-0000-0000-000000000002','RR',205,55,'R',16,91,'V','Michelin',12,2024, 5.8,6.0,6.0,'ok','even',0.90),
  -- Seat León, visita 3 (delanteras nuevas desde la visita 2; traseras ya gastadas)
  ('a0000000-0000-0000-0000-000000000003','FL',205,55,'R',16,91,'V','Bridgestone',18,2026, 6.9,7.1,7.0,'ok','even',0.92),
  ('a0000000-0000-0000-0000-000000000003','FR',205,55,'R',16,91,'V','Bridgestone',18,2026, 7.0,7.1,7.0,'ok','even',0.91),
  ('a0000000-0000-0000-0000-000000000003','RL',205,55,'R',16,91,'V','Michelin',12,2024, 3.4,3.7,3.5,'watch','even',0.89),
  ('a0000000-0000-0000-0000-000000000003','RR',205,55,'R',16,91,'V','Michelin',12,2024, 3.3,3.6,3.5,'watch','even',0.88),

  -- Toyota Corolla (entrada)
  ('a0000000-0000-0000-0000-000000000005','FL',225,45,'R',17,94,'W','Continental',30,2025, 5.6,5.9,5.8,'ok','even',0.90),
  ('a0000000-0000-0000-0000-000000000005','FR',225,45,'R',17,94,'W','Continental',30,2025, 5.5,5.8,5.7,'ok','even',0.90),
  ('a0000000-0000-0000-0000-000000000005','RL',225,45,'R',17,94,'W','Continental',30,2025, 6.0,6.2,6.1,'ok','even',0.91),
  ('a0000000-0000-0000-0000-000000000005','RR',225,45,'R',17,94,'W','Continental',30,2025, 6.1,6.2,6.0,'ok','even',0.91),

  -- Renault Clio (ejemplo de la presentación de Rodi: cambiar eje trasero)
  ('a0000000-0000-0000-0000-000000000007','FL',195,55,'R',16,87,'H','Pirelli',34,2023, 4.6,4.9,4.8,'ok','even',0.90),
  ('a0000000-0000-0000-0000-000000000007','FR',195,55,'R',16,87,'H','Pirelli',34,2023, 4.3,4.5,4.4,'ok','even',0.89),
  ('a0000000-0000-0000-0000-000000000007','RL',195,55,'R',16,87,'H','Pirelli',34,2023, 2.5,2.7,2.8,'replace','even',0.86),
  ('a0000000-0000-0000-0000-000000000007','RR',195,55,'R',16,87,'H','Pirelli',34,2023, 2.8,2.9,3.0,'replace','even',0.86),

  -- Peugeot 3008 (uno ilegal, desgaste en bordes = presión baja, neumático viejo)
  ('a0000000-0000-0000-0000-000000000008','FL',225,55,'R',18,98,'V','Goodyear',9,2019, 1.2,2.4,1.3,'replace','edges',0.84),
  ('a0000000-0000-0000-0000-000000000008','FR',225,55,'R',18,98,'V','Goodyear',9,2019, 1.9,2.8,2.0,'replace','edges',0.85),
  ('a0000000-0000-0000-0000-000000000008','RL',225,55,'R',18,98,'V','Goodyear',9,2019, 3.6,3.9,3.7,'watch','even',0.87),
  ('a0000000-0000-0000-0000-000000000008','RR',225,55,'R',18,98,'V','Goodyear',9,2019, 3.5,3.8,3.8,'watch','even',0.87);

-- ---------- Daños de carrocería ----------
INSERT INTO damages (id, inspection_id, number, zone, damage_type, description, severity, status, video_second, previous_damage_id, confidence) VALUES
  -- Seat León, visita 3 (entrada)
  ('d0000000-0000-0000-0000-000000000001','a0000000-0000-0000-0000-000000000003',1,'front_bumper_left','scratch','Rayada en la esquina del paragolpes','low','confirmed',3.5,NULL,0.82),
  ('d0000000-0000-0000-0000-000000000002','a0000000-0000-0000-0000-000000000003',2,'rim_RR','rim_scuff','Llanta trasera derecha rascada','medium','confirmed',31.0,NULL,0.79),
  -- Seat León, salida: los mismos daños, ya estaban
  ('d0000000-0000-0000-0000-000000000003','a0000000-0000-0000-0000-000000000004',1,'front_bumper_left','scratch','Rayada en la esquina del paragolpes','low','confirmed',3.2,'d0000000-0000-0000-0000-000000000001',0.81),
  ('d0000000-0000-0000-0000-000000000004','a0000000-0000-0000-0000-000000000004',2,'rim_RR','rim_scuff','Llanta trasera derecha rascada','medium','confirmed',30.4,'d0000000-0000-0000-0000-000000000002',0.80),

  -- Toyota Corolla, entrada
  ('d0000000-0000-0000-0000-000000000005','a0000000-0000-0000-0000-000000000005',1,'rear_bumper_right','dent','Golpe bajo el piloto trasero derecho','high','confirmed',22.0,NULL,0.88),
  ('d0000000-0000-0000-0000-000000000006','a0000000-0000-0000-0000-000000000005',2,'tailgate','scratch','Marca a la izquierda del logo','low','pending',21.5,NULL,0.61),
  -- Toyota Corolla, salida: los dos de antes + uno NUEVO (sin previous_damage_id)
  ('d0000000-0000-0000-0000-000000000007','a0000000-0000-0000-0000-000000000006',1,'rear_bumper_right','dent','Golpe bajo el piloto trasero derecho','high','confirmed',21.8,'d0000000-0000-0000-0000-000000000005',0.87),
  ('d0000000-0000-0000-0000-000000000008','a0000000-0000-0000-0000-000000000006',2,'tailgate','scratch','Marca a la izquierda del logo','low','confirmed',21.2,'d0000000-0000-0000-0000-000000000006',0.63),
  ('d0000000-0000-0000-0000-000000000009','a0000000-0000-0000-0000-000000000006',3,'rear_door_right','scratch','Rozadura en la puerta trasera derecha','medium','confirmed',27.5,NULL,0.84),

  -- Renault Clio
  ('d0000000-0000-0000-0000-000000000010','a0000000-0000-0000-0000-000000000007',1,'front_bumper_left','scratch','Rozaduras bajo el faro','low','pending',4.5,NULL,0.70),
  ('d0000000-0000-0000-0000-000000000011','a0000000-0000-0000-0000-000000000007',2,'rear_bumper_right','scratch','Puntos claros junto al piloto','low','pending',21.0,NULL,0.55),

  -- Peugeot 3008
  ('d0000000-0000-0000-0000-000000000012','a0000000-0000-0000-0000-000000000008',1,'hood','chip','Impactos de piedra en el capó','low','confirmed',8.0,NULL,0.74);

-- ---------- Presupuestos (accepted = true → cuenta como "cambio" en el historial) ----------
-- Los cambios de neumático van una línea por rueda (con tire_id) para que la vista
-- vehicle_history cuente bien "tires_replaced".
INSERT INTO quote_lines (inspection_id, tire_id, action, price_code, quantity, unit_price_eur, accepted)
SELECT t.inspection_id, t.id, q.action, q.price_code, 1, q.price, q.accepted
FROM tires t
JOIN (VALUES
  -- Seat León, visita 2: cambió las delanteras
  ('a0000000-0000-0000-0000-000000000002'::uuid, 'FL', 'replace', 'tire_replace_16', 95.00, true),
  ('a0000000-0000-0000-0000-000000000002'::uuid, 'FR', 'replace', 'tire_replace_16', 95.00, true),
  -- Seat León, visita 3: le recomendaron las traseras, de momento no las cambia
  ('a0000000-0000-0000-0000-000000000003'::uuid, 'RL', 'watch',   'tire_replace_16', 95.00, false),
  ('a0000000-0000-0000-0000-000000000003'::uuid, 'RR', 'watch',   'tire_replace_16', 95.00, false),
  -- Renault Clio: eje trasero
  ('a0000000-0000-0000-0000-000000000007'::uuid, 'RL', 'replace', 'tire_replace_16', 95.00, true),
  ('a0000000-0000-0000-0000-000000000007'::uuid, 'RR', 'replace', 'tire_replace_16', 95.00, true),
  -- Peugeot 3008: delanteras (una era ilegal)
  ('a0000000-0000-0000-0000-000000000008'::uuid, 'FL', 'replace', 'tire_replace_18', 150.00, true),
  ('a0000000-0000-0000-0000-000000000008'::uuid, 'FR', 'replace', 'tire_replace_18', 150.00, true)
) AS q(inspection_id, position, action, price_code, price, accepted)
  ON t.inspection_id = q.inspection_id AND t.position = q.position;

-- Servicios y reparaciones (no van ligados a una rueda concreta)
INSERT INTO quote_lines (inspection_id, damage_id, action, price_code, quantity, unit_price_eur, accepted) VALUES
  ('a0000000-0000-0000-0000-000000000002', NULL, 'service', 'alignment',      1, 45.00, true),
  ('a0000000-0000-0000-0000-000000000008', NULL, 'service', 'pressure_check', 1,  0.00, true),
  -- Toyota: pulido de la rayada NUEVA de la salida (pendiente de que el cliente acepte)
  ('a0000000-0000-0000-0000-000000000006', 'd0000000-0000-0000-0000-000000000009', 'repair', 'scratch_polish', 1, 60.00, false);
