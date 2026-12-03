ALTER TABLE supplier_item_prices
  ADD COLUMN IF NOT EXISTS price_per_kg numeric(12,2),
  ADD COLUMN IF NOT EXISTS effective_from date,
  ADD COLUMN IF NOT EXISTS effective_to date;

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_name = 'supplier_item_prices' AND column_name = 'rate_bands'
  ) THEN
    UPDATE supplier_item_prices
    SET price_per_kg = COALESCE(price_per_kg, (rate_bands->0->>'rate_per_kg')::numeric),
        effective_from = COALESCE(effective_from, created_at::date)
    WHERE price_per_kg IS NULL OR effective_from IS NULL;
  ELSE
    UPDATE supplier_item_prices
    SET effective_from = COALESCE(effective_from, created_at::date)
    WHERE effective_from IS NULL;
  END IF;
END;
$$;

ALTER TABLE supplier_item_prices
  ALTER COLUMN price_per_kg SET NOT NULL,
  ALTER COLUMN effective_from SET NOT NULL,
  DROP CONSTRAINT IF EXISTS supplier_item_prices_rate_bands_check,
  DROP CONSTRAINT IF EXISTS supplier_item_prices_supplier_id_scrap_item_id_key,
  DROP CONSTRAINT IF EXISTS supplier_item_prices_price_nonnegative,
  DROP CONSTRAINT IF EXISTS supplier_item_prices_date_range_valid,
  DROP COLUMN IF EXISTS rate_bands,
  ADD CONSTRAINT supplier_item_prices_price_nonnegative CHECK (price_per_kg >= 0),
  ADD CONSTRAINT supplier_item_prices_date_range_valid
    CHECK (effective_to IS NULL OR effective_to >= effective_from);

CREATE UNIQUE INDEX IF NOT EXISTS supplier_item_prices_supplier_item_start_key
  ON supplier_item_prices (supplier_id, scrap_item_id, effective_from);
CREATE INDEX IF NOT EXISTS supplier_item_prices_effective_period_idx
  ON supplier_item_prices (supplier_id, scrap_item_id, effective_from, effective_to);

ALTER TABLE transaction_items
  ADD COLUMN IF NOT EXISTS supplier_item_price_rate numeric(12,2);

UPDATE transaction_items
SET supplier_item_price_rate = supplier_price_band_rate
WHERE supplier_item_price_rate IS NULL AND supplier_price_band_rate IS NOT NULL;
