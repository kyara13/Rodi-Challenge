-- Precios ORIENTATIVOS de ejemplo para la demo (no son tarifas de Rodi).
INSERT INTO price_catalog (code, label_es, label_ca, label_pt, label_en, label_fr, price_eur) VALUES
  ('tire_replace_13', 'Neumático 13"', 'Pneumàtic 13"', 'Pneu 13"', 'Tyre 13"', 'Pneu 13"', 65.00),
  ('tire_replace_14', 'Neumático 14"', 'Pneumàtic 14"', 'Pneu 14"', 'Tyre 14"', 'Pneu 14"', 70.00),
  ('tire_replace_15', 'Neumático 15"', 'Pneumàtic 15"', 'Pneu 15"', 'Tyre 15"', 'Pneu 15"', 75.00),
  ('tire_replace_16', 'Neumático 16"', 'Pneumàtic 16"', 'Pneu 16"', 'Tyre 16"', 'Pneu 16"', 95.00),
  ('tire_replace_17', 'Neumático 17"', 'Pneumàtic 17"', 'Pneu 17"', 'Tyre 17"', 'Pneu 17"', 120.00),
  ('tire_replace_18', 'Neumático 18"', 'Pneumàtic 18"', 'Pneu 18"', 'Tyre 18"', 'Pneu 18"', 150.00),
  ('tire_replace_19', 'Neumático 19"', 'Pneumàtic 19"', 'Pneu 19"', 'Tyre 19"', 'Pneu 19"', 175.00),
  ('tire_replace_20', 'Neumático 20"', 'Pneumàtic 20"', 'Pneu 20"', 'Tyre 20"', 'Pneu 20"', 205.00),
  ('tire_replace_21', 'Neumático 21"', 'Pneumàtic 21"', 'Pneu 21"', 'Tyre 21"', 'Pneu 21"', 235.00),
  ('tire_replace_22', 'Neumático 22"', 'Pneumàtic 22"', 'Pneu 22"', 'Tyre 22"', 'Pneu 22"', 260.00),
  ('alignment', 'Alineación', 'Alineació', 'Alinhamento', 'Wheel alignment', 'Parallélisme', 45.00),
  ('pressure_check', 'Revisión de presión', 'Revisió de pressió', 'Verificação de pressão', 'Pressure check', 'Contrôle de pression', 0.00),
  ('scratch_polish', 'Pulido de rayada', 'Polit de ratllada', 'Polimento de risco', 'Scratch polish', 'Polissage de rayure', 60.00)
ON CONFLICT (code) DO NOTHING;
