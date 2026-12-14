import { ProductionUsageWithItem, ScrapItem, TransactionWithRelations } from '@/lib/types';

export interface LoadLotAllocation {
  transaction_id: string;
  transaction_number: string;
  supplier_name: string;
  used_kg: number;
  cost_per_kg: number;
  total_cost: number;
}

export interface ScrapItemCostAllocation {
  avgCostPerKg: number;
  totalCost: number;
  sources: LoadLotAllocation[];
  summaryText: string;
}

interface InternalLot {
  transaction_id: string;
  transaction_number: string;
  supplier_name: string;
  remaining_kg: number;
  cost_per_kg: number;
}

export function buildLoadCostAllocator(
  transactions: TransactionWithRelations[],
  usageRecords: ProductionUsageWithItem[],
  scrapItems: ScrapItem[],
) {
  const completedLoads = [...transactions]
    .filter((tx) => tx.status === 'completed')
    .sort((a, b) => new Date(a.request_date || a.created_at).getTime() - new Date(b.request_date || b.created_at).getTime());

  const lotsByItem: Record<string, InternalLot[]> = {};

  completedLoads.forEach((tx) => {
    const items = tx.transaction_items || [];
    const totalFinalWeight = items.reduce((sum, it) => sum + (Number(it.final_weight) || 0), 0);
    const hireCost = Number(tx.hire_cost || 0);

    items.forEach((item) => {
      const fw = Number(item.final_weight) || 0;
      if (fw <= 0) return;
      const itemTransportShare = totalFinalWeight > 0 && hireCost > 0
        ? (fw / totalFinalWeight) * hireCost
        : 0;
      const totalItemCost = (Number(item.amount) || 0) + itemTransportShare;
      const costPerKg = totalItemCost / fw;

      if (!lotsByItem[item.scrap_item_id]) {
        lotsByItem[item.scrap_item_id] = [];
      }
      lotsByItem[item.scrap_item_id].push({
        transaction_id: tx.id,
        transaction_number: tx.transaction_number,
        supplier_name: tx.suppliers?.name || '',
        remaining_kg: fw,
        cost_per_kg: costPerKg,
      });
    });
  });

  // Deduct previously recorded production usage FIFO per scrap item
  const usedByItem: Record<string, number> = {};
  usageRecords.forEach((rec) => {
    usedByItem[rec.scrap_item_id] = (usedByItem[rec.scrap_item_id] || 0) + (Number(rec.quantity) || 0);
  });

  Object.entries(usedByItem).forEach(([itemId, totalUsed]) => {
    let remainingUsed = totalUsed;
    const lots = lotsByItem[itemId] || [];
    for (const lot of lots) {
      if (remainingUsed <= 0) break;
      const consume = Math.min(lot.remaining_kg, remainingUsed);
      lot.remaining_kg -= consume;
      remainingUsed -= consume;
    }
  });

  const allocator = function allocate(
    scrapItemId: string,
    neededKg: number,
    preferredTransactionId?: string,
  ): ScrapItemCostAllocation {
    const qty = Math.max(0, Number(neededKg) || 0);
    if (qty <= 0) {
      return { avgCostPerKg: 0, totalCost: 0, sources: [], summaryText: '' };
    }

    const baseLots = lotsByItem[scrapItemId] || [];
    const lots = preferredTransactionId
      ? [
          ...baseLots.filter((l) => l.transaction_id === preferredTransactionId),
          ...baseLots.filter((l) => l.transaction_id !== preferredTransactionId),
        ]
      : baseLots;
    let remaining = qty;
    const sources: LoadLotAllocation[] = [];

    for (const lot of lots) {
      if (remaining <= 0) break;
      if (lot.remaining_kg <= 0) continue;
      const take = Math.min(lot.remaining_kg, remaining);
      sources.push({
        transaction_id: lot.transaction_id,
        transaction_number: lot.transaction_number,
        supplier_name: lot.supplier_name,
        used_kg: take,
        cost_per_kg: lot.cost_per_kg,
        total_cost: take * lot.cost_per_kg,
      });
      remaining -= take;
    }

    if (remaining > 0) {
      const fallbackPrice = Number(scrapItems.find((s) => s.id === scrapItemId)?.price_per_kg || 0);
      sources.push({
        transaction_id: 'inhouse',
        transaction_number: 'In-house / Opening Stock',
        supplier_name: 'Internal',
        used_kg: remaining,
        cost_per_kg: fallbackPrice,
        total_cost: remaining * fallbackPrice,
      });
    }

    const totalCost = sources.reduce((sum, s) => sum + s.total_cost, 0);
    const avgCostPerKg = totalCost / qty;
    const summaryText = sources
      .map((s) => `${s.transaction_number}: ${s.used_kg.toFixed(2)} kg @ LKR ${s.cost_per_kg.toFixed(2)}/kg`)
      .join(' | ');

    return { avgCostPerKg, totalCost, sources, summaryText };
  };

  allocator.getAvailableLots = (scrapItemId: string) =>
    (lotsByItem[scrapItemId] || []).filter((l) => l.remaining_kg > 0);

  return allocator;
}
