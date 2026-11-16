import type { TransactionStatus, UserRole, VehicleType, VehicleSource } from '@/lib/types';

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-LK', {
    style: 'currency',
    currency: 'LKR',
    maximumFractionDigits: 2,
  }).format(amount);
}

export function formatWeight(kg: number): string {
  return `${new Intl.NumberFormat('en-IN', { maximumFractionDigits: 3 }).format(kg)} kg`;
}

export function formatDate(date: string | null): string {
  if (!date) return '-';
  return new Date(date).toLocaleDateString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

export function formatDateTime(date: string | null): string {
  if (!date) return '-';
  return new Date(date).toLocaleString('en-IN', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

export const STATUS_LABELS: Record<TransactionStatus, string> = {
  request_received: 'Request Received',
  vehicle_arranged: 'Vehicle Arranged',
  in_transit: 'In Transit',
  collected: 'Collected',
  first_weighing: 'First Weighing',
  second_weighing: 'Second Weighing',
  finalizing: 'Finalizing',
  completed: 'Completed',
  cancelled: 'Cancelled',
};

export const STATUS_COLORS: Record<TransactionStatus, string> = {
  request_received: 'bg-amber-100 text-amber-800 border-amber-200',
  vehicle_arranged: 'bg-blue-100 text-blue-800 border-blue-200',
  in_transit: 'bg-cyan-100 text-cyan-800 border-cyan-200',
  collected: 'bg-indigo-100 text-indigo-800 border-indigo-200',
  first_weighing: 'bg-purple-100 text-purple-800 border-purple-200',
  second_weighing: 'bg-violet-100 text-violet-800 border-violet-200',
  finalizing: 'bg-orange-100 text-orange-800 border-orange-200',
  completed: 'bg-emerald-100 text-emerald-800 border-emerald-200',
  cancelled: 'bg-red-100 text-red-800 border-red-200',
};

export const ROLE_LABELS: Record<UserRole, string> = {
  management: 'Management',
  scrap_controller: 'Scrap Controller',
  production: 'Production Dept',
};

export const VEHICLE_TYPE_LABELS: Record<VehicleType, string> = {
  owned: 'Owned',
  hired: 'Hired',
  supplier: 'Supplier',
};

export const VEHICLE_SOURCE_LABELS: Record<VehicleSource, string> = {
  owned: 'Our Vehicle',
  hired: 'Hired Vehicle',
  supplier: 'Supplier Vehicle',
  none: 'No Vehicle',
};

// Streamlined Status Flow (omitting vehicle_arranged & in_transit as requested)
export const STATUS_FLOW: TransactionStatus[] = [
  'request_received',
  'first_weighing',
  'second_weighing',
  'finalizing',
  'completed',
];

/**
 * Hire Cost Criteria:
 * - If weight < 5,500 kg: hire cost = net weight * 15 (Rs. 15 per kg)
 * - If weight >= 5,500 kg: hire cost = vehicle unique price
 */
export function calculateHireCost(
  netWeight: number,
  vehicleSource: VehicleSource,
  vehicleHireCost?: number | null
): { hireCost: number; rateType: 'under_5500' | 'vehicle_unique' | 'none'; description: string } {
  if (vehicleSource !== 'hired') {
    return {
      hireCost: 0,
      rateType: 'none',
      description: 'Not a hired vehicle (Hire cost is ₹0)',
    };
  }

  const weight = Math.max(0, Number(netWeight) || 0);

  if (weight < 5500) {
    const cost = Math.round(weight * 15 * 100) / 100;
    return {
      hireCost: cost,
      rateType: 'under_5500',
      description: `Net weight ${formatWeight(weight)} < 5,500 kg → Calculated as ${formatWeight(weight)} × ₹15/kg = ${formatCurrency(cost)}`,
    };
  } else {
    const uniqueCost = Number(vehicleHireCost) || 0;
    return {
      hireCost: uniqueCost,
      rateType: 'vehicle_unique',
      description: `Net weight ${formatWeight(weight)} ≥ 5,500 kg → Vehicle unique rate applied = ${formatCurrency(uniqueCost)}`,
    };
  }
}

/**
 * Item Costing and Weight Calculation:
 * - Short weight = supplier_weight - (final_weight + dust_weight + return_weight)
 * - If pay additions (payDust / payShort):
 *   cost = (final_weight * price) + (payDust ? dust * price : 0) + (payShort ? short * price : 0)
 *   Return items are not paid (returned to supplier).
 */
export function calculateItemBreakdown({
  supplierWeight,
  finalWeight,
  dustWeight,
  returnWeight,
  pricePerKg,
  payDust = true,
  payShort = true,
}: {
  supplierWeight: number;
  finalWeight: number;
  dustWeight: number;
  returnWeight: number;
  pricePerKg: number;
  payDust?: boolean;
  payShort?: boolean;
}) {
  const sw = Math.max(0, supplierWeight || 0);
  const fw = Math.max(0, finalWeight || 0);
  const dw = Math.max(0, dustWeight || 0);
  const rw = Math.max(0, returnWeight || 0);
  const price = Math.max(0, pricePerKg || 0);

  // Short weight is supplier weight minus (final + dust + return)
  const shortWeight = Math.max(0, sw - (fw + dw + rw));

  // Payable weight: final weight + paid additions (dust and/or short)
  const payableWeight = fw + (payDust ? dw : 0) + (payShort ? shortWeight : 0);

  const finalAmount = fw * price;
  const dustAmount = payDust ? dw * price : 0;
  const shortAmount = payShort ? shortWeight * price : 0;
  const totalAmount = payableWeight * price;

  return {
    shortWeight,
    payableWeight,
    finalAmount,
    dustAmount,
    shortAmount,
    totalAmount,
  };
}
