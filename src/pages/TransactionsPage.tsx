import { Fragment, useEffect, useState, useMemo, useRef } from 'react';
import { supabase } from '@/lib/supabase';
import { API_BASE_URL } from '@/lib/apiUrl';
import {
  Transaction, Supplier, Vehicle, ScrapItem, PrintTemplate,
  TransactionStatus, VehicleSource, TransactionItemWithItem, PartWeightItem,
  SupplierItemPrice,
} from '@/lib/types';
import { getSupplierItemRate } from '@/lib/supplierPricing';
import { useAuth } from '@/context/AuthContext';
import {
  formatCurrency, formatWeight, formatDate,
  STATUS_LABELS, STATUS_COLORS, VEHICLE_SOURCE_LABELS, STATUS_FLOW,
  calculateHireCost,
} from '@/lib/utils';
import { Button } from '@/components/ui/Button';
import { Card, StatCard } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Badge, EmptyState, Spinner, ConfirmDialog } from '@/components/ui/Common';
import { MultiPartWeighingModal } from '@/components/MultiPartWeighingModal';
import { hasPermission } from '@/lib/permissions';
import {
  Plus, ClipboardList, ArrowLeft, Truck, Scale, Package, DollarSign, Download, Eye,
  CheckCircle2, ChevronRight, Trash2, AlertCircle, Calculator, Sparkles,
  Pencil, Check, X, ShieldAlert, Boxes, Target, Factory, ExternalLink, GripVertical,
  ChevronUp, ChevronDown, Save,
} from 'lucide-react';

type View = 'list' | 'detail';
type PrintArea = 'header' | 'weights' | 'costs' | 'traceability';

interface PrintLayoutTemplate {
  id: string;
  name: string;
  areas_order: PrintArea[];
  selected_areas: PrintArea[];
}

const PRINT_AREA_ORDER: PrintArea[] = ['header', 'weights', 'costs', 'traceability'];
const PRINT_AREA_LABELS: Record<PrintArea, string> = {
  header: 'Load header',
  weights: 'Scale readings',
  costs: 'Cost breakdown',
  traceability: 'Traceability details',
};

const BUILT_IN_PRINT_TEMPLATES: PrintLayoutTemplate[] = [
  {
    id: 'builtin:standard',
    name: 'Load & Cost Sheet',
    areas_order: PRINT_AREA_ORDER,
    selected_areas: ['header', 'weights', 'costs'],
  },
  {
    id: 'builtin:full',
    name: 'Full Load Sheet',
    areas_order: PRINT_AREA_ORDER,
    selected_areas: PRINT_AREA_ORDER,
  },
  {
    id: 'builtin:weighing',
    name: 'Weighing Sheet',
    areas_order: PRINT_AREA_ORDER,
    selected_areas: ['header', 'weights'],
  },
  {
    id: 'builtin:costs',
    name: 'Cost & Traceability',
    areas_order: PRINT_AREA_ORDER,
    selected_areas: ['header', 'costs', 'traceability'],
  },
];

function isPrintArea(value: string): value is PrintArea {
  return PRINT_AREA_ORDER.includes(value as PrintArea);
}

function normalizePrintOrder(values: string[]): PrintArea[] {
  const validAreas = values.filter(isPrintArea);
  return [
    ...new Set(validAreas),
    ...PRINT_AREA_ORDER.filter((area) => !validAreas.includes(area)),
  ];
}

function printSelectionFor(areas: string[]): Record<PrintArea, boolean> {
  const selectedAreas = new Set(areas.filter(isPrintArea));
  return {
    header: selectedAreas.has('header'),
    weights: selectedAreas.has('weights'),
    costs: selectedAreas.has('costs'),
    traceability: selectedAreas.has('traceability'),
  };
}

interface TransactionRow extends Transaction {
  suppliers?: Supplier;
  vehicles?: Vehicle | null;
}

interface TransactionsPageProps {
  initialTransactionId?: string | null;
  onCloseLoad?: () => void;
}

export function TransactionsPage({ initialTransactionId, onCloseLoad }: TransactionsPageProps = {}) {
  const { user, profile } = useAuth();
  const canCreate = hasPermission(profile, 'transactions', 'create');
  const [view, setView] = useState<View>('list');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({
    custom_name: '',
    supplier_id: '',
    vehicle_source: 'none' as VehicleSource,
    vehicle_id: '',
    notes: '',
  });
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [scrapItems, setScrapItems] = useState<ScrapItem[]>([]);
  const [createItems, setCreateItems] = useState<{ scrap_item_id: string; supplier_weight: string }[]>([]);
  const [createError, setCreateError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function loadList() {
    setLoading(true);
    const { data } = await supabase
      .from('transactions')
      .select('*, suppliers(name, phone, address, gst_number), vehicles(vehicle_number, type, driver_name, hire_cost)')
      .order('created_at', { ascending: false });
    setTransactions((data ?? []) as TransactionRow[]);
    setLoading(false);
  }

  async function loadOptions() {
    const [sRes, vRes, siRes] = await Promise.all([
      supabase.from('suppliers').select('*').order('name'),
      supabase.from('vehicles').select('*').order('vehicle_number'),
      supabase.from('scrap_items').select('*').eq('is_active', true).order('name'),
    ]);
    setSuppliers((sRes.data ?? []) as Supplier[]);
    setVehicles((vRes.data ?? []) as Vehicle[]);
    setScrapItems((siRes.data ?? []) as ScrapItem[]);
  }

  useEffect(() => { loadList(); loadOptions(); }, []);

  useEffect(() => {
    if (initialTransactionId) {
      setSelectedId(initialTransactionId);
      setView('detail');
    }
  }, [initialTransactionId]);

  const filtered = useMemo(() => {
    if (statusFilter === 'all') return transactions;
    return transactions.filter((t) => t.status === statusFilter);
  }, [transactions, statusFilter]);

  async function handleCreate() {
    if (!canCreate) return;
    setSaving(true);
    setCreateError(null);
    const validItems = createItems.filter((row) => row.scrap_item_id && parseFloat(row.supplier_weight) > 0);

    const payload: Record<string, unknown> = {
      supplier_id: createForm.supplier_id,
      vehicle_source: createForm.vehicle_source,
      notes: createForm.notes || null,
      created_by: user?.id,
      status: 'request_received' as TransactionStatus,
      transaction_items: validItems.map((row) => ({
        scrap_item_id: row.scrap_item_id,
        supplier_weight: parseFloat(row.supplier_weight),
        price_per_kg: Number(scrapItems.find((item) => item.id === row.scrap_item_id)?.price_per_kg ?? 0),
      })),
    };
    if (createForm.custom_name.trim()) {
      payload.transaction_number = createForm.custom_name.trim();
    }
    if (createForm.vehicle_id) payload.vehicle_id = createForm.vehicle_id;

    try {
      const token = localStorage.getItem('scrap_jwt_token');
      const res = await fetch(`${API_BASE_URL}/query/transactions`, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(token ? { Authorization: `Bearer ${token}` } : {}),
        },
        body: JSON.stringify(payload),
      });

      const json = await res.json().catch(() => null);
      if (!res.ok) {
        console.error('Create load failed:', json ?? res.statusText);
        setCreateError(json?.error || 'Could not create the load. Please try again.');
        setSaving(false);
        return;
      }

      const data = json;
      if (validItems.length > 0) {
        const bufferMovements = validItems.reduce<Array<Record<string, unknown>>>((movements, row) => {
          const quantity = parseFloat(row.supplier_weight) || 0;
          const existingMovement = movements.find((movement) => movement.scrap_item_id === row.scrap_item_id);
          if (existingMovement) {
            existingMovement.quantity = Number(existingMovement.quantity) + quantity;
          } else {
            movements.push({
              scrap_item_id: row.scrap_item_id,
              transaction_id: data.id,
              type: 'inward',
              quantity,
              reference: `Buffer Stock: Load #${data.transaction_number} (initial declared weight)`,
              created_by: user?.id,
            });
          }
          return movements;
        }, []);
        const { error: stockError } = await supabase.from('stock_movements').insert(bufferMovements);
        if (stockError) {
          console.error('Create load buffer stock failed:', stockError);
          setSaving(false);
          setCreateOpen(false);
          setCreateItems([]);
          setCreateForm({ custom_name: '', supplier_id: '', vehicle_source: 'none', vehicle_id: '', notes: '' });
          await loadList();
          window.alert(`Load ${data.transaction_number} was created, but its buffer stock could not be recorded: ${stockError.message}`);
          return;
        }
      }

      setSaving(false);
      setCreateOpen(false);
      setCreateError(null);
      setCreateItems([]);
      setCreateForm({ custom_name: '', supplier_id: '', vehicle_source: 'none', vehicle_id: '', notes: '' });
      loadList();
    } catch (error) {
      console.error('Unexpected load creation failure:', error);
      setCreateError(error instanceof Error ? error.message : 'Could not create the load. Please try again.');
      setSaving(false);
    }
  }

  function addCreateItem() {
    setCreateItems([...createItems, { scrap_item_id: '', supplier_weight: '' }]);
  }

  function updateCreateItem(idx: number, field: 'scrap_item_id' | 'supplier_weight', value: string) {
    setCreateItems(createItems.map((r, i) => (i === idx ? { ...r, [field]: value } : r)));
  }

  function removeCreateItem(idx: number) {
    setCreateItems(createItems.filter((_, i) => i !== idx));
  }

  if (view === 'detail' && selectedId) {
    return (
      <TransactionDetail
        transactionId={selectedId}
        onBack={() => { setView('list'); loadList(); onCloseLoad?.(); }}
      />
    );
  }

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-52 font-medium">
            <option value="all">All Stages ({transactions.length})</option>
            {STATUS_FLOW.map((s) => (
              <option key={s} value={s}>{STATUS_LABELS[s]}</option>
            ))}
          </Select>
          <span className="text-xs text-slate-500 font-medium">
            {filtered.length} Loads listed
          </span>
        </div>
        {canCreate && <Button onClick={() => { loadOptions(); setCreateOpen(true); }}>
          <Plus size={18} /> New Load Request
        </Button>}
      </div>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ClipboardList size={40} />}
            title="No collection loads found"
            description="Create a collection load when a supplier sends scrap"
            action={canCreate ? <Button onClick={() => { loadOptions(); setCreateOpen(true); }}><Plus size={18} /> New Load Request</Button> : undefined}
          />
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left bg-slate-50 text-slate-600 text-xs font-semibold">
                  <th className="px-4 py-3">Load Name / Ref</th>
                  <th className="px-4 py-3">Supplier</th>
                  <th className="px-4 py-3">Date</th>
                  <th className="px-4 py-3">Vehicle</th>
                  <th className="px-4 py-3 text-right">Scale 1 Net Wt</th>
                  <th className="px-4 py-3 text-right">Final Weighed</th>
                  <th className="px-4 py-3 text-right">Transport Freight</th>
                  <th className="px-4 py-3 text-right">Total Amount</th>
                  <th className="px-4 py-3">Stage</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {filtered.map((tx) => (
                  <tr
                    key={tx.id}
                    className="hover:bg-slate-50/60 transition-colors cursor-pointer"
                    onClick={() => { setSelectedId(tx.id); setView('detail'); }}
                  >
                    <td className="px-4 py-3 font-bold text-slate-900 flex items-center gap-1.5">
                      <Truck size={14} className="text-slate-400" />
                      <span>{tx.transaction_number}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-700 font-medium">{tx.suppliers?.name ?? '-'}</td>
                    <td className="px-4 py-3 text-slate-500 text-xs">{formatDate(tx.request_date)}</td>
                    <td className="px-4 py-3 text-slate-600 text-xs">
                      {tx.vehicles?.vehicle_number ?? VEHICLE_SOURCE_LABELS[tx.vehicle_source]}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700 font-medium">
                      {tx.common_weight ? formatWeight(Number(tx.common_weight)) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right font-bold text-slate-900">
                      {tx.final_weight ? formatWeight(Number(tx.final_weight)) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right text-amber-700 font-medium">
                      {tx.hire_cost ? formatCurrency(Number(tx.hire_cost)) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-900 font-bold">
                      {Number(tx.total_amount) > 0 ? formatCurrency(Number(tx.total_amount)) : '-'}
                    </td>
                    <td className="px-4 py-3">
                      <Badge className={STATUS_COLORS[tx.status]}>{STATUS_LABELS[tx.status]}</Badge>
                    </td>
                    <td className="px-4 py-3 text-right">
                      <ChevronRight size={16} className="text-slate-400 inline" />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {/* New Load Request Modal */}
      <Modal
        open={createOpen}
        onClose={() => setCreateOpen(false)}
        title="New Scrap Collection Load"
        subtitle="Specify initial supplier scrap details and vehicle"
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            {canCreate && <Button onClick={handleCreate} disabled={saving || !createForm.supplier_id}>
              {saving ? <Spinner size={18} /> : 'Create Load'}
            </Button>}
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Custom Load Name / Ref (optional)" hint="e.g. Load-5000-Profile-Nov15. Leave blank for auto number">
            <Input
              value={createForm.custom_name}
              onChange={(e) => setCreateForm({ ...createForm, custom_name: e.target.value })}
              placeholder="e.g. SCR-20261115-01 or Load-Profile-5T"
            />
          </Field>

          <Field label="Supplier">
            <Select value={createForm.supplier_id} onChange={(e) => setCreateForm({ ...createForm, supplier_id: e.target.value })}>
              <option value="">Select supplier</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>

          <Field label="Vehicle Source">
            <Select value={createForm.vehicle_source} onChange={(e) => {
              const vs = e.target.value as VehicleSource;
              setCreateForm({ ...createForm, vehicle_source: vs, vehicle_id: '' });
            }}>
              <option value="none">No vehicle yet</option>
              <option value="owned">Our Vehicle</option>
              <option value="hired">Hired Vehicle (Hire rate rules apply)</option>
              <option value="supplier">Supplier Vehicle</option>
            </Select>
          </Field>

          {createForm.vehicle_source !== 'none' && (
            <Field label="Select Vehicle">
              <Select value={createForm.vehicle_id} onChange={(e) => setCreateForm({ ...createForm, vehicle_id: e.target.value })}>
                <option value="">Select vehicle</option>
                {vehicles
                  .filter((v) => createForm.vehicle_source === 'supplier' || v.type === createForm.vehicle_source)
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.vehicle_number} - {v.driver_name ?? 'No driver'} {v.type === 'hired' && v.hire_cost ? `(Unique: ${formatCurrency(Number(v.hire_cost))})` : ''}
                    </option>
                  ))}
              </Select>
            </Field>
          )}

          <div className="space-y-2">
            <p className="text-xs font-semibold text-slate-700">Initial Stated Scrap Items (Supplier Declaration)</p>
            {createItems.map((row, idx) => (
              <div key={idx} className="flex items-center gap-2">
                <Select value={row.scrap_item_id} onChange={(e) => updateCreateItem(idx, 'scrap_item_id', e.target.value)} className="flex-1">
                  <option value="">Select item</option>
                  {scrapItems.map((si) => <option key={si.id} value={si.id}>{si.name}</option>)}
                </Select>
                <Input type="number" step="0.001" placeholder="Weight (kg)" value={row.supplier_weight} onChange={(e) => updateCreateItem(idx, 'supplier_weight', e.target.value)} className="w-36" />
                <button onClick={() => removeCreateItem(idx)} className="p-2 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors">
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
            <Button variant="outline" size="sm" onClick={addCreateItem}><Plus size={16} /> Add Item</Button>
          </div>
          {createError && <p className="text-xs text-red-600">{createError}</p>}
          <Field label="Notes (optional)">
            <Textarea value={createForm.notes} onChange={(e) => setCreateForm({ ...createForm, notes: e.target.value })} placeholder="Any notes about this request" rows={2} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

// ============================================================================
// LOAD DETAIL VIEW (TWO SCALES, COMPLETE TRACEABILITY, ROLE-LOCKED STAGES)
// ============================================================================

interface ItemEditorRow {
  id?: string;
  scrap_item_id: string;
  scale2_weight: string;     // Scale 2 separated platform scale weight
  supplier_weight: string;
  final_weight: string;
  dust_weight: string;
  bag_weight: string;
  short_weight: string;
  return_weight: string;
  price_per_kg: string;
  supplier_item_price_rate?: string;
  supplier_price_band_rate?: string;
  pay_dust: boolean;
  pay_short: boolean;
  parts_data?: PartWeightItem[] | null;
  overall_deduction?: number;
}

interface Scale2EditorRow {
  scrap_item_id: string;
  scale2_weight: string;
  price_per_kg: string;
  supplier_item_price_rate: string;
}

function calculateRowShort(row: Pick<ItemEditorRow, 'scale2_weight' | 'supplier_weight' | 'final_weight' | 'dust_weight' | 'bag_weight' | 'return_weight' | 'short_weight'>) {
  const override = row.short_weight.trim();
  if (override) {
    const value = Number(override);
    if (Number.isFinite(value)) return Math.max(0, value);
  }
  const scale2 = Number(row.scale2_weight) || Number(row.supplier_weight) || 0;
  const finalWeight = Number(row.final_weight) || 0;
  const dust = Number(row.dust_weight) || 0;
  const bags = Number(row.bag_weight) || 0;
  const returns = Number(row.return_weight) || 0;
  return Math.max(0, scale2 - finalWeight - dust - bags - returns);
}

interface PrintPriceSummaryRow {
  label: string;
  quantity: number;
  pricePerKg: number | null;
  total: number | null;
}

function buildPrintPriceSummary(items: TransactionItemWithItem[]) {
  const rows: PrintPriceSummaryRow[] = items.flatMap((item) => {
    const quantity = Number(item.final_weight) || 0;
    if (quantity <= 0) return [];
    const pricePerKg = Number(item.price_per_kg) || 0;
    return [{
      label: item.scrap_items?.name ?? 'Scrap item',
      quantity,
      pricePerKg,
      total: quantity * pricePerKg,
    }];
  });

  const dustQuantity = items.reduce((sum, item) => sum + (Number(item.dust_weight) || 0), 0);
  if (dustQuantity > 0) {
    const paidDust = items.filter((item) => item.pay_dust !== false && Number(item.dust_weight) > 0);
    const paidDustQuantity = paidDust.reduce((sum, item) => sum + Number(item.dust_weight), 0);
    const dustTotal = paidDust.reduce((sum, item) => sum + Number(item.dust_weight) * (Number(item.price_per_kg) || 0), 0);
    rows.push({
      label: 'Dust',
      quantity: dustQuantity,
      pricePerKg: paidDustQuantity === dustQuantity && paidDustQuantity > 0 ? dustTotal / paidDustQuantity : null,
      total: paidDustQuantity === dustQuantity ? dustTotal : null,
    });
  }

  const returnQuantity = items.reduce((sum, item) => sum + (Number(item.return_weight) || 0), 0);
  if (returnQuantity > 0) rows.push({ label: 'Return', quantity: returnQuantity, pricePerKg: null, total: null });

  items.forEach((item) => {
    const quantity = Number(item.short_weight) || 0;
    if (quantity <= 0) return;
    const pricePerKg = Number(item.price_per_kg) || 0;
    rows.push({
      label: `Short ${item.scrap_items?.name ?? 'Scrap item'}`,
      quantity,
      pricePerKg,
      total: item.pay_short === false ? null : quantity * pricePerKg,
    });
  });

  return {
    rows,
    totalAmount: items.reduce((sum, item) => sum + (Number(item.amount) || 0), 0),
  };
}

function TransactionDetail({ transactionId, onBack }: { transactionId: string; onBack: () => void }) {
  const { user, profile } = useAuth();
  const [tx, setTx] = useState<TransactionRow | null>(null);
  const [items, setItems] = useState<TransactionItemWithItem[]>([]);
  const [scrapItems, setScrapItems] = useState<ScrapItem[]>([]);
  const [supplierItemPrices, setSupplierItemPrices] = useState<SupplierItemPrice[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Role Restriction Check: Only scrap controller can advance/edit stages
  const canEdit = hasPermission(profile, 'transactions', 'edit');

  // Editable Load Name State
  const [isEditingName, setIsEditingName] = useState(false);
  const [editedName, setEditedName] = useState('');
  const [isEditingLoadDate, setIsEditingLoadDate] = useState(false);
  const [editedLoadDate, setEditedLoadDate] = useState('');

  // Modals & Forms
  const [weighingOpen, setWeighingOpen] = useState(false);
  const [scale2Open, setScale2Open] = useState(false);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [itemRows, setItemRows] = useState<ItemEditorRow[]>([]);
  const [scale2Rows, setScale2Rows] = useState<Scale2EditorRow[]>([]);
  const [transportCostOverride, setTransportCostOverride] = useState('');
  const [saving, setSaving] = useState(false);
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [stageError, setStageError] = useState<string | null>(null);
  const [printSelection, setPrintSelection] = useState<Record<PrintArea, boolean>>({
    header: true,
    weights: true,
    costs: true,
    traceability: false,
  });
  const [printOrder, setPrintOrder] = useState<PrintArea[]>(PRINT_AREA_ORDER);
  const [printTemplates, setPrintTemplates] = useState<PrintTemplate[]>([]);
  const [activeTemplateId, setActiveTemplateId] = useState('builtin:standard');
  const [templateName, setTemplateName] = useState('');
  const [templateError, setTemplateError] = useState<string | null>(null);
  const [pdfError, setPdfError] = useState<string | null>(null);
  const [templatesLoading, setTemplatesLoading] = useState(false);
  const [savingTemplate, setSavingTemplate] = useState(false);
  const [downloadingPdf, setDownloadingPdf] = useState(false);
  const [previewOpen, setPreviewOpen] = useState(false);
  const [previewReady, setPreviewReady] = useState(false);
  const [deleteTemplateId, setDeleteTemplateId] = useState<string | null>(null);
  const previewContentRef = useRef<HTMLDivElement>(null);
  const canSaveTemplates = hasPermission(profile, 'transactions', 'create');
  const canDeleteTemplates = hasPermission(profile, 'transactions', 'delete');

  // Multi-part scale modal
  const [multiPartModalOpen, setMultiPartModalOpen] = useState(false);
  const [activeMultiPartIndex, setActiveMultiPartIndex] = useState<number | null>(null);

  // Weighing form (Scale 1)
  const [weighingForm, setWeighingForm] = useState({
    first_weight: '',
    second_weight: '',
    hire_cost: '',
    is_custom_hire_cost: false,
  });

  async function load() {
    setLoading(true);
    const [txRes, itemsRes, siRes, priceRes] = await Promise.all([
      supabase.from('transactions').select('*, suppliers(*), vehicles(*)').eq('id', transactionId).maybeSingle(),
      supabase.from('transaction_items').select('*, scrap_items(*)').eq('transaction_id', transactionId).order('created_at'),
      supabase.from('scrap_items').select('*').eq('is_active', true).order('name'),
      supabase.from('supplier_item_prices').select('*'),
    ]);
    const rawData = (txRes.data ?? null) as TransactionRow | null;
    const data = rawData && (rawData.status === 'finalizing' || rawData.status === 'completed')
      ? { ...rawData, scale2_completed: true, scale3_completed: true }
      : rawData;
    setLoadError(txRes.error?.message ?? priceRes.error?.message ?? null);
    setTx(data);
    if (data) {
      setEditedName(data.transaction_number);
      setEditedLoadDate(data.request_date?.slice(0, 10) || '');
    }
    setItems((itemsRes.data ?? []) as TransactionItemWithItem[]);
    setScrapItems((siRes.data ?? []) as ScrapItem[]);
    setSupplierItemPrices((priceRes.data ?? []) as SupplierItemPrice[]);
    setLoading(false);
  }

  useEffect(() => { load(); }, [transactionId]);

  function getSupplierItemPriceRate(scrapItemId: string) {
    const supplierId = tx?.suppliers?.id || tx?.supplier_id || '';
    return getSupplierItemRate(supplierItemPrices, supplierId, scrapItemId, tx?.request_date || '');
  }

  useEffect(() => {
    if (!profile?.id) return;
    let active = true;

    async function loadTemplates() {
      setTemplatesLoading(true);
      setTemplateError(null);
      const { data, error } = await supabase.from('print_templates').select('*').order('name');
      if (!active) return;
      if (error) {
        setTemplateError(error.message || 'Could not load saved print templates.');
      } else {
        setPrintTemplates((data ?? []) as PrintTemplate[]);
      }
      setTemplatesLoading(false);
    }

    loadTemplates();
    return () => { active = false; };
  }, [profile?.id]);

  useEffect(() => {
    if (!previewOpen || !previewContentRef.current) return;
    const previewContent = previewContentRef.current;
    setPreviewReady(false);
    previewContent.replaceChildren();
    const sourceRoot = document.getElementById('load-print-root');
    if (!sourceRoot) {
      setPdfError('Could not find the load sheet to preview.');
      return;
    }

    for (const area of printOrder.filter((item) => printSelection[item])) {
      const source = sourceRoot.querySelector<HTMLElement>(`[data-print-area="${area}"]`);
      if (!source) {
        setPdfError(`Could not find the ${PRINT_AREA_LABELS[area]} section.`);
        previewContent.replaceChildren();
        return;
      }
      const section = source.cloneNode(true) as HTMLElement;
      section.classList.remove('print-hidden');
      section.querySelectorAll('.no-print, button, input, select').forEach((element) => element.remove());
      previewContent.appendChild(section);
    }
    setPdfError(null);
    setPreviewReady(previewContent.childElementCount > 0);
  }, [previewOpen, printOrder, printSelection]);

  const status = tx?.status;
  const currentStepIndex = status ? STATUS_FLOW.indexOf(status) : -1;

  function printAreaClass(area: PrintArea) {
    return `print-section${printSelection[area] ? '' : ' print-hidden'}`;
  }

  function applyPrintTemplate(templateId: string) {
    if (templateId === 'custom') {
      setActiveTemplateId(templateId);
      return;
    }
    const template = BUILT_IN_PRINT_TEMPLATES.find((preset) => preset.id === templateId)
      || printTemplates.find((saved) => saved.id === templateId);
    if (!template) return;
    setPrintOrder(normalizePrintOrder(template.areas_order));
    setPrintSelection(printSelectionFor(template.selected_areas));
    setActiveTemplateId(templateId);
    setTemplateError(null);
    setPdfError(null);
  }

  function movePrintArea(area: PrintArea, destinationIndex: number) {
    setPrintOrder((current) => {
      const sourceIndex = current.indexOf(area);
      if (sourceIndex < 0 || destinationIndex < 0 || destinationIndex >= current.length || sourceIndex === destinationIndex) {
        return current;
      }
      const next = [...current];
      const [movedArea] = next.splice(sourceIndex, 1);
      next.splice(destinationIndex, 0, movedArea);
      return next;
    });
    setActiveTemplateId('custom');
  }

  async function handleSavePrintTemplate() {
    const name = templateName.trim();
    if (!canSaveTemplates || !name) {
      setTemplateError('Enter a name for the print template.');
      return;
    }
    if (printTemplates.some((template) => template.name.trim().toLowerCase() === name.toLowerCase())) {
      setTemplateError('A print template with this name already exists.');
      return;
    }
    if (!printOrder.some((area) => printSelection[area])) {
      setTemplateError('Select at least one print area before saving a template.');
      return;
    }
    setSavingTemplate(true);
    setTemplateError(null);
    const { data, error } = await supabase.from('print_templates').insert({
      name,
      areas_order: printOrder,
      selected_areas: printOrder.filter((area) => printSelection[area]),
    });
    if (error) {
      setTemplateError(error.message || 'Could not save this print template.');
      setSavingTemplate(false);
      return;
    }
    const savedTemplate = data as PrintTemplate | null;
    if (!savedTemplate?.id) {
      setTemplateError('The server did not return the saved template.');
      setSavingTemplate(false);
      return;
    }
    setPrintTemplates((current) => [...current.filter((template) => template.id !== savedTemplate.id), savedTemplate]);
    setActiveTemplateId(savedTemplate.id);
    setTemplateName('');
    setSavingTemplate(false);
  }

  async function handleDeletePrintTemplate() {
    if (!deleteTemplateId || !canDeleteTemplates) return;
    const { error } = await supabase.from('print_templates').delete().eq('id', deleteTemplateId);
    if (error) {
      setTemplateError(error.message || 'Could not delete this print template.');
      setDeleteTemplateId(null);
      return;
    }
    setPrintTemplates((current) => current.filter((template) => template.id !== deleteTemplateId));
    setActiveTemplateId('builtin:full');
    applyPrintTemplate('builtin:full');
    setDeleteTemplateId(null);
  }

  function openPdfPreview() {
    const selectedAreas = printOrder.filter((area) => printSelection[area]);
    if (selectedAreas.length === 0) {
      setPdfError('Select at least one print area.');
      return;
    }
    setPdfError(null);
    setPreviewReady(false);
    setPreviewOpen(true);
  }

  async function handleDownloadPdf() {
    const previewContent = previewContentRef.current;
    if (!tx || !previewContent || !previewReady || previewContent.childElementCount === 0) {
      setPdfError('The preview is not ready to download.');
      return;
    }
    const filename = tx.transaction_number
      .trim()
      .replace(/[<>:"|?*\\]/g, '-')
      .replace(/\//g, '-')
      .replace(/[\u0000-\u001f]/g, '') || `scrap-load-${tx.id}`;
    setDownloadingPdf(true);
    setPdfError(null);
    try {
      const { default: html2pdf } = await import('html2pdf.js');
      await html2pdf().set({
        margin: 8,
        filename: `${filename}.pdf`,
        image: { type: 'jpeg', quality: 0.98 },
        html2canvas: { scale: 2, useCORS: true, backgroundColor: '#ffffff', windowWidth: 1200, scrollY: 0 },
        jsPDF: { unit: 'mm', format: 'a4', orientation: 'landscape' },
      }).from(previewContent).save();
    } catch (error) {
      console.error('Failed to generate load PDF:', error);
      setPdfError(error instanceof Error ? error.message : 'Could not generate the load PDF.');
    } finally {
      setDownloadingPdf(false);
    }
  }

  async function handleSaveLoadName() {
    if (!canEdit || !editedName.trim() || !tx) return;
    setSaving(true);
    await supabase.from('transactions').update({ transaction_number: editedName.trim() }).eq('id', transactionId);
    setSaving(false);
    setIsEditingName(false);
    load();
  }

  async function handleSaveLoadDate() {
    if (!canEdit || !tx || !editedLoadDate) {
      setStageError('Choose a valid load date.');
      return;
    }
    setSaving(true);
    setStageError(null);
    const { error } = await supabase.from('transactions')
      .update({ request_date: editedLoadDate })
      .eq('id', transactionId);
    if (error) {
      setStageError(error.message || 'Could not save the load date.');
      setSaving(false);
      return;
    }
    setIsEditingLoadDate(false);
    setSaving(false);
    await load();
  }

  function advanceStatus(newStatus: TransactionStatus) {
    return supabase.from('transactions').update({ status: newStatus }).eq('id', transactionId);
  }

  function openWeighing() {
    if (!canEdit) return;
    setStageError(null);
    const fw = tx?.first_weight ? String(tx.first_weight) : '';
    const sw = tx?.second_weight ? String(tx.second_weight) : '';
    const initialHire = tx?.hire_cost ? String(tx.hire_cost) : '';
    setWeighingForm({
      first_weight: fw,
      second_weight: sw,
      hire_cost: initialHire,
      is_custom_hire_cost: tx?.is_custom_hire_cost || false,
    });
    setWeighingOpen(true);
  }

  function openScale2Editor() {
    if (!canEdit || !tx || !tx.first_weight || !tx.second_weight || !tx.common_weight) return;
    setStageError(null);
    setScale2Rows(items.length > 0
      ? items.map((item) => {
        const savedRate = item.supplier_item_price_rate ?? item.supplier_price_band_rate;
        const itemRate = savedRate == null
          ? getSupplierItemPriceRate(item.scrap_item_id)
          : Number(savedRate);
        return {
          scrap_item_id: item.scrap_item_id,
          scale2_weight: String(item.scale2_weight ?? item.supplier_weight ?? ''),
          price_per_kg: String(itemRate ?? (Number(item.price_per_kg) || 0)),
          supplier_item_price_rate: itemRate === undefined ? '' : String(itemRate),
        };
      })
      : [{ scrap_item_id: '', scale2_weight: '', price_per_kg: '', supplier_item_price_rate: '' }]);
    setScale2Open(true);
  }

  function updateScale2Row(index: number, field: keyof Scale2EditorRow, value: string) {
    setScale2Rows((current) => current.map((row, rowIndex) => {
      if (rowIndex !== index) return row;
      if (field === 'price_per_kg') return { ...row, price_per_kg: value };
      const scrapItemId = field === 'scrap_item_id' ? value : row.scrap_item_id;
      const selectedItem = scrapItems.find((item) => item.id === scrapItemId);
      const fallbackRate = field === 'scrap_item_id'
        ? Number(selectedItem?.price_per_kg) || 0
        : Number(row.price_per_kg) || Number(selectedItem?.price_per_kg) || 0;
      const itemRate = field === 'scrap_item_id' ? getSupplierItemPriceRate(scrapItemId) : undefined;
      return {
        ...row,
        [field]: value,
        price_per_kg: String(itemRate ?? fallbackRate),
        supplier_item_price_rate: itemRate === undefined
          ? field === 'scrap_item_id' ? '' : row.supplier_item_price_rate
          : String(itemRate),
      };
    }));
  }

  function addScale2Row() {
    setScale2Rows((current) => [...current, { scrap_item_id: '', scale2_weight: '', price_per_kg: '', supplier_item_price_rate: '' }]);
  }

  function removeScale2Row(index: number) {
    setScale2Rows((current) => current.filter((_, rowIndex) => rowIndex !== index));
  }

  async function handleSaveScale2() {
    if (!tx || !canEdit) return;
    const validRows = scale2Rows.filter((row) => row.scrap_item_id);
    if (validRows.length === 0 || validRows.some((row) => !(Number(row.scale2_weight) > 0))) {
      setStageError('Select an item and enter a positive Scale 2 weight for every row.');
      return;
    }
    if (new Set(validRows.map((row) => row.scrap_item_id)).size !== validRows.length) {
      setStageError('Each scrap item can only appear once in Scale 2.');
      return;
    }

    setSaving(true);
    setStageError(null);
    const transactionItems = validRows.map((row) => ({
      scrap_item_id: row.scrap_item_id,
      scale2_weight: Number(row.scale2_weight),
      supplier_weight: Number(row.scale2_weight),
      final_weight: 0,
      price_per_kg: Number(row.price_per_kg) || 0,
      supplier_item_price_rate: row.supplier_item_price_rate === '' ? null : Number(row.supplier_item_price_rate),
      short_weight: 0,
      short_weight_override: null,
      return_weight: 0,
      dust_weight: 0,
      bag_weight: 0,
      payable_weight: 0,
      amount: 0,
      pay_dust: false,
      pay_short: true,
    }));
    const { data: savedTransaction, error } = await supabase.from('transactions').update({
      transaction_items: transactionItems,
      scale2_completed: true,
      scale3_completed: false,
      final_weight: 0,
      total_short: 0,
      total_return: 0,
      total_dust: 0,
      total_bag: 0,
      total_amount: 0,
      status: 'second_weighing' as TransactionStatus,
    }).eq('id', transactionId);
    if (error) {
      setStageError(error.message || 'Could not save Scale 2 item weights.');
      setSaving(false);
      return;
    }

    const savedItems = savedTransaction?.transaction_items || [];
    const scale2WasPersisted = savedTransaction?.scale2_completed === true
      && savedItems.length === transactionItems.length
      && savedItems.every((item: { scale2_weight?: number }) => Number(item.scale2_weight) > 0);
    if (!scale2WasPersisted) {
      setStageError('The API did not save Scale 2 fields. Restart the backend so it loads the updated Transaction model, then enter these weights again.');
      setSaving(false);
      return;
    }

    const nextItemRows: ItemEditorRow[] = validRows.map((row) => ({
      scrap_item_id: row.scrap_item_id,
      scale2_weight: row.scale2_weight,
      supplier_weight: row.scale2_weight,
      final_weight: '',
      dust_weight: '0',
      bag_weight: '0',
      short_weight: '',
      return_weight: '0',
      price_per_kg: row.price_per_kg,
      supplier_item_price_rate: row.supplier_item_price_rate === '' ? undefined : row.supplier_item_price_rate,
      pay_dust: false,
      pay_short: true,
    }));
    setTx({ ...tx, scale2_completed: true, scale3_completed: false });
    setItemRows(nextItemRows);
    setSaving(false);
    setScale2Open(false);
    await load();
    setItemsOpen(true);
  }

  const liveWeighingHireCalc = useMemo(() => {
    const fw = parseFloat(weighingForm.first_weight) || 0;
    const sw = parseFloat(weighingForm.second_weight) || 0;
    const common = Math.max(0, fw - sw);
    return calculateHireCost(common, tx?.vehicle_source || 'none', tx?.vehicles?.hire_cost);
  }, [weighingForm.first_weight, weighingForm.second_weight, tx?.vehicle_source, tx?.vehicles?.hire_cost]);

  async function handleSaveWeighing() {
    if (!tx || !canEdit) return;
    const fw = parseFloat(weighingForm.first_weight) || 0;
    const sw = parseFloat(weighingForm.second_weight) || 0;
    if (tx.status === 'request_received' && fw <= 0) {
      setStageError('Enter the first vehicle gross weight before saving.');
      return;
    }
    if (tx.status === 'first_weighing' && (sw <= 0 || sw >= Number(tx.first_weight))) {
      setStageError('Enter a valid empty-vehicle tare below the loaded gross weight.');
      return;
    }
    setStageError(null);
    setSaving(true);
    const common = fw > 0 && sw > 0 ? Math.max(0, fw - sw) : 0;

    let finalHireCost = 0;
    if (tx.status === 'first_weighing' && tx.vehicle_source === 'hired') {
      if (weighingForm.is_custom_hire_cost && weighingForm.hire_cost) {
        finalHireCost = parseFloat(weighingForm.hire_cost) || 0;
      } else {
        finalHireCost = liveWeighingHireCalc.hireCost;
      }
    }

    // Direct streamlined stage progression:
    // request_received -> first_weighing -> second_weighing
    let nextStatus: TransactionStatus = tx.status;
    if (tx.status === 'request_received') {
      nextStatus = 'first_weighing';
    } else if (tx.status === 'first_weighing') {
      nextStatus = 'second_weighing';
    }

    const { error } = await supabase.from('transactions').update({
      first_weight: fw,
      second_weight: sw,
      common_weight: common,
      hire_cost: finalHireCost,
      status: nextStatus,
    }).eq('id', transactionId);

    if (error) {
      setStageError(error.message || 'Could not save the vehicle weighing.');
      setSaving(false);
      return;
    }

    setSaving(false);
    setWeighingOpen(false);
    load();
  }

  function openItemsEditor() {
    if (!canEdit || !tx?.scale2_completed) return;
    setTransportCostOverride(tx.is_custom_hire_cost && Number(tx.hire_cost) > 0 ? String(tx.hire_cost) : '');
    if (items.length > 0) {
      setItemRows(items.map((i) => {
        const savedRate = i.supplier_item_price_rate ?? i.supplier_price_band_rate;
        const itemRate = savedRate == null
          ? getSupplierItemPriceRate(i.scrap_item_id)
          : Number(savedRate);
        return {
          id: i.id,
          scrap_item_id: i.scrap_item_id,
          supplier_weight: String(i.scale2_weight ?? i.supplier_weight),
          scale2_weight: String(i.scale2_weight ?? i.supplier_weight),
          final_weight: String(i.final_weight),
          dust_weight: String(i.dust_weight),
          bag_weight: String(i.bag_weight ?? 0),
          short_weight: i.short_weight_override == null ? '' : String(i.short_weight_override),
          overall_deduction: Number(i.overall_deduction) || 0,
          return_weight: String(i.return_weight),
          price_per_kg: String(itemRate ?? (Number(i.price_per_kg) || 0)),
          supplier_item_price_rate: itemRate === undefined ? undefined : String(itemRate),
          pay_dust: i.pay_dust !== false,
          pay_short: i.pay_short !== false,
          parts_data: i.parts_data || null,
        };
      }));
    } else {
      setItemRows([{
        scrap_item_id: '',
        scale2_weight: '',
        supplier_weight: '',
        final_weight: '',
        dust_weight: '',
        bag_weight: '',
        short_weight: '',
        return_weight: '',
        price_per_kg: '',
        supplier_item_price_rate: undefined,
        pay_dust: true,
        pay_short: true,
      }]);
    }
    setItemsOpen(true);
  }

  function addRow() {
    setItemRows([...itemRows, {
      scrap_item_id: '',
      scale2_weight: '',
      supplier_weight: '',
      final_weight: '',
      dust_weight: '',
      bag_weight: '',
      short_weight: '',
      return_weight: '',
      price_per_kg: '',
      supplier_item_price_rate: undefined,
      pay_dust: true,
      pay_short: true,
    }]);
  }

  function removeRow(idx: number) {
    setItemRows(itemRows.filter((_, i) => i !== idx));
  }

  function updateRow<K extends keyof ItemEditorRow>(idx: number, field: K, value: ItemEditorRow[K]) {
    const updated = [...itemRows];
    updated[idx] = { ...updated[idx], [field]: value };
    if (field === 'scrap_item_id') {
      const item = scrapItems.find((si) => si.id === updated[idx].scrap_item_id);
      const itemRate = getSupplierItemPriceRate(updated[idx].scrap_item_id);
      if (itemRate !== undefined) {
        updated[idx].price_per_kg = String(itemRate);
        updated[idx].supplier_item_price_rate = String(itemRate);
      } else if (field === 'scrap_item_id') {
        updated[idx].price_per_kg = String(Number(item?.price_per_kg) || 0);
        updated[idx].supplier_item_price_rate = undefined;
      }
    }
    setItemRows(updated);
  }

  function openMultiPartModal(idx: number) {
    setActiveMultiPartIndex(idx);
    setMultiPartModalOpen(true);
  }

  function handleApplyMultiPart(finalWeight: number, parts: PartWeightItem[], deduction: number) {
    if (activeMultiPartIndex === null) return;
    const updated = [...itemRows];
    updated[activeMultiPartIndex] = {
      ...updated[activeMultiPartIndex],
      final_weight: String(finalWeight),
      parts_data: parts,
      overall_deduction: deduction,
    };
    setItemRows(updated);
  }

  // Calculated totals including Transport Freight apportionment
  const calculatedTotals = useMemo(() => {
    let totalSupplier = 0, totalShort = 0, totalReturn = 0, totalDust = 0, totalBag = 0, totalFinal = 0, totalScrapAmount = 0;

    const rowDetails = itemRows.map((row) => {
      const sw = parseFloat(row.scale2_weight) || parseFloat(row.supplier_weight) || 0;
      const fw = parseFloat(row.final_weight) || 0;
      const dw = parseFloat(row.dust_weight) || 0;
      const bw = parseFloat(row.bag_weight) || 0;
      const rw = parseFloat(row.return_weight) || 0;
      const price = parseFloat(row.price_per_kg) || 0;

      const short = calculateRowShort(row);
      const payable = fw + (row.pay_dust ? dw : 0) + (row.pay_short ? short : 0);
      const amount = payable * price;

      totalSupplier += sw;
      totalShort += short;
      totalReturn += rw;
      totalDust += dw;
      totalBag += bw;
      totalFinal += fw;
      totalScrapAmount += amount;

      return {
        ...row,
        sw, fw, dw, bw, rw, price,
        computedShort: short,
        computedPayable: payable,
        computedAmount: amount,
      };
    });

    const netScale1Weight = tx?.common_weight && Number(tx.common_weight) > 0 ? Number(tx.common_weight) : totalFinal;
    const hireCalc = calculateHireCost(netScale1Weight, tx?.vehicle_source || 'none', tx?.vehicles?.hire_cost);
    const hasTransportOverride = transportCostOverride.trim() !== '';
    const enteredTransportCost = Number(transportCostOverride);
    const hireCost = hasTransportOverride
      ? (Number.isFinite(enteredTransportCost) ? Math.max(0, enteredTransportCost) : 0)
      : tx?.vehicle_source === 'hired'
        ? (tx.hire_cost && Number(tx.hire_cost) > 0 ? Number(tx.hire_cost) : hireCalc.hireCost)
        : 0;

    // Item Transport Cost is Total Transport Cost / each item final weight (apportioned strictly)
    const rowsWithHire = rowDetails.map((r) => {
      const itemTransportShare = totalFinal > 0 && hireCost > 0 ? (r.fw / totalFinal) * hireCost : 0;
      const unitTransportCost = r.fw > 0 ? itemTransportShare / r.fw : 0;
      return {
        ...r,
        itemTransportShare,
        unitTransportCost,
        totalItemCost: r.computedAmount + itemTransportShare,
      };
    });

    const grandTotal = totalScrapAmount + hireCost;

    return {
      totalSupplier,
      totalShort,
      totalReturn,
      totalDust,
      totalBag,
      totalFinal,
      totalScrapAmount,
      hireCost,
      hireCalc,
      grandTotal,
      rowsWithHire,
    };
  }, [itemRows, tx, transportCostOverride]);

  async function handleSaveItems() {
    if (!tx || !canEdit || !tx.scale2_completed) return;
    const validRows = itemRows.filter((r) => r.scrap_item_id);
    if (validRows.length === 0) {
      setStageError('Add at least one item with a completed Scale 3 final weight.');
      return;
    }
    if (validRows.some((row) => !(Number(row.final_weight) > 0) || !(Number(row.scale2_weight || row.supplier_weight) > 0))) {
      setStageError('Every item needs completed Scale 2 and Scale 3 weights before costing can be finalized.');
      return;
    }
    if (transportCostOverride.trim() && (!Number.isFinite(Number(transportCostOverride)) || Number(transportCostOverride) < 0)) {
      setStageError('Transport cost must be a valid non-negative amount.');
      return;
    }
    if (validRows.some((row) => row.short_weight.trim() && (!Number.isFinite(Number(row.short_weight)) || Number(row.short_weight) < 0))) {
      setStageError('Manual short values must be valid non-negative weights.');
      return;
    }
    if (new Set(validRows.map((row) => row.scrap_item_id)).size !== validRows.length) {
      setStageError('Each scrap item can only appear once in the final weighing.');
      return;
    }
    const scale2ItemIds = new Set(items.map((item) => item.scrap_item_id));
    if ([...scale2ItemIds].some((itemId) => !validRows.some((row) => row.scrap_item_id === itemId))) {
      setStageError('Finalize every item recorded on Scale 2 before saving the load.');
      return;
    }
    setStageError(null);
    setSaving(true);

    const totalFinal = calculatedTotals.totalFinal;
    const totalHire = calculatedTotals.hireCost;

    const itemPayloads = validRows.map((row) => {
      const sw = parseFloat(row.scale2_weight) || parseFloat(row.supplier_weight) || 0;
      const fw = parseFloat(row.final_weight) || 0;
      const dw = parseFloat(row.dust_weight) || 0;
      const bw = parseFloat(row.bag_weight) || 0;
      const rw = parseFloat(row.return_weight) || 0;
      const price = parseFloat(row.price_per_kg) || 0;

      const short = calculateRowShort(row);
      const payable = fw + (row.pay_dust ? dw : 0) + (row.pay_short ? short : 0);
      const amount = payable * price;
      const hireShare = totalFinal > 0 && totalHire > 0 ? (fw / totalFinal) * totalHire : 0;

      return {
        transaction_id: transactionId,
        scrap_item_id: row.scrap_item_id,
        supplier_weight: sw,
        scale2_weight: sw,
        final_weight: fw,
        short_weight: short,
        short_weight_override: row.short_weight.trim() ? Number(row.short_weight) : null,
        return_weight: rw,
        dust_weight: dw,
        bag_weight: bw,
        overall_deduction: Number(row.overall_deduction) || 0,
        payable_weight: payable,
        price_per_kg: price,
        supplier_item_price_rate: row.supplier_item_price_rate == null || row.supplier_item_price_rate === ''
          ? null
          : Number(row.supplier_item_price_rate),
        amount,
        pay_dust: row.pay_dust,
        pay_short: row.pay_short,
        parts_data: row.parts_data || null,
        hire_cost_share: hireShare,
      };
    });

    const { error: updateError } = await supabase.from('transactions').update({
      transaction_items: itemPayloads,
      final_weight: calculatedTotals.totalFinal,
      total_short: calculatedTotals.totalShort,
      total_return: calculatedTotals.totalReturn,
      total_dust: calculatedTotals.totalDust,
      total_bag: calculatedTotals.totalBag,
      hire_cost: totalHire,
      total_amount: calculatedTotals.grandTotal,
      is_custom_hire_cost: transportCostOverride.trim() !== '',
      scale3_completed: true,
      status: 'finalizing' as TransactionStatus,
    }).eq('id', transactionId);
    if (updateError) {
      setSaving(false);
      window.alert(`Could not save load items: ${updateError.message}`);
      return;
    }

    setSaving(false);
    setItemsOpen(false);
    load();
  }

  async function handleComplete() {
    if (!tx || !canEdit || !tx.scale2_completed || !tx.scale3_completed || items.length === 0 || items.some((item) => Number(item.final_weight) <= 0)) {
      setStageError('Complete Scale 1, every Scale 2 item, and all Scale 3 final weights before completing this load.');
      return;
    }
    setStageError(null);
    setSaving(true);

    const stockByItem = items.reduce<Record<string, number>>((totals, item) => {
      totals[item.scrap_item_id] = (totals[item.scrap_item_id] || 0) + Number(item.payable_weight || 0);
      return totals;
    }, {});
    const { data: existingMovements, error: movementsError } = await supabase
      .from('stock_movements')
      .select('*')
      .eq('transaction_id', transactionId);
    if (movementsError) {
      setSaving(false);
      window.alert(`Could not finalize load stock: ${movementsError.message}`);
      return;
    }

    for (const [scrapItemId, quantity] of Object.entries(stockByItem)) {
      const movement = existingMovements?.find((candidate: { id?: string; scrap_item_id?: string | { id?: string }; reference?: string }) => {
        const candidateItemId = typeof candidate.scrap_item_id === 'string'
          ? candidate.scrap_item_id
          : candidate.scrap_item_id?.id;
        return candidateItemId === scrapItemId && (
          candidate.reference?.startsWith('Buffer Stock:') ||
          candidate.reference === `Load #${tx.transaction_number} completed` ||
          candidate.reference === `Load #${tx.transaction_number}`
        );
      });
      const payload = {
        scrap_item_id: scrapItemId,
        transaction_id: transactionId,
        type: 'inward' as const,
        quantity,
        reference: `Load #${tx.transaction_number} completed`,
        created_by: user?.id,
      };
      const { error: stockError } = movement
        ? await supabase.from('stock_movements').update(payload).eq('id', movement.id)
        : await supabase.from('stock_movements').insert(payload);
      if (stockError) {
        setSaving(false);
        window.alert(`Could not finalize load stock: ${stockError.message}`);
        return;
      }
    }

    const activeItemIds = new Set(Object.keys(stockByItem));
    for (const movement of existingMovements ?? []) {
      const loadReference = `Load #${tx.transaction_number} completed`;
      const isLoadInward = movement.type === 'inward' && (
        movement.reference === loadReference ||
        movement.reference === `Load #${tx.transaction_number}` ||
        movement.reference?.startsWith('Buffer Stock:')
      );
      if (!isLoadInward || Number(movement.quantity) === 0) continue;
      const movementItemId = typeof movement.scrap_item_id === 'string'
        ? movement.scrap_item_id
        : movement.scrap_item_id?.id;
      if (movementItemId && activeItemIds.has(movementItemId)) continue;
      const { error: stockError } = await supabase.from('stock_movements')
        .update({
          quantity: 0,
          reference: `${loadReference}; removed item (${Number(movement.quantity) || 0} kg)`,
        })
        .eq('id', movement.id);
      if (stockError) {
        setSaving(false);
        window.alert(`Could not finalize load stock: ${stockError.message}`);
        return;
      }
    }

    const { error: updateError } = await supabase.from('transactions')
      .update({ status: 'completed' as TransactionStatus })
      .eq('id', transactionId);
    if (updateError) {
      setSaving(false);
      window.alert(`Could not complete the load: ${updateError.message}`);
      return;
    }

    setSaving(false);
    load();
  }

  async function handleReopenCancelledLoad() {
    if (!tx || !canEdit || tx.status !== 'cancelled') return;
    const hasScale2Weights = Boolean(tx.scale2_completed) || items.some((item) => Number(item.scale2_weight ?? item.supplier_weight) > 0);
    const hasScale3Weights = Boolean(tx.scale3_completed) || items.some((item) => Number(item.final_weight) > 0);
    const hasGrossAndTare = Number(tx.first_weight) > 0 && Number(tx.second_weight) > 0;
    const nextStatus: TransactionStatus = hasScale2Weights && hasScale3Weights
      ? 'finalizing'
      : hasGrossAndTare
        ? 'second_weighing'
        : Number(tx.first_weight) > 0 ? 'first_weighing' : 'request_received';

    setSaving(true);
    setStageError(null);
    const { error } = await supabase.from('transactions').update({
      status: nextStatus,
      scale2_completed: hasScale2Weights,
      scale3_completed: hasScale2Weights && hasScale3Weights,
    }).eq('id', transactionId);
    if (error) {
      setStageError(error.message || 'Could not reopen the cancelled load.');
      setSaving(false);
      return;
    }
    setSaving(false);
    await load();
  }

  async function handleCancel() {
    if (!canEdit) return;
    setCancelConfirm(false);
    const { data: movements, error: movementsError } = await supabase
      .from('stock_movements')
      .select('*')
      .eq('transaction_id', transactionId);
    if (movementsError) {
      window.alert(`Could not cancel load stock: ${movementsError.message}`);
      return;
    }
    for (const movement of movements ?? []) {
      if (!movement.reference?.startsWith('Buffer Stock:')) continue;
      const initialQuantity = Number(movement.quantity) || 0;
      const { error: stockError } = await supabase.from('stock_movements')
        .update({
          quantity: 0,
          reference: `Cancelled buffer stock for Load #${tx?.transaction_number} (reversed ${initialQuantity} kg)`,
        })
        .eq('id', movement.id);
      if (stockError) {
        window.alert(`Could not cancel load stock: ${stockError.message}`);
        return;
      }
    }
    const { error: cancelError } = await supabase.from('transactions')
      .update({ status: 'cancelled' as TransactionStatus })
      .eq('id', transactionId);
    if (cancelError) {
      window.alert(`Could not cancel load: ${cancelError.message}`);
      return;
    }
    load();
  }

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;
  if (!tx) {
    return (
      <div className="py-20 flex flex-col items-center gap-4 text-center text-slate-500">
        <p>{loadError || 'Load not found'}</p>
        <Button variant="outline" onClick={onBack}>
          <ArrowLeft size={16} /> Back to loads
        </Button>
      </div>
    );
  }

  const totalItemFinalWeight = items.reduce((s, i) => s + Number(i.final_weight || 0), 0);
  const totalItemScale2Weight = items.reduce((s, i) => s + Number(i.scale2_weight ?? i.supplier_weight ?? 0), 0);
  const totalItemBagWeight = items.reduce((s, i) => s + Number(i.bag_weight || 0), 0);
  const printPriceSummary = buildPrintPriceSummary(items);
  const scale1NetWeight = Number(tx.common_weight || 0);
  const scale1Variance = totalItemScale2Weight > 0 && scale1NetWeight > 0 ? scale1NetWeight - totalItemScale2Weight : 0;

  return (
    <div id="load-print-root" className="space-y-6 animate-fade-in">
      <div className="no-print space-y-3 rounded-xl border border-slate-200 bg-white p-4">
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={activeTemplateId}
            onChange={(event) => applyPrintTemplate(event.target.value)}
            className="w-full sm:w-64"
            aria-label="Print layout template"
          >
            <option value="custom">Custom layout (unsaved)</option>
            <optgroup label="Built-in templates">
              {BUILT_IN_PRINT_TEMPLATES.map((template) => (
                <option key={template.id} value={template.id}>{template.name}</option>
              ))}
            </optgroup>
            {printTemplates.length > 0 && (
              <optgroup label="My saved templates">
                {printTemplates.map((template) => (
                  <option key={template.id} value={template.id}>{template.name}</option>
                ))}
              </optgroup>
            )}
          </Select>

          {canSaveTemplates && (
            <>
              <Input
                value={templateName}
                onChange={(event) => setTemplateName(event.target.value)}
                placeholder="New template name"
                maxLength={60}
                className="w-full sm:w-52"
                aria-label="New print template name"
              />
              <Button
                size="sm"
                variant="outline"
                onClick={handleSavePrintTemplate}
                disabled={savingTemplate || !templateName.trim()}
              >
                <Save size={15} /> {savingTemplate ? 'Saving...' : 'Save template'}
              </Button>
            </>
          )}

          {canDeleteTemplates && printTemplates.some((template) => template.id === activeTemplateId) && (
            <Button
              size="sm"
              variant="danger"
              onClick={() => setDeleteTemplateId(activeTemplateId)}
            >
              <Trash2 size={15} /> Delete template
            </Button>
          )}
        </div>

        <p className="text-xs text-slate-500">
          Select the areas to include, then drag them into the order you want in the PDF.
          {templatesLoading ? ' Loading saved templates...' : ''}
        </p>
        <div className="grid gap-2 sm:grid-cols-2">
          {printOrder.map((area, index) => (
            <div
              key={area}
              draggable
              onDragStart={(event) => {
                event.dataTransfer.setData('text/plain', area);
                event.dataTransfer.effectAllowed = 'move';
              }}
              onDragOver={(event) => {
                event.preventDefault();
                event.dataTransfer.dropEffect = 'move';
              }}
              onDrop={(event) => {
                event.preventDefault();
                const draggedArea = event.dataTransfer.getData('text/plain');
                if (isPrintArea(draggedArea)) movePrintArea(draggedArea, index);
              }}
              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-slate-50 p-2"
            >
              <GripVertical size={16} className="shrink-0 cursor-grab text-slate-400" aria-hidden="true" />
              <label className="flex min-w-0 flex-1 items-center gap-2 text-sm text-slate-700">
                <input
                  type="checkbox"
                  checked={printSelection[area]}
                  onChange={(event) => {
                    setPrintSelection((current) => ({ ...current, [area]: event.target.checked }));
                    setActiveTemplateId('custom');
                    setPdfError(null);
                  }}
                />
                <span>{PRINT_AREA_LABELS[area]}</span>
              </label>
              <button
                type="button"
                onClick={() => movePrintArea(area, index - 1)}
                disabled={index === 0}
                className="rounded p-1 text-slate-500 hover:bg-white disabled:opacity-30"
                aria-label={`Move ${PRINT_AREA_LABELS[area]} up`}
              >
                <ChevronUp size={15} />
              </button>
              <button
                type="button"
                onClick={() => movePrintArea(area, index + 1)}
                disabled={index === printOrder.length - 1}
                className="rounded p-1 text-slate-500 hover:bg-white disabled:opacity-30"
                aria-label={`Move ${PRINT_AREA_LABELS[area]} down`}
              >
                <ChevronDown size={15} />
              </button>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Button
            size="sm"
            onClick={openPdfPreview}
            disabled={!printOrder.some((area) => printSelection[area])}
          >
            <Eye size={16} /> Preview PDF
          </Button>
          {pdfError && <p className="text-sm text-red-600" role="alert">{pdfError}</p>}
          {templateError && <p className="text-sm text-red-600" role="alert">{templateError}</p>}
        </div>
      </div>

      <Modal
        open={previewOpen}
        onClose={() => setPreviewOpen(false)}
        title="Print Preview"
        subtitle="Review the selected areas and their order before downloading."
        size="xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setPreviewOpen(false)}>Back to layout</Button>
            <Button onClick={handleDownloadPdf} disabled={downloadingPdf || !previewReady}>
              {downloadingPdf ? <Spinner size={16} /> : <Download size={16} />}
              {downloadingPdf ? 'Generating PDF...' : 'Download PDF'}
            </Button>
          </>
        }
      >
        <div className="max-h-[65vh] overflow-auto rounded-lg border border-slate-200 bg-slate-100 p-3">
          <div ref={previewContentRef} className="pdf-preview-content mx-auto space-y-4 bg-white p-4" />
        </div>
        {pdfError && <p className="mt-3 text-sm text-red-600" role="alert">{pdfError}</p>}
      </Modal>

      {/* Top Header */}
      <div data-print-area="header" className={`${printAreaClass('header')} flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-5 rounded-2xl border border-slate-200`}>
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="p-2 rounded-xl text-slate-500 hover:bg-slate-100 transition-colors">
            <ArrowLeft size={20} />
          </button>
          <div>
            <div className="flex items-center gap-2">
              {isEditingName ? (
                <div className="flex items-center gap-2">
                  <Input
                    value={editedName}
                    onChange={(e) => setEditedName(e.target.value)}
                    className="font-bold text-lg h-9 w-64"
                    placeholder="Enter Load Name"
                  />
                  <button
                    onClick={handleSaveLoadName}
                    className="p-2 rounded-lg bg-emerald-600 text-white hover:bg-emerald-700"
                    title="Save Load Name"
                  >
                    <Check size={16} />
                  </button>
                  <button
                    onClick={() => { setIsEditingName(false); setEditedName(tx.transaction_number); }}
                    className="p-2 rounded-lg bg-slate-100 text-slate-600 hover:bg-slate-200"
                    title="Cancel"
                  >
                    <X size={16} />
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <h2 className="text-xl font-black text-slate-900">{tx.transaction_number}</h2>
                  {canEdit && (
                    <button
                      onClick={() => setIsEditingName(true)}
                      className="p-1 rounded text-slate-400 hover:text-slate-700 hover:bg-slate-100 transition-colors"
                      title="Rename Load"
                    >
                      <Pencil size={14} />
                    </button>
                  )}
                </div>
              )}
              <span className="text-xs px-2.5 py-0.5 rounded-full bg-slate-100 text-slate-700 font-semibold">
                {VEHICLE_SOURCE_LABELS[tx.vehicle_source]}
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-0.5">
              Sent by <strong className="text-slate-800">{tx.suppliers?.name}</strong> • Received {formatDate(tx.request_date)} • Vehicle {tx.vehicles?.vehicle_number || 'not assigned'}
            </p>
            <div className="no-print mt-2 flex flex-wrap items-center gap-2 text-xs">
              <span className="font-medium text-slate-600">Load date (used for target progress):</span>
              {isEditingLoadDate ? (
                <>
                  <Input
                    type="date"
                    value={editedLoadDate}
                    onChange={(e) => setEditedLoadDate(e.target.value)}
                    className="h-8 w-auto py-1 text-xs"
                    aria-label="Load date"
                  />
                  <button
                    type="button"
                    onClick={handleSaveLoadDate}
                    disabled={saving || !editedLoadDate}
                    className="rounded-md bg-emerald-600 p-1.5 text-white hover:bg-emerald-700 disabled:opacity-50"
                    title="Save load date"
                  >
                    <Check size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setIsEditingLoadDate(false);
                      setEditedLoadDate(tx.request_date?.slice(0, 10) || '');
                      setStageError(null);
                    }}
                    disabled={saving}
                    className="rounded-md bg-slate-100 p-1.5 text-slate-600 hover:bg-slate-200 disabled:opacity-50"
                    title="Cancel load date edit"
                  >
                    <X size={14} />
                  </button>
                </>
              ) : canEdit ? (
                <>
                  <span className="font-semibold text-slate-800">{formatDate(tx.request_date)}</span>
                  <button
                    type="button"
                    onClick={() => {
                      setEditedLoadDate(tx.request_date?.slice(0, 10) || '');
                      setIsEditingLoadDate(true);
                      setStageError(null);
                    }}
                    className="rounded p-1 text-slate-400 hover:bg-slate-100 hover:text-slate-700"
                    title="Edit load date"
                  >
                    <Pencil size={13} />
                  </button>
                </>
              ) : (
                <span className="font-semibold text-slate-800">{formatDate(tx.request_date)}</span>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center gap-2">
          {!canEdit && (
            <span className="text-xs px-2.5 py-1 rounded-lg bg-amber-50 text-amber-800 border border-amber-200 flex items-center gap-1">
              <ShieldAlert size={14} className="text-amber-600" /> View Only
            </span>
          )}
          <Badge className={STATUS_COLORS[tx.status]}>{STATUS_LABELS[tx.status]}</Badge>
        </div>
      </div>

      {/* Streamlined Status Stepper */}
      {tx.status !== 'cancelled' && (
        <Card className="no-print">
          <div className="flex items-center justify-between overflow-x-auto pb-1">
            {STATUS_FLOW.map((s, idx) => {
              const done = idx <= currentStepIndex;
              const isCurrent = idx === currentStepIndex;
              return (
                <div key={s} className="flex items-center flex-1 min-w-0">
                  <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold transition-all ${
                      done ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-400'
                    } ${isCurrent ? 'ring-4 ring-emerald-100' : ''}`}>
                      {done ? <CheckCircle2 size={16} /> : idx + 1}
                    </div>
                    <span className={`text-xs whitespace-nowrap ${done ? 'text-slate-800 font-bold' : 'text-slate-400'}`}>
                      {STATUS_LABELS[s]}
                    </span>
                  </div>
                  {idx < STATUS_FLOW.length - 1 && (
                    <div className={`flex-1 h-0.5 mx-2 ${idx < currentStepIndex ? 'bg-emerald-400' : 'bg-slate-200'}`} />
                  )}
                </div>
              );
            })}
          </div>
        </Card>
      )}

      {/* Stage Actions Bar (Controller Only) */}
      <Card title="Stage Actions (Scrap Controller)" className="no-print">
        {!canEdit ? (
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600 flex items-center gap-2">
            <ShieldAlert size={16} className="text-amber-600" />
            <span>Editing and advancing stages is disabled by your assigned permissions.</span>
          </div>
        ) : (
          <div className="flex flex-wrap gap-3">
            {tx.status === 'request_received' && (
              <Button onClick={openWeighing} disabled={saving}>
                <Scale size={18} /> Enter Scale 1 (First Weighing - Gross)
              </Button>
            )}
            {tx.status === 'first_weighing' && (
              <Button onClick={openWeighing} disabled={saving}>
                <Scale size={18} /> Enter Scale 1 (Second Weighing - Tare)
              </Button>
            )}
            {tx.status === 'second_weighing' && !tx.scale2_completed && (
              <Button onClick={openScale2Editor} disabled={saving || !tx.common_weight}>
                <Scale size={18} /> Record Scale 2 Item Weights
              </Button>
            )}
            {tx.status === 'second_weighing' && tx.scale2_completed && (
              <>
                <Button variant="secondary" onClick={openScale2Editor} disabled={saving}>
                  <Scale size={18} /> Edit Scale 2 Weights
                </Button>
                <Button onClick={openItemsEditor} disabled={saving}>
                  <Calculator size={18} /> Enter Scale 3 Final Weights & Costs
                </Button>
              </>
            )}
            {tx.status === 'finalizing' && (
              <>
                <Button variant="outline" onClick={openScale2Editor} disabled={saving}>
                  <Scale size={18} /> Edit Scale 2 Weights
                </Button>
                <Button variant="secondary" onClick={openItemsEditor} disabled={saving || !tx.scale2_completed}>
                  <Calculator size={18} /> Edit Scale 3 Final Weights & Costs
                </Button>
                <Button onClick={handleComplete} disabled={saving || items.length === 0 || !tx.scale2_completed || !tx.scale3_completed} className="bg-emerald-600 text-white">
                  <CheckCircle2 size={18} /> Complete Load
                </Button>
              </>
            )}
            {tx.status === 'completed' && (
              <>
                <Button variant="outline" onClick={openScale2Editor} disabled={saving}>
                  <Scale size={18} /> Edit Completed Scale 2 Weights
                </Button>
                <Button variant="secondary" onClick={openItemsEditor} disabled={saving}>
                  <Calculator size={18} /> Edit Completed Final Weights & Costs
                </Button>
              </>
            )}
            {tx.status === 'cancelled' && (
              <Button onClick={handleReopenCancelledLoad} disabled={saving}>
                <CheckCircle2 size={18} /> Reopen Cancelled Load
              </Button>
            )}
            {tx.status !== 'completed' && tx.status !== 'cancelled' && (
              <Button variant="danger" onClick={() => setCancelConfirm(true)} disabled={saving}>
                Cancel Load
              </Button>
            )}
          </div>
        )}
        {stageError && <p className="mt-3 text-sm text-red-600" role="alert">{stageError}</p>}
      </Card>

      {/* Two Scales & Weighbridge Comparison Cards */}
      <div data-print-area="weights" className={`${printAreaClass('weights')} weights-print-grid grid grid-cols-1 md:grid-cols-2 gap-5`}>
        {/* Scale 1: Weighbridge Gross/Tare */}
        <Card title="Scale 1: Weighbridge (Gross & Tare)">
          <div className="space-y-3">
            <div className="flex justify-between text-sm">
              <span className="text-slate-500">First Weight (Gross with vehicle):</span>
              <span className="font-semibold text-slate-900">{tx.first_weight ? formatWeight(Number(tx.first_weight)) : '-'}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-500">Second Weight (Tare after unloading):</span>
              <span className="font-semibold text-slate-900">{tx.second_weight ? formatWeight(Number(tx.second_weight)) : '-'}</span>
            </div>
            <div className="flex justify-between text-sm pt-2 border-t border-slate-100">
              <span className="font-bold text-slate-700">Scale 1 Net Total Weight:</span>
              <span className="font-black text-slate-900 text-base">{tx.common_weight ? formatWeight(Number(tx.common_weight)) : '-'}</span>
            </div>

            {totalItemScale2Weight > 0 && scale1NetWeight > 0 && (
              <div className="p-2.5 rounded-lg bg-blue-50/70 border border-blue-200 text-xs flex justify-between items-center text-blue-900">
                <span>Scale 2 item total ({formatWeight(totalItemScale2Weight)}) vs Scale 1:</span>
                <span className="font-bold">
                  {scale1Variance >= 0 ? `+${formatWeight(scale1Variance)}` : formatWeight(scale1Variance)}
                </span>
              </div>
            )}
          </div>
        </Card>

        {/* Per-item Scale 2 and Scale 3 overview */}
        <Card title="Separate Item Weights">
          <div className="space-y-3">
            <div className="flex justify-between text-sm">
              <span className="text-slate-500">Scale 2 Items Recorded:</span>
              <span className="font-bold text-slate-900">{items.length} Materials</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-500">Scale 2 item weight total:</span>
              <span className="font-bold text-slate-900">{formatWeight(totalItemScale2Weight)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-500">Scale 3 final weight total:</span>
              <span className="font-black text-slate-900 text-base">{formatWeight(totalItemFinalWeight)}</span>
            </div>
            <div className="flex justify-between text-sm pt-2 border-t border-slate-100">
              <span className="font-medium text-slate-600">Transport Hire Cost:</span>
              <span className="font-bold text-amber-700">{tx.hire_cost ? formatCurrency(Number(tx.hire_cost)) : formatCurrency(0)}</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="font-bold text-slate-800">Grand Total Load Payable:</span>
              <span className="font-black text-emerald-700 text-base">{formatCurrency(Number(tx.total_amount))}</span>
            </div>
            {items.length === 0 ? (
              <p className="border-t border-slate-100 pt-3 text-xs text-slate-400">No separate item weights recorded yet.</p>
            ) : (
              <div className="overflow-x-auto border-t border-slate-100 pt-3">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 text-left text-slate-500">
                      <th className="py-2 pr-2">Scrap Item</th>
                      <th className="pl-2 py-2 text-right">Scale 3 Final</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {items.map((item) => {
                      const parts = item.parts_data || [];
                      return (
                        <Fragment key={item.id}>
                          <tr>
                            <td className="py-2 pr-2 font-semibold text-slate-800">{item.scrap_items?.name ?? 'Unknown item'}</td>
                            <td className="pl-2 py-2 text-right font-bold">
                              {Number(item.final_weight) > 0 ? formatWeight(Number(item.final_weight)) : '-'}
                            </td>
                          </tr>
                          {parts.length > 0 && (
                            <tr>
                              <td colSpan={2} className="pb-3 pl-3 pr-1">
                                <p className="mb-1 font-semibold text-slate-600">Multi-part weighing</p>
                                <table className="w-full text-[11px] text-slate-600">
                                  <thead>
                                    <tr className="text-left text-slate-400">
                                      <th className="py-1 pr-2">Part</th>
                                      <th className="pl-2 py-1 text-right">Part Weight</th>
                                    </tr>
                                  </thead>
                                  <tbody>
                                    {parts.map((part) => (
                                      <tr key={part.id || part.part_number}>
                                        <td className="py-1 pr-2">Part {part.part_number}</td>
                                        <td className="pl-2 py-1 text-right font-medium">{formatWeight(Number(part.net_weight) || 0)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                                {Number(item.overall_deduction) > 0 && (
                                  <p className="mt-1 text-right text-amber-700">
                                    Overall deduction: {formatWeight(Number(item.overall_deduction))}
                                  </p>
                                )}
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                  <tfoot>
                    <tr className="border-t border-slate-200 font-bold text-slate-700">
                      <td className="py-2 pr-2">Total</td>
                      <td className="pl-2 py-2 text-right">{formatWeight(totalItemFinalWeight)}</td>
                    </tr>
                  </tfoot>
                </table>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Scale 3 final item cost breakdown */}
      <div data-print-area="costs" className={printAreaClass('costs')}>
        <Card
          title="Load Item Price Summary"
          subtitle="Zero-weight dust and return lines are omitted. Item details remain visible on screen but are not included in the printout."
        >
        {printPriceSummary.rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold text-slate-600">
                  <th className="px-3 py-2.5">Item</th>
                  <th className="px-3 py-2.5 text-right">Quantity</th>
                  <th className="px-3 py-2.5 text-right">Price</th>
                  <th className="px-3 py-2.5 text-right">Total</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {printPriceSummary.rows.map((row, index) => (
                  <tr key={`${row.label}-${index}`}>
                    <td className="px-3 py-2.5 font-semibold text-slate-800">{row.label}</td>
                    <td className="px-3 py-2.5 text-right">{formatWeight(row.quantity)}</td>
                    <td className="px-3 py-2.5 text-right">{row.pricePerKg == null ? '-' : formatCurrency(row.pricePerKg)}</td>
                    <td className="px-3 py-2.5 text-right">{row.total == null ? '-' : formatCurrency(row.total)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold">
                  <td className="px-3 py-3" colSpan={3}>Total</td>
                  <td className="px-3 py-3 text-right">{formatCurrency(printPriceSummary.totalAmount)}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        <div className="no-print">
        {items.length === 0 ? (
          <div className="py-8 text-center text-slate-400 text-sm">
            No Scale 3 item weights finalized yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left bg-slate-50 text-slate-600 text-xs font-semibold">
                  <th className="px-3 py-2.5">Scrap Item</th>
                  <th className="px-3 py-2.5 text-right">Scale 2 Wt</th>
                  <th className="px-3 py-2.5 text-right font-bold text-slate-800">Scale 3 Final</th>
                  <th className="px-3 py-2.5 text-right">Dust Wt</th>
                  <th className="px-3 py-2.5 text-right">Bag Wt</th>
                  <th className="px-3 py-2.5 text-right text-red-600">Return Wt</th>
                  <th className="px-3 py-2.5 text-right text-amber-600">Short Wt</th>
                  <th className="px-3 py-2.5 text-right font-bold">Payable Wt</th>
                  <th className="px-3 py-2.5 text-right">Price/kg</th>
                  <th className="px-3 py-2.5 text-right text-amber-800">Item Transport Cost</th>
                  <th className="px-3 py-2.5 text-right">Cost/kg incl. freight</th>
                  <th className="px-3 py-2.5 text-right font-bold text-slate-900">Total Item Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((i) => {
                  const fw = Number(i.final_weight) || 0;
                  const scale2Weight = Number(i.scale2_weight ?? i.supplier_weight) || 0;
                  const itemTransportShare = totalItemFinalWeight > 0 && Number(tx.hire_cost || 0) > 0
                    ? (fw / totalItemFinalWeight) * Number(tx.hire_cost)
                    : 0;
                  const unitFreight = fw > 0 ? itemTransportShare / fw : 0;
                  const totalItemCost = Number(i.amount) + itemTransportShare;
                  const effectiveCostPerKg = fw > 0 ? totalItemCost / fw : 0;
                  const parts = i.parts_data || [];

                  return (
                    <Fragment key={i.id}>
                    <tr className="hover:bg-slate-50/50">
                      <td className="px-3 py-2.5 font-bold text-slate-900">{i.scrap_items?.name ?? '-'}</td>
                      <td className="px-3 py-2.5 text-right text-slate-600">{scale2Weight.toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right font-black text-slate-900">{Number(i.final_weight).toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right text-slate-600">{Number(i.dust_weight).toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right text-slate-600">{Number(i.bag_weight || 0).toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right text-red-500">{Number(i.return_weight).toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right text-amber-600 font-semibold">{Number(i.short_weight).toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-slate-900 bg-slate-50/50">{Number(i.payable_weight).toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right text-slate-600">{formatCurrency(Number(i.price_per_kg))}</td>
                      <td className="px-3 py-2.5 text-right text-amber-700 font-semibold">
                        {formatCurrency(itemTransportShare)}
                        <span className="block text-[10px] text-slate-400">({formatCurrency(unitFreight)}/kg)</span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold text-slate-700">{formatCurrency(effectiveCostPerKg)}/kg</td>
                      <td className="px-3 py-2.5 text-right font-black text-slate-900">{formatCurrency(totalItemCost)}</td>
                    </tr>
                    {parts.length > 0 && (
                      <tr className="bg-slate-50/80">
                        <td colSpan={12} className="px-4 py-2.5">
                          <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs">
                            <strong className="text-slate-700">Multi-part weighing</strong>
                            {parts.map((part) => (
                              <span key={part.id || part.part_number} className="text-slate-600">
                                Part {part.part_number}: <strong>{formatWeight(Number(part.net_weight) || 0)}</strong>
                              </span>
                            ))}
                            {Number(i.overall_deduction) > 0 && (
                              <span className="font-medium text-amber-700">Overall deduction: {Number(i.overall_deduction).toFixed(2)} kg</span>
                            )}
                          </div>
                        </td>
                      </tr>
                    )}
                    </Fragment>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold text-xs">
                  <td className="px-3 py-3 text-slate-900">Total</td>
                  <td className="px-3 py-3 text-right">{totalItemScale2Weight.toFixed(2)} kg</td>
                  <td className="px-3 py-3 text-right text-slate-900">{totalItemFinalWeight.toFixed(2)} kg</td>
                  <td className="px-3 py-3 text-right text-slate-600">{Number(tx.total_dust || 0).toFixed(2)} kg</td>
                  <td className="px-3 py-3 text-right text-slate-600">{totalItemBagWeight.toFixed(2)} kg</td>
                  <td className="px-3 py-3 text-right text-red-500">{Number(tx.total_return || 0).toFixed(2)} kg</td>
                  <td className="px-3 py-3 text-right text-amber-600">{Number(tx.total_short || 0).toFixed(2)} kg</td>
                  <td className="px-3 py-3"></td>
                  <td className="px-3 py-3"></td>
                  <td className="px-3 py-3 text-right text-amber-700">{formatCurrency(Number(tx.hire_cost || 0))}</td>
                  <td className="px-3 py-3 text-right text-slate-700">
                    {totalItemFinalWeight > 0 ? `${formatCurrency(Number(tx.total_amount) / totalItemFinalWeight)}/kg` : '-'}
                  </td>
                  <td className="px-3 py-3 text-right text-emerald-800 text-sm font-black">{formatCurrency(Number(tx.total_amount))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
        </div>
        </Card>
      </div>

      {/* COMPLETE LOAD TRACEABILITY IN OTHER SECTIONS */}
      <div data-print-area="traceability" className={`${printAreaClass('traceability')} grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4`}>
        {/* Supplier / Who Sent */}
        <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-2">
          <div className="flex items-center gap-2 text-slate-700 font-bold text-sm">
            <ClipboardList size={16} className="text-blue-600" />
            <span>Supplier Who Sent</span>
          </div>
          <p className="font-semibold text-slate-900">{tx.suppliers?.name}</p>
          <p className="text-xs text-slate-500">{tx.suppliers?.phone || 'No phone'}</p>
          <p className="text-xs text-slate-400 truncate">{tx.suppliers?.address || 'No address'}</p>
        </div>

        {/* Stock Overview Connection */}
        <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-2">
          <div className="flex items-center gap-2 text-slate-700 font-bold text-sm">
            <Boxes size={16} className="text-purple-600" />
            <span>Stock Inventory</span>
          </div>
          <p className="text-xs text-slate-600">
            {tx.status === 'completed'
              ? `Credited ${formatWeight(totalItemFinalWeight)} to inward inventory`
              : 'Will credit stock upon completion'}
          </p>
          <span className={`inline-block text-[11px] font-semibold px-2 py-0.5 rounded-full ${
            tx.status === 'completed' ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'
          }`}>
            {tx.status === 'completed' ? 'In Stock Ledger' : 'Pending Weighing'}
          </span>
        </div>

        {/* Supplier Target Connection */}
        <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-2">
          <div className="flex items-center gap-2 text-slate-700 font-bold text-sm">
            <Target size={16} className="text-emerald-600" />
            <span>Supplier Target Period</span>
          </div>
          <p className="text-xs text-slate-600">
            Tracked in monthly target period: <strong>{formatDate(tx.request_date)}</strong>
          </p>
          <p className="text-xs text-slate-500">Contributes to per-item target achievement</p>
        </div>

        {/* Casting & Production Connection */}
        <div className="p-4 bg-white border border-slate-200 rounded-xl space-y-2">
          <div className="flex items-center gap-2 text-slate-700 font-bold text-sm">
            <Factory size={16} className="text-amber-600" />
            <span>Casting Production</span>
          </div>
          <p className="text-xs text-slate-600">
            Available for Cable / Ladder billet melting recipes once completed.
          </p>
          <p className="text-xs text-slate-400">{items.map((i) => i.scrap_items?.name).join(', ') || 'Scrap materials'}</p>
        </div>
      </div>

      {/* Weighing Modal (Scale 1) */}
      <Modal
        open={weighingOpen}
        onClose={() => setWeighingOpen(false)}
        title={tx.status === 'request_received' ? 'Scale 1: First Weighing (Gross)' : 'Scale 1: Second Weighing (Tare)'}
        subtitle="Weighbridge reading for the full vehicle to compute common load net weight"
        footer={
          <>
            <Button variant="outline" onClick={() => setWeighingOpen(false)}>Cancel</Button>
            {canEdit && <Button onClick={handleSaveWeighing} disabled={saving}>{saving ? <Spinner size={18} /> : 'Save Weighing'}</Button>}
          </>
        }
      >
        <div className="space-y-4">
          {tx.status === 'request_received' && (
            <Field label="First Weight - Gross (Vehicle with loaded scrap) in kg">
              <Input
                type="number"
                step="0.001"
                value={weighingForm.first_weight}
                onChange={(e) => setWeighingForm({ ...weighingForm, first_weight: e.target.value })}
                placeholder="e.g. 15000"
              />
            </Field>
          )}

          {tx.status === 'first_weighing' && (
            <>
              <div className="bg-slate-50 rounded-lg p-3 flex justify-between text-sm">
                <span className="text-slate-500">First Weight (Gross with Scrap)</span>
                <span className="font-bold text-slate-900">{formatWeight(Number(tx.first_weight))}</span>
              </div>
              <Field label="Second Weight - Tare (Vehicle empty after unload) in kg">
                <Input
                  type="number"
                  step="0.001"
                  value={weighingForm.second_weight}
                  onChange={(e) => setWeighingForm({ ...weighingForm, second_weight: e.target.value })}
                  placeholder="e.g. 10000"
                />
              </Field>
            </>
          )}

          {weighingForm.first_weight && weighingForm.second_weight && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-emerald-800 font-semibold">Scale 1 Common Net Weight:</span>
                <span className="font-bold text-emerald-900">
                  {formatWeight(Math.max(0, (parseFloat(weighingForm.first_weight) || 0) - (parseFloat(weighingForm.second_weight) || 0)))}
                </span>
              </div>
              {tx.vehicle_source === 'hired' && (
                <div className="pt-2 border-t border-emerald-200 text-xs flex justify-between">
                  <span className="text-emerald-800">Transport Hire Cost:</span>
                  <span className="font-bold text-emerald-900">{formatCurrency(liveWeighingHireCalc.hireCost)}</span>
                </div>
              )}
            </div>
          )}
          {stageError && <p className="text-sm text-red-600" role="alert">{stageError}</p>}
        </div>
      </Modal>

      {/* Scale 2 per-item weighing modal */}
      <Modal
        open={scale2Open}
        onClose={() => setScale2Open(false)}
        title="Scale 2: Separate Item Weights"
        subtitle="Record every separated item on the platform scale before entering Scale 3 final weights."
        size="xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setScale2Open(false)}>Cancel</Button>
            {canEdit && <Button onClick={handleSaveScale2} disabled={saving || scale2Rows.length === 0}>
              {saving ? <Spinner size={18} /> : 'Save Scale 2 & Continue'}
            </Button>}
          </>
        }
      >
        <div className="space-y-4">
          <div className="flex justify-between rounded-lg bg-blue-50 border border-blue-200 p-3 text-sm">
            <span className="text-blue-800">Scale 1 truck net</span>
            <strong className="text-blue-950">{formatWeight(Number(tx.common_weight))}</strong>
          </div>
          {scale2Rows.map((row, index) => (
            <div key={index} className="grid grid-cols-[minmax(0,1fr)_12rem_auto] items-end gap-2">
              <Field label={`Item ${index + 1}`}>
                <Select value={row.scrap_item_id} onChange={(e) => updateScale2Row(index, 'scrap_item_id', e.target.value)}>
                  <option value="">Select scrap item</option>
                  {scrapItems.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                </Select>
              </Field>
              <Field label="Scale 2 weight (kg)">
                <Input type="number" min="0" step="0.001" value={row.scale2_weight} onChange={(e) => updateScale2Row(index, 'scale2_weight', e.target.value)} placeholder="0.000" />
              </Field>
              <button type="button" onClick={() => removeScale2Row(index)} aria-label={`Remove item ${index + 1}`} className="mb-1 p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 rounded-md"><Trash2 size={16} /></button>
            </div>
          ))}
          <Button variant="outline" size="sm" onClick={addScale2Row}><Plus size={16} /> Add Item</Button>
          <div className="flex justify-between border-t border-slate-200 pt-3 text-sm">
            <span className="font-medium text-slate-600">Total Scale 2 item weight</span>
            <strong className="text-slate-900">{formatWeight(scale2Rows.reduce((total, row) => total + (Number(row.scale2_weight) || 0), 0))}</strong>
          </div>
          {stageError && <p className="text-sm text-red-600" role="alert">{stageError}</p>}
        </div>
      </Modal>

      {/* Scale 3 final weighing and costing modal */}
      <Modal
        open={itemsOpen}
        onClose={() => setItemsOpen(false)}
        title="Scale 3: Final Item Weights & Costing"
        subtitle="Finalize each Scale 2 item with individual parts, deductions, returns, dust, bags, and short calculations."
        size="xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setItemsOpen(false)}>Cancel</Button>
            {canEdit && <Button onClick={handleSaveItems} disabled={saving || itemRows.filter((r) => r.scrap_item_id).length === 0}>
              {saving ? <Spinner size={18} /> : 'Save & Finalize Costing'}
            </Button>}
          </>
        }
      >
        <div className="space-y-4">
          {tx.common_weight > 0 && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex justify-between items-center text-sm">
              <span className="text-blue-800 font-medium">Scale 1 Weighbridge Common Net Weight:</span>
              <span className="font-bold text-blue-900">{formatWeight(Number(tx.common_weight))}</span>
            </div>
          )}

          <div className="space-y-3">
            {itemRows.map((row, idx) => {
              const sw = parseFloat(row.scale2_weight) || parseFloat(row.supplier_weight) || 0;
              const isScale2Item = items.some((item) => item.scrap_item_id === row.scrap_item_id);
              const fw = parseFloat(row.final_weight) || 0;
              const dw = parseFloat(row.dust_weight) || 0;
              const bw = parseFloat(row.bag_weight) || 0;
              const rw = parseFloat(row.return_weight) || 0;
              const price = parseFloat(row.price_per_kg) || 0;
              const short = calculateRowShort(row);
              const payable = fw + (row.pay_dust ? dw : 0) + (row.pay_short ? short : 0);
              const amount = payable * price;

              return (
                <div key={idx} className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="flex-1 min-w-[150px]">
                      <label className="text-xs font-semibold text-slate-600">{isScale2Item ? 'Scale 2 Item' : 'Add Item'}</label>
                      {isScale2Item ? (
                        <p className="mt-2 text-sm font-bold text-slate-900">
                          {scrapItems.find((item) => item.id === row.scrap_item_id)?.name || 'Unknown item'}
                        </p>
                      ) : (
                        <Select value={row.scrap_item_id} onChange={(e) => updateRow(idx, 'scrap_item_id', e.target.value)} className="mt-1">
                          <option value="">Select item</option>
                          {scrapItems.filter((item) => !itemRows.some((other, otherIndex) => otherIndex !== idx && other.scrap_item_id === item.id)).map((item) => (
                            <option key={item.id} value={item.id}>{item.name}</option>
                          ))}
                        </Select>
                      )}
                    </div>

                    <div className="w-28">
                      <label className="text-xs font-semibold text-slate-600">{isScale2Item ? 'Scale 2 (kg)' : 'Item Weight (kg)'}</label>
                      {isScale2Item ? (
                        <p className="mt-2 text-sm font-bold text-slate-700">{formatWeight(sw)}</p>
                      ) : (
                        <Input type="number" min="0" step="0.001" value={row.scale2_weight} onChange={(e) => updateRow(idx, 'scale2_weight', e.target.value)} placeholder="0.000" className="mt-1" />
                      )}
                    </div>

                    <div className="w-36">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-600">Scale 3 Final (kg)</label>
                        <button
                          type="button"
                          onClick={() => openMultiPartModal(idx)}
                          className="text-[10px] text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-0.5"
                        >
                          <Calculator size={11} /> Multi-Part
                        </button>
                      </div>
                      <Input
                        type="number"
                        step="0.001"
                        value={row.final_weight}
                        onChange={(e) => updateRow(idx, 'final_weight', e.target.value)}
                        placeholder="0"
                        className="mt-1"
                      />
                    </div>

                    <div className="w-20">
                      <label className="text-xs font-semibold text-slate-600">Dust (kg)</label>
                      <Input
                        type="number"
                        step="0.001"
                        value={row.dust_weight}
                        onChange={(e) => updateRow(idx, 'dust_weight', e.target.value)}
                        placeholder="0"
                        className="mt-1"
                      />
                    </div>

                    <div className="w-20">
                      <label className="text-xs font-semibold text-slate-600">Bags (kg)</label>
                      <Input
                        type="number"
                        min="0"
                        step="0.001"
                        value={row.bag_weight}
                        onChange={(e) => updateRow(idx, 'bag_weight', e.target.value)}
                        placeholder="0"
                        className="mt-1"
                      />
                    </div>

                    <div className="w-24">
                      <label className="text-xs font-semibold text-amber-700">Short override</label>
                      <Input
                        type="number"
                        min="0"
                        step="0.001"
                        value={row.short_weight}
                        onChange={(e) => updateRow(idx, 'short_weight', e.target.value)}
                        placeholder={`Auto ${short.toFixed(2)}`}
                        className="mt-1"
                        title="Leave blank to calculate short automatically"
                      />
                      <span className="text-[10px] text-slate-500">Blank = auto</span>
                    </div>

                    <div className="w-20">
                      <label className="text-xs font-semibold text-red-600">Return (kg)</label>
                      <Input
                        type="number"
                        step="0.001"
                        value={row.return_weight}
                        onChange={(e) => updateRow(idx, 'return_weight', e.target.value)}
                        placeholder="0"
                        className="mt-1 border-red-200"
                      />
                    </div>

                    <div className="w-24">
                      <label className="text-xs font-semibold text-slate-600">Price (LKR/kg)</label>
                      <Input
                        type="number"
                        step="0.01"
                        value={row.price_per_kg}
                        onChange={(e) => updateRow(idx, 'price_per_kg', e.target.value)}
                        placeholder="0"
                        disabled={!!row.supplier_item_price_rate}
                        title={row.supplier_item_price_rate ? 'Price is set by the supplier/item date range.' : undefined}
                        className="mt-1"
                      />
                    </div>

                  </div>

                  {/* Options: Pay dust & short */}
                  <div className="pt-2 border-t border-slate-200 flex flex-wrap items-center justify-between text-xs gap-3">
                    <div className="flex items-center gap-4">
                      <label className="flex items-center gap-1.5 cursor-pointer text-slate-700">
                        <input
                          type="checkbox"
                          checked={row.pay_dust}
                          onChange={(e) => updateRow(idx, 'pay_dust', e.target.checked)}
                          className="rounded text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                        />
                        <span>Pay Dust (+{dw.toFixed(2)} kg)</span>
                      </label>

                      <label className="flex items-center gap-1.5 cursor-pointer text-slate-700">
                        <input
                          type="checkbox"
                          checked={row.pay_short}
                          onChange={(e) => updateRow(idx, 'pay_short', e.target.checked)}
                          className="rounded text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                        />
                        <span>Pay Short (+{short.toFixed(2)} kg)</span>
                      </label>
                    </div>

                    <div className="text-right">
                      <span className="text-slate-500 mr-2">Payable: <strong>{payable.toFixed(2)} kg</strong></span>
                      <span className="font-bold text-emerald-700 text-sm">{formatCurrency(amount)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          <Button variant="outline" size="sm" onClick={addRow}><Plus size={16} /> Add Item</Button>

          <Field label="Transport / Freight Cost (LKR)" hint="Enter the final transport cost here. Leave blank to use the automatic hire calculation.">
            <Input
              type="number"
              min="0"
              step="0.01"
              value={transportCostOverride}
              onChange={(e) => setTransportCostOverride(e.target.value)}
              placeholder={`Automatic: ${formatCurrency(calculatedTotals.hireCost)}`}
            />
          </Field>

          {/* Totals Preview */}
          {itemRows.filter((r) => r.scrap_item_id).length > 0 && (
            <div className="bg-slate-900 rounded-xl p-4 text-white space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <p className="text-slate-400">Scale 2 Item Total</p>
                  <p className="text-sm font-bold text-white">{calculatedTotals.totalSupplier.toFixed(2)} kg</p>
                </div>
                <div>
                  <p className="text-slate-400">Scale 3 Final Total</p>
                  <p className="text-sm font-bold text-white">{calculatedTotals.totalFinal.toFixed(2)} kg</p>
                </div>
                <div>
                  <p className="text-slate-400">Total Short</p>
                  <p className="text-sm font-bold text-amber-400">{calculatedTotals.totalShort.toFixed(2)} kg</p>
                </div>
                <div>
                  <p className="text-slate-400">Returns / Dust / Bags</p>
                  <p className="text-sm font-bold text-slate-300">{calculatedTotals.totalReturn.toFixed(2)} / {calculatedTotals.totalDust.toFixed(2)} / {calculatedTotals.totalBag.toFixed(2)} kg</p>
                </div>
                <div>
                  <p className="text-slate-400">Transport Freight</p>
                  <p className="text-sm font-bold text-amber-400">{formatCurrency(calculatedTotals.hireCost)}</p>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-700 flex justify-between items-center">
                <span className="text-xs text-slate-300">Grand Total Payable:</span>
                <span className="text-lg font-black text-emerald-400">{formatCurrency(calculatedTotals.grandTotal)}</span>
              </div>
            </div>
          )}
          {stageError && <p className="text-sm text-red-600" role="alert">{stageError}</p>}
        </div>
      </Modal>

      {/* Multi-part scale modal */}
      {activeMultiPartIndex !== null && (
        <MultiPartWeighingModal
          open={multiPartModalOpen}
          onClose={() => setMultiPartModalOpen(false)}
          itemName={scrapItems.find((s) => s.id === itemRows[activeMultiPartIndex]?.scrap_item_id)?.name || 'Scrap Material'}
          initialParts={itemRows[activeMultiPartIndex]?.parts_data || null}
          initialDeduction={itemRows[activeMultiPartIndex]?.overall_deduction || 0}
          onApply={handleApplyMultiPart}
        />
      )}

      {/* Cancel Confirmation */}
      <ConfirmDialog
        open={canEdit && cancelConfirm}
        title="Cancel Load Transaction"
        message="Are you sure you want to cancel this load? Only Scrap Controllers can perform this action."
        onConfirm={handleCancel}
        onCancel={() => setCancelConfirm(false)}
        confirmLabel="Cancel Load"
      />
      <ConfirmDialog
        open={canDeleteTemplates && !!deleteTemplateId}
        title="Delete Print Template"
        message={`Delete "${printTemplates.find((template) => template.id === deleteTemplateId)?.name || 'this template'}"? This cannot be undone.`}
        onConfirm={handleDeletePrintTemplate}
        onCancel={() => setDeleteTemplateId(null)}
        confirmLabel="Delete Template"
      />
    </div>
  );
}
