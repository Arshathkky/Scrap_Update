import { SupplierItemPrice } from './types';

export function getSupplierItemRate(
  prices: SupplierItemPrice[],
  supplierId: string,
  scrapItemId: string,
  transactionDate: string,
): number | undefined {
  const date = transactionDate.slice(0, 10);
  if (!date) return undefined;
  const price = prices
    .filter((entry) => entry.supplier_id === supplierId
      && entry.scrap_item_id === scrapItemId
      && entry.effective_from <= date
      && (!entry.effective_to || entry.effective_to >= date))
    .sort((a, b) => b.effective_from.localeCompare(a.effective_from))[0];
  return price ? Number(price.price_per_kg) : undefined;
}
