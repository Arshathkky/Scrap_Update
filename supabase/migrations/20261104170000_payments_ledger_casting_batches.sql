/*
  # Payments Ledger, Internal Stock, and Casting Batch Recipe Schema

  1. New Tables:
    - `payments`:
      - General ledger for supplier payments (part/complete) and hire lorry payments (advance/part/settlement)
      - Tracks payment date, entity type ('supplier' or 'hire_lorry'), supplier_id, vehicle_id, transaction_id (optional load link),
        amount, payment_type ('part', 'full', 'advance'), payment_mode, reference, notes.
    - `casting_recipes`:
      - Batch casting criteria / recipe specifying scrap item percentage mixes (e.g. Cable 45%, Profile 30%, Cutpieces 15%)
    - `casting_batch_runs`:
      - Execution logs of casting batches loaded from scrap inventory

  2. Security:
    - RLS enabled on all new tables with authenticated access policies.
*/

-- Payments / General Ledger table
CREATE TABLE IF NOT EXISTS payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  payment_number text UNIQUE NOT NULL,
  payment_date date NOT NULL DEFAULT CURRENT_DATE,
  entity_type text NOT NULL CHECK (entity_type IN ('supplier', 'hire_lorry')),
  supplier_id uuid REFERENCES suppliers(id) ON DELETE SET NULL,
  vehicle_id uuid REFERENCES vehicles(id) ON DELETE SET NULL,
  transaction_id uuid REFERENCES transactions(id) ON DELETE SET NULL,
  payment_type text NOT NULL CHECK (payment_type IN ('part', 'full', 'advance')),
  amount numeric(14,2) NOT NULL DEFAULT 0,
  payment_mode text NOT NULL DEFAULT 'bank_transfer' CHECK (payment_mode IN ('cash', 'bank_transfer', 'cheque', 'upi')),
  reference text,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE payments ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON payments TO authenticated;
DROP POLICY IF EXISTS "payments_select" ON payments;
CREATE POLICY "payments_select" ON payments FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "payments_insert" ON payments;
CREATE POLICY "payments_insert" ON payments FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "payments_update" ON payments;
CREATE POLICY "payments_update" ON payments FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "payments_delete" ON payments;
CREATE POLICY "payments_delete" ON payments FOR DELETE TO authenticated USING (true);

-- Casting recipes table
CREATE TABLE IF NOT EXISTS casting_recipes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  batch_size_kg numeric(14,3) NOT NULL DEFAULT 1000,
  items jsonb NOT NULL DEFAULT '[]'::jsonb,
  target_batches int DEFAULT 10,
  is_active boolean DEFAULT true,
  notes text,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE casting_recipes ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON casting_recipes TO authenticated;
DROP POLICY IF EXISTS "recipes_select" ON casting_recipes;
CREATE POLICY "recipes_select" ON casting_recipes FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "recipes_insert" ON casting_recipes;
CREATE POLICY "recipes_insert" ON casting_recipes FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "recipes_update" ON casting_recipes;
CREATE POLICY "recipes_update" ON casting_recipes FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "recipes_delete" ON casting_recipes;
CREATE POLICY "recipes_delete" ON casting_recipes FOR DELETE TO authenticated USING (true);

-- Casting batch execution runs
CREATE TABLE IF NOT EXISTS casting_batch_runs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_number text UNIQUE NOT NULL,
  recipe_id uuid REFERENCES casting_recipes(id) ON DELETE SET NULL,
  batch_size_kg numeric(14,3) NOT NULL,
  batches_count numeric(10,2) NOT NULL DEFAULT 1,
  total_weight_kg numeric(14,3) NOT NULL,
  items_consumed jsonb NOT NULL,
  status text DEFAULT 'completed',
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE casting_batch_runs ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON casting_batch_runs TO authenticated;
DROP POLICY IF EXISTS "batch_runs_select" ON casting_batch_runs;
CREATE POLICY "batch_runs_select" ON casting_batch_runs FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "batch_runs_insert" ON casting_batch_runs;
CREATE POLICY "batch_runs_insert" ON casting_batch_runs FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "batch_runs_update" ON casting_batch_runs;
CREATE POLICY "batch_runs_update" ON casting_batch_runs FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "batch_runs_delete" ON casting_batch_runs;
CREATE POLICY "batch_runs_delete" ON casting_batch_runs FOR DELETE TO authenticated USING (true);

-- Indexes for performance
CREATE INDEX IF NOT EXISTS idx_payments_supplier ON payments(supplier_id);
CREATE INDEX IF NOT EXISTS idx_payments_vehicle ON payments(vehicle_id);
CREATE INDEX IF NOT EXISTS idx_payments_txn ON payments(transaction_id);
CREATE INDEX IF NOT EXISTS idx_payments_date ON payments(payment_date);
CREATE INDEX IF NOT EXISTS idx_batch_runs_recipe ON casting_batch_runs(recipe_id);

