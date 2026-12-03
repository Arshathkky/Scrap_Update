ALTER TABLE supplier_targets
  ADD COLUMN IF NOT EXISTS scrap_item_ids uuid[] NOT NULL DEFAULT '{}';

UPDATE supplier_targets
SET scrap_item_ids = ARRAY[scrap_item_id]
WHERE scrap_item_id IS NOT NULL
  AND cardinality(scrap_item_ids) = 0;
