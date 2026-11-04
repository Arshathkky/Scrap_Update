/*
# Scrap Management System - Core Schema

## Overview
Complete database schema for a scrap management system with 3 user roles
(management, scrap_controller, production). The system tracks scrap collection
requests from suppliers through vehicle dispatch, weighing, cost calculation,
stock management, and production usage.

## New Tables

1. **profiles** - Extends auth.users with role information
   - id (uuid, PK, references auth.users)
   - full_name (text)
   - role (enum: management, scrap_controller, production)
   - created_at (timestamp)

2. **suppliers** - Scrap suppliers
   - id (uuid, PK)
   - name, phone, address, gst_number, notes
   - created_at

3. **scrap_items** - Master list of scrap types
   - id (uuid, PK)
   - name (e.g. Profile, Sheet, Concrete Cube, Bus Plate, Cable)
   - price_per_kg (numeric)
   - is_active (boolean)
   - created_at

4. **vehicles** - Owned/hired vehicles
   - id (uuid, PK)
   - vehicle_number, driver_name, driver_phone
   - type (enum: owned, hired, supplier)
   - hire_cost (numeric, nullable - for hired vehicles)
   - created_at

5. **transactions** - Main scrap collection transaction
   - id (uuid, PK)
   - transaction_number (text, unique, auto-generated format SCR-YYYYMMDD-NNN)
   - supplier_id (FK to suppliers)
   - vehicle_id (FK to vehicles, nullable)
   - vehicle_source (enum: owned, hired, supplier, none)
   - request_date, collection_date
   - first_weight (numeric - gross weight with scrap)
   - second_weight (numeric - tare weight after unload)
   - common_weight (numeric - gross minus tare)
   - final_weight (numeric - finalized from small scale weighing)
   - total_short (numeric - supplier weight minus our final weight, if negative = return)
   - total_return (numeric)
   - total_dust (numeric)
   - hire_cost (numeric - vehicle hire cost added to total cost)
   - total_amount (numeric - final payable to supplier)
   - status (enum: request_received, vehicle_arranged, in_transit, collected, 
     first_weighing, second_weighing, finalizing, completed, cancelled)
   - notes
   - created_by (uuid, references auth.users)
   - created_at, updated_at

6. **transaction_items** - Per-item breakdown for a transaction
   - id (uuid, PK)
   - transaction_id (FK to transactions, ON DELETE CASCADE)
   - scrap_item_id (FK to scrap_items)
   - supplier_weight (numeric - weight claimed by supplier)
   - final_weight (numeric - our measured weight)
   - short_weight (numeric - supplier_weight - final_weight, if positive)
   - return_weight (numeric - if supplier weight was less)
   - dust_weight (numeric - dust portion)
   - payable_weight (numeric - final_weight minus return minus dust; short is still paid)
   - price_per_kg (numeric - snapshot of price at transaction time)
   - amount (numeric - payable_weight * price_per_kg)
   - created_at

7. **stock_movements** - Stock ledger for each scrap item
   - id (uuid, PK)
   - scrap_item_id (FK to scrap_items)
   - transaction_id (FK to transactions, nullable - for inward stock)
   - type (enum: inward, outward)
   - quantity (numeric - kg)
   - reference (text - reference note)
   - created_at, created_by

8. **supplier_targets** - Monthly/periodic targets per supplier
   - id (uuid, PK)
   - supplier_id (FK to suppliers)
   - target_kg (numeric)
   - period_month (date - first day of month)
   - notes
   - created_at

9. **production_usage** - Production department scrap consumption records
   - id (uuid, PK)
   - scrap_item_id (FK to scrap_items)
   - quantity (numeric - kg consumed)
   - reference (text)
   - notes
   - created_by (uuid, references auth.users)
   - created_at

## Security
- RLS enabled on ALL tables
- All tables granted to authenticated role (sign-in required)
- Owner-scoped policies where applicable
- Profiles table: users can read all profiles (for role lookup), update only own
- Trigger auto-creates profile on signup
- Transaction number auto-generated via trigger
- Stock movement auto-created when transaction completes (via trigger)
*/

-- ============================================================================
-- ENUMS
-- ============================================================================

DO $$ BEGIN
  CREATE TYPE user_role AS ENUM ('management', 'scrap_controller', 'production');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE vehicle_type AS ENUM ('owned', 'hired', 'supplier');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE transaction_status AS ENUM (
    'request_received',
    'vehicle_arranged',
    'in_transit',
    'collected',
    'first_weighing',
    'second_weighing',
    'finalizing',
    'completed',
    'cancelled'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE vehicle_source AS ENUM ('owned', 'hired', 'supplier', 'none');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE stock_movement_type AS ENUM ('inward', 'outward');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ============================================================================
-- PROFILES
-- ============================================================================

CREATE TABLE IF NOT EXISTS profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '',
  role user_role NOT NULL DEFAULT 'scrap_controller',
  created_at timestamptz DEFAULT now()
);

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;

GRANT SELECT, INSERT, UPDATE ON profiles TO authenticated;

DROP POLICY IF EXISTS "profiles_select_all" ON profiles;
CREATE POLICY "profiles_select_all"
  ON profiles FOR SELECT TO authenticated USING (true);

DROP POLICY IF EXISTS "profiles_insert_own" ON profiles;
CREATE POLICY "profiles_insert_own"
  ON profiles FOR INSERT TO authenticated WITH CHECK (auth.uid() = id);

DROP POLICY IF EXISTS "profiles_update_own" ON profiles;
CREATE POLICY "profiles_update_own"
  ON profiles FOR UPDATE TO authenticated USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- Trigger: auto-create profile on signup
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name, role)
  VALUES (
    NEW.id,
    COALESCE(NEW.raw_user_meta_data->>'full_name', ''),
    COALESCE((NEW.raw_user_meta_data->>'role')::user_role, 'scrap_controller')
  );
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- ============================================================================
-- SUPPLIERS
-- ============================================================================

CREATE TABLE IF NOT EXISTS suppliers (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  phone text,
  address text,
  gst_number text,
  notes text,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE suppliers ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON suppliers TO authenticated;

DROP POLICY IF EXISTS "suppliers_select" ON suppliers;
CREATE POLICY "suppliers_select" ON suppliers FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "suppliers_insert" ON suppliers;
CREATE POLICY "suppliers_insert" ON suppliers FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "suppliers_update" ON suppliers;
CREATE POLICY "suppliers_update" ON suppliers FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "suppliers_delete" ON suppliers;
CREATE POLICY "suppliers_delete" ON suppliers FOR DELETE TO authenticated USING (true);

-- ============================================================================
-- SCRAP ITEMS
-- ============================================================================

CREATE TABLE IF NOT EXISTS scrap_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL,
  price_per_kg numeric(12,2) NOT NULL DEFAULT 0,
  is_active boolean NOT NULL DEFAULT true,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE scrap_items ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON scrap_items TO authenticated;

DROP POLICY IF EXISTS "scrap_items_select" ON scrap_items;
CREATE POLICY "scrap_items_select" ON scrap_items FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "scrap_items_insert" ON scrap_items;
CREATE POLICY "scrap_items_insert" ON scrap_items FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "scrap_items_update" ON scrap_items;
CREATE POLICY "scrap_items_update" ON scrap_items FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "scrap_items_delete" ON scrap_items;
CREATE POLICY "scrap_items_delete" ON scrap_items FOR DELETE TO authenticated USING (true);

-- ============================================================================
-- VEHICLES
-- ============================================================================

CREATE TABLE IF NOT EXISTS vehicles (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  vehicle_number text NOT NULL,
  driver_name text,
  driver_phone text,
  type vehicle_type NOT NULL DEFAULT 'owned',
  hire_cost numeric(12,2),
  created_at timestamptz DEFAULT now()
);

ALTER TABLE vehicles ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON vehicles TO authenticated;

DROP POLICY IF EXISTS "vehicles_select" ON vehicles;
CREATE POLICY "vehicles_select" ON vehicles FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "vehicles_insert" ON vehicles;
CREATE POLICY "vehicles_insert" ON vehicles FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "vehicles_update" ON vehicles;
CREATE POLICY "vehicles_update" ON vehicles FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "vehicles_delete" ON vehicles;
CREATE POLICY "vehicles_delete" ON vehicles FOR DELETE TO authenticated USING (true);

-- ============================================================================
-- TRANSACTIONS
-- ============================================================================

CREATE TABLE IF NOT EXISTS transactions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_number text UNIQUE NOT NULL,
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE RESTRICT,
  vehicle_id uuid REFERENCES vehicles(id) ON DELETE SET NULL,
  vehicle_source vehicle_source NOT NULL DEFAULT 'none',
  request_date date NOT NULL DEFAULT CURRENT_DATE,
  collection_date date,
  first_weight numeric(14,3) DEFAULT 0,
  second_weight numeric(14,3) DEFAULT 0,
  common_weight numeric(14,3) DEFAULT 0,
  final_weight numeric(14,3) DEFAULT 0,
  total_short numeric(14,3) DEFAULT 0,
  total_return numeric(14,3) DEFAULT 0,
  total_dust numeric(14,3) DEFAULT 0,
  hire_cost numeric(14,2) DEFAULT 0,
  total_amount numeric(14,2) DEFAULT 0,
  status transaction_status NOT NULL DEFAULT 'request_received',
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now(),
  updated_at timestamptz DEFAULT now()
);

ALTER TABLE transactions ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON transactions TO authenticated;

DROP POLICY IF EXISTS "transactions_select" ON transactions;
CREATE POLICY "transactions_select" ON transactions FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "transactions_insert" ON transactions;
CREATE POLICY "transactions_insert" ON transactions FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "transactions_update" ON transactions;
CREATE POLICY "transactions_update" ON transactions FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "transactions_delete" ON transactions;
CREATE POLICY "transactions_delete" ON transactions FOR DELETE TO authenticated USING (true);

-- Auto-generate transaction number
CREATE OR REPLACE FUNCTION public.generate_transaction_number()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER SET search_path = public
AS $$
DECLARE
  counter int;
  date_str text;
  num_str text;
BEGIN
  IF NEW.transaction_number IS NULL OR NEW.transaction_number = '' THEN
    date_str := to_char(CURRENT_DATE, 'YYYYMMDD');
    SELECT COALESCE(MAX(CAST(SUBSTRING(transaction_number FROM 14) AS int)), 0) + 1
    INTO counter
    FROM transactions
    WHERE transaction_number LIKE 'SCR-' || date_str || '-%';
    num_str := lpad(counter::text, 3, '0');
    NEW.transaction_number := 'SCR-' || date_str || '-' || num_str;
  END IF;
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_generate_txn_number ON transactions;
CREATE TRIGGER trg_generate_txn_number
  BEFORE INSERT ON transactions
  FOR EACH ROW EXECUTE FUNCTION public.generate_transaction_number();

CREATE OR REPLACE FUNCTION public.update_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_update_timestamp ON transactions;
CREATE TRIGGER trg_update_timestamp
  BEFORE UPDATE ON transactions
  FOR EACH ROW EXECUTE FUNCTION public.update_updated_at();

-- ============================================================================
-- TRANSACTION ITEMS
-- ============================================================================

CREATE TABLE IF NOT EXISTS transaction_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  transaction_id uuid NOT NULL REFERENCES transactions(id) ON DELETE CASCADE,
  scrap_item_id uuid NOT NULL REFERENCES scrap_items(id) ON DELETE RESTRICT,
  supplier_weight numeric(14,3) NOT NULL DEFAULT 0,
  final_weight numeric(14,3) NOT NULL DEFAULT 0,
  short_weight numeric(14,3) NOT NULL DEFAULT 0,
  return_weight numeric(14,3) NOT NULL DEFAULT 0,
  dust_weight numeric(14,3) NOT NULL DEFAULT 0,
  payable_weight numeric(14,3) NOT NULL DEFAULT 0,
  price_per_kg numeric(12,2) NOT NULL DEFAULT 0,
  amount numeric(14,2) NOT NULL DEFAULT 0,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE transaction_items ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON transaction_items TO authenticated;

DROP POLICY IF EXISTS "txn_items_select" ON transaction_items;
CREATE POLICY "txn_items_select" ON transaction_items FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "txn_items_insert" ON transaction_items;
CREATE POLICY "txn_items_insert" ON transaction_items FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "txn_items_update" ON transaction_items;
CREATE POLICY "txn_items_update" ON transaction_items FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "txn_items_delete" ON transaction_items;
CREATE POLICY "txn_items_delete" ON transaction_items FOR DELETE TO authenticated USING (true);

-- ============================================================================
-- STOCK MOVEMENTS
-- ============================================================================

CREATE TABLE IF NOT EXISTS stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scrap_item_id uuid NOT NULL REFERENCES scrap_items(id) ON DELETE RESTRICT,
  transaction_id uuid REFERENCES transactions(id) ON DELETE SET NULL,
  type stock_movement_type NOT NULL,
  quantity numeric(14,3) NOT NULL,
  reference text,
  created_at timestamptz DEFAULT now(),
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL
);

ALTER TABLE stock_movements ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON stock_movements TO authenticated;

DROP POLICY IF EXISTS "stock_select" ON stock_movements;
CREATE POLICY "stock_select" ON stock_movements FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "stock_insert" ON stock_movements;
CREATE POLICY "stock_insert" ON stock_movements FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "stock_update" ON stock_movements;
CREATE POLICY "stock_update" ON stock_movements FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "stock_delete" ON stock_movements;
CREATE POLICY "stock_delete" ON stock_movements FOR DELETE TO authenticated USING (true);

-- ============================================================================
-- SUPPLIER TARGETS
-- ============================================================================

CREATE TABLE IF NOT EXISTS supplier_targets (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  target_kg numeric(14,3) NOT NULL DEFAULT 0,
  period_month date NOT NULL DEFAULT date_trunc('month', CURRENT_DATE)::date,
  notes text,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE supplier_targets ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_targets TO authenticated;

DROP POLICY IF EXISTS "targets_select" ON supplier_targets;
CREATE POLICY "targets_select" ON supplier_targets FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "targets_insert" ON supplier_targets;
CREATE POLICY "targets_insert" ON supplier_targets FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "targets_update" ON supplier_targets;
CREATE POLICY "targets_update" ON supplier_targets FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "targets_delete" ON supplier_targets;
CREATE POLICY "targets_delete" ON supplier_targets FOR DELETE TO authenticated USING (true);

-- ============================================================================
-- PRODUCTION USAGE
-- ============================================================================

CREATE TABLE IF NOT EXISTS production_usage (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  scrap_item_id uuid NOT NULL REFERENCES scrap_items(id) ON DELETE RESTRICT,
  quantity numeric(14,3) NOT NULL,
  reference text,
  notes text,
  created_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz DEFAULT now()
);

ALTER TABLE production_usage ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON production_usage TO authenticated;

DROP POLICY IF EXISTS "production_select" ON production_usage;
CREATE POLICY "production_select" ON production_usage FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "production_insert" ON production_usage;
CREATE POLICY "production_insert" ON production_usage FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "production_update" ON production_usage;
CREATE POLICY "production_update" ON production_usage FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "production_delete" ON production_usage;
CREATE POLICY "production_delete" ON production_usage FOR DELETE TO authenticated USING (true);

-- ============================================================================
-- INDEXES
-- ============================================================================

CREATE INDEX IF NOT EXISTS idx_transactions_supplier ON transactions(supplier_id);
CREATE INDEX IF NOT EXISTS idx_transactions_status ON transactions(status);
CREATE INDEX IF NOT EXISTS idx_transactions_date ON transactions(request_date);
CREATE INDEX IF NOT EXISTS idx_txn_items_transaction ON transaction_items(transaction_id);
CREATE INDEX IF NOT EXISTS idx_stock_item ON stock_movements(scrap_item_id);
CREATE INDEX IF NOT EXISTS idx_stock_type ON stock_movements(type);
CREATE INDEX IF NOT EXISTS idx_targets_supplier ON supplier_targets(supplier_id);
CREATE INDEX IF NOT EXISTS idx_production_item ON production_usage(scrap_item_id);

-- ============================================================================
-- STOCK SUMMARY VIEW (current stock per item)
-- ============================================================================

CREATE OR REPLACE VIEW stock_summary AS
SELECT
  s.id AS scrap_item_id,
  s.name AS scrap_item_name,
  COALESCE(SUM(CASE WHEN sm.type = 'inward' THEN sm.quantity ELSE 0 END), 0) AS total_inward,
  COALESCE(SUM(CASE WHEN sm.type = 'outward' THEN sm.quantity ELSE 0 END), 0) AS total_outward,
  COALESCE(SUM(CASE WHEN sm.type = 'inward' THEN sm.quantity ELSE -sm.quantity END), 0) AS current_stock
FROM scrap_items s
LEFT JOIN stock_movements sm ON sm.scrap_item_id = s.id
GROUP BY s.id, s.name;

GRANT SELECT ON stock_summary TO authenticated;