export type UserRole = 'management' | 'scrap_controller' | 'production';

export type VehicleType = 'owned' | 'hired' | 'supplier';

export type TransactionStatus =
  | 'request_received'
  | 'vehicle_arranged'
  | 'in_transit'
  | 'collected'
  | 'first_weighing'
  | 'second_weighing'
  | 'finalizing'
  | 'completed'
  | 'cancelled';

export type VehicleSource = 'owned' | 'hired' | 'supplier' | 'none';

export type ReturnStatus = 'pending' | 'loaded' | 'returned';

export type StockMovementType = 'inward' | 'outward';

export interface Profile {
  id: string;
  email?: string;
  full_name: string;
  role: UserRole;
  permissions: string[];
  permissions_configured?: boolean;
  created_at: string;
}

export interface Supplier {
  id: string;
  name: string;
  phone: string | null;
  address: string | null;
  gst_number: string | null;
  notes: string | null;
  created_at: string;
}

export interface ScrapItem {
  id: string;
  name: string;
  price_per_kg: number;
  is_active: boolean;
  created_at: string;
}

export interface SupplierItemPrice {
  id: string;
  supplier_id: string;
  scrap_item_id: string;
  price_per_kg: number;
  effective_from: string;
  effective_to: string | null;
  created_at: string;
  updated_at?: string;
}

export interface Vehicle {
  id: string;
  vehicle_number: string;
  driver_name: string | null;
  driver_phone: string | null;
  type: VehicleType;
  hire_cost: number | null;
  created_at: string;
}

export interface PartWeightItem {
  id: string;
  part_number: number;
  gross_weight: number;
  deduction: number;
  net_weight: number;
}

export interface Transaction {
  id: string;
  transaction_number: string;
  supplier_id: string;
  vehicle_id: string | null;
  vehicle_source: VehicleSource;
  request_date: string;
  collection_date: string | null;
  first_weight: number;
  second_weight: number;
  common_weight: number;
  scale2_completed?: boolean;
  scale3_completed?: boolean;
  final_weight: number;
  total_short: number;
  total_return: number;
  total_dust: number;
  total_bag?: number;
  hire_cost: number;
  total_amount: number;
  status: TransactionStatus;
  notes: string | null;
  return_status?: ReturnStatus;
  return_loaded_at?: string | null;
  return_notes?: string | null;
  created_by: string | null;
  created_at: string;
  updated_at: string;
  hire_cost_rate?: number;
  is_custom_hire_cost?: boolean;
}

export interface TransactionItem {
  id: string;
  transaction_id: string;
  scrap_item_id: string;
  supplier_weight: number;
  scale2_weight?: number;
  final_weight: number;
  short_weight: number;
  short_weight_override?: number | null;
  return_weight: number;
  dust_weight: number;
  bag_weight?: number;
  overall_deduction?: number;
  payable_weight: number;
  price_per_kg: number;
  supplier_item_price_rate?: number | null;
  supplier_price_band_rate?: number | null;
  amount: number;
  created_at: string;
  pay_dust?: boolean;
  pay_short?: boolean;
  parts_data?: PartWeightItem[] | null;
  hire_cost_share?: number;
}

export interface TransactionWithRelations extends Transaction {
  suppliers?: Supplier;
  vehicles?: Vehicle | null;
  transaction_items?: TransactionItemWithItem[];
}

export interface TransactionItemWithItem extends TransactionItem {
  scrap_items?: ScrapItem;
}

export interface StockMovement {
  id: string;
  scrap_item_id: string;
  transaction_id: string | null;
  type: StockMovementType;
  quantity: number;
  reference: string | null;
  created_at: string;
  created_by: string | null;
}

export interface StockSummary {
  scrap_item_id: string;
  scrap_item_name: string;
  total_inward: number;
  total_outward: number;
  current_stock: number;
  buffer_stock?: number;
}

export interface SupplierTarget {
  id: string;
  supplier_id: string;
  scrap_item_id?: string | null;
  scrap_item_ids?: string[];
  target_kg: number;
  target_tiers?: Array<{ threshold_kg: number; rate_per_kg: number }>;
  item_price?: number;
  one_to_one_condition?: {
    enabled: boolean;
    paired_scrap_item_id?: string | null;
    matched_price?: number;
    unmatched_price?: number;
  };
  period_month: string;
  start_date?: string | null;
  end_date?: string | null;
  target_price?: number;
  payment_status?: 'pending' | 'paid';
  notes: string | null;
  created_at: string;
}

export interface SupplierTargetWithSupplier extends SupplierTarget {
  suppliers?: Supplier;
  scrap_items?: ScrapItem;
}

export interface PrintTemplate {
  id: string;
  name: string;
  areas_order: string[];
  selected_areas: string[];
  selected_fields?: Record<string, boolean> | null;
  created_by: string;
  created_at: string;
}

export interface ProductionUsage {
  id: string;
  scrap_item_id: string;
  quantity: number;
  reference: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
}

export interface ProductionUsageWithItem extends ProductionUsage {
  scrap_items?: ScrapItem;
}

export interface StockMovementWithRelations extends StockMovement {
  scrap_items?: ScrapItem;
  transactions?: Transaction | null;
}

export type PaymentEntityType = 'supplier' | 'hire_lorry';
export type PaymentType = 'part' | 'full' | 'advance';
export type PaymentMode = 'cash' | 'bank_transfer' | 'cheque' | 'upi';

export interface Payment {
  id: string;
  payment_number: string;
  payment_date: string;
  entity_type: PaymentEntityType;
  supplier_id: string | null;
  vehicle_id: string | null;
  transaction_id: string | null;
  payment_type: PaymentType;
  amount: number;
  payment_mode: PaymentMode;
  reference: string | null;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  suppliers?: Supplier | null;
  vehicles?: Vehicle | null;
  transactions?: Transaction | null;
}

export interface CastingRecipeItem {
  scrap_item_id: string;
  percentage: number;
  quantity_kg?: number;
}

export interface CastingRecipe {
  id: string;
  name: string;
  batch_size_kg: number;
  items: CastingRecipeItem[];
  target_batches: number;
  is_active: boolean;
  notes: string | null;
  created_at: string;
}

export interface CastingBatchRun {
  id: string;
  batch_number: string;
  recipe_id: string | null;
  batch_size_kg: number;
  batches_count: number;
  total_weight_kg: number;
  items_consumed: Array<{
    scrap_item_id: string;
    scrap_item_name: string;
    quantity_kg: number;
    percentage: number;
    cost_per_kg?: number;
    total_cost?: number;
    load_sources?: string;
  }>;
  billet_output_kg?: number;
  planned_month?: string;
  moved_to_extrusion_at?: string | null;
  status: string;
  notes: string | null;
  created_by: string | null;
  created_at: string;
  casting_recipes?: CastingRecipe | null;
}

export interface BilletCostingMaterial {
  id: string;
  name: string;
  price_per_kg: number;
  category: 'supplier' | 'inhouse';
  cable_weight_kg: number;
  ulr_weight_kg: number;
  ladder_weight_kg: number;
}

export interface BilletCostingConversion {
  id: string;
  name: string;
  unit: string;
  price_per_unit: number;
  cable_qty: number;
  ulr_qty: number;
  ladder_qty: number;
}

export interface BilletCostingRecovery {
  id: string;
  name: string;
  price_per_kg: number;
  cable_qty: number;
  ulr_qty: number;
  ladder_qty: number;
}

export interface ScrapMixBatchItem {
  id: string;
  name: string;
  cable_kg: number;
  ladder_kg: number;
  current_stock_kg: number;
  manual_net_deficit?: number;
}
