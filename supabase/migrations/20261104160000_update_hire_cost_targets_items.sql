/*
  # Update Schema for Hire Cost Criteria, Item Costing, and Per-Item Supplier Targets

  1. New Columns:
    - `supplier_targets`:
      - `scrap_item_id` (uuid, FK to scrap_items) - Target is set per item, not all items
      - `target_price` (numeric) - Target rate / price / incentive per kg
      - `start_date` (date) - Target period start
      - `end_date` (date) - Target period end
      - `payment_status` (text: 'pending', 'paid') - Payment status when target reached
    - `transaction_items`:
      - `pay_dust` (boolean) - Whether dust portion is paid to supplier
      - `pay_short` (boolean) - Whether short items portion is paid to supplier
      - `parts_data` (jsonb) - Breakdown of multiple scale weighing parts and deductions
      - `hire_cost_share` (numeric) - Apportioned vehicle hire cost for this item
    - `transactions`:
      - `hire_cost_rate` (numeric) - Rate used for hire calculation (e.g., 15/kg for < 5500kg)
      - `is_custom_hire_cost` (boolean) - Flag if user manually overrode hire cost

  2. Business Logic:
    - Hire Cost Criteria:
      - If net load weight (first - second weight) < 5500 kg: hire cost = weight * 15
      - If net load weight >= 5500 kg: hire cost = vehicle unique rate
      - For hired vehicles, total hire cost is divided among items based on each item's final weight
    - Item Costing:
      - Short weight = supplier_weight - (final_weight + dust_weight + return_weight)
      - Payable = final_weight + dust_weight (if pay_dust) + short_weight (if pay_short)
      - Amount = payable_weight * price_per_kg
      - Return weight is returned to supplier and never paid
    - Supplier Targets:
      - Set per item for a specific period
      - Load numbers track items delivered
      - Achieved vs target comparison unlocks target payment (achieved * target_price)
*/

-- Update supplier_targets table
DO $$ BEGIN
  ALTER TABLE supplier_targets ADD COLUMN IF NOT EXISTS scrap_item_id uuid REFERENCES scrap_items(id) ON DELETE CASCADE;
  ALTER TABLE supplier_targets ADD COLUMN IF NOT EXISTS target_price numeric(12,2) DEFAULT 0;
  ALTER TABLE supplier_targets ADD COLUMN IF NOT EXISTS start_date date;
  ALTER TABLE supplier_targets ADD COLUMN IF NOT EXISTS end_date date;
  ALTER TABLE supplier_targets ADD COLUMN IF NOT EXISTS payment_status text DEFAULT 'pending';
EXCEPTION WHEN duplicate_column THEN NULL; END $$;

CREATE INDEX IF NOT EXISTS idx_targets_scrap_item ON supplier_targets(scrap_item_id);

-- Update transaction_items table
DO $$ BEGIN
  ALTER TABLE transaction_items ADD COLUMN IF NOT EXISTS pay_dust boolean DEFAULT true;
  ALTER TABLE transaction_items ADD COLUMN IF NOT EXISTS pay_short boolean DEFAULT true;
  ALTER TABLE transaction_items ADD COLUMN IF NOT EXISTS parts_data jsonb DEFAULT NULL;
  ALTER TABLE transaction_items ADD COLUMN IF NOT EXISTS hire_cost_share numeric(14,2) DEFAULT 0;
EXCEPTION WHEN duplicate_column THEN NULL; END $$;

-- Update transactions table
DO $$ BEGIN
  ALTER TABLE transactions ADD COLUMN IF NOT EXISTS hire_cost_rate numeric(12,2) DEFAULT 15;
  ALTER TABLE transactions ADD COLUMN IF NOT EXISTS is_custom_hire_cost boolean DEFAULT false;
EXCEPTION WHEN duplicate_column THEN NULL; END $$;

