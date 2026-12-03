CREATE TABLE IF NOT EXISTS supplier_item_prices (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  supplier_id uuid NOT NULL REFERENCES suppliers(id) ON DELETE CASCADE,
  scrap_item_id uuid NOT NULL REFERENCES scrap_items(id) ON DELETE CASCADE,
  rate_bands jsonb NOT NULL
    CHECK (
      CASE WHEN jsonb_typeof(rate_bands) = 'array'
        THEN jsonb_array_length(rate_bands) > 0
          AND rate_bands->0->>'min_weight_kg' = '0'
        ELSE false
      END
    ),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (supplier_id, scrap_item_id)
);

ALTER TABLE supplier_item_prices ENABLE ROW LEVEL SECURITY;
GRANT SELECT, INSERT, UPDATE, DELETE ON supplier_item_prices TO authenticated;

DROP POLICY IF EXISTS "supplier_item_prices_select" ON supplier_item_prices;
CREATE POLICY "supplier_item_prices_select"
  ON supplier_item_prices FOR SELECT TO authenticated USING (true);
DROP POLICY IF EXISTS "supplier_item_prices_insert" ON supplier_item_prices;
CREATE POLICY "supplier_item_prices_insert"
  ON supplier_item_prices FOR INSERT TO authenticated WITH CHECK (true);
DROP POLICY IF EXISTS "supplier_item_prices_update" ON supplier_item_prices;
CREATE POLICY "supplier_item_prices_update"
  ON supplier_item_prices FOR UPDATE TO authenticated USING (true) WITH CHECK (true);
DROP POLICY IF EXISTS "supplier_item_prices_delete" ON supplier_item_prices;
CREATE POLICY "supplier_item_prices_delete"
  ON supplier_item_prices FOR DELETE TO authenticated USING (true);

ALTER TABLE transaction_items
  ADD COLUMN IF NOT EXISTS supplier_price_band_rate numeric(12,2);
