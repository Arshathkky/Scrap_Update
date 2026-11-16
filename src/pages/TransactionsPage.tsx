import { useEffect, useState, useMemo } from 'react';
import { supabase } from '@/lib/supabase';
import {
  Transaction, Supplier, Vehicle, ScrapItem,
  TransactionStatus, VehicleSource, TransactionItemWithItem, PartWeightItem,
} from '@/lib/types';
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
  Plus, ClipboardList, ArrowLeft, Truck, Scale, Package, DollarSign,
  CheckCircle2, ChevronRight, Trash2, AlertCircle, Calculator, Sparkles,
  Pencil, Check, X, ShieldAlert, Boxes, Target, Factory, ExternalLink,
} from 'lucide-react';

type View = 'list' | 'detail';

interface TransactionRow extends Transaction {
  suppliers?: Supplier;
  vehicles?: Vehicle | null;
}

export function TransactionsPage() {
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
      const res = await fetch(`${import.meta.env.VITE_API_URL || 'http://localhost:5000/api'}/query/transactions`, {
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
        onBack={() => { setView('list'); loadList(); }}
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
  return_weight: string;
  price_per_kg: string;
  pay_dust: boolean;
  pay_short: boolean;
  parts_data?: PartWeightItem[] | null;
  overall_deduction?: number;
}

function TransactionDetail({ transactionId, onBack }: { transactionId: string; onBack: () => void }) {
  const { user, profile } = useAuth();
  const [tx, setTx] = useState<TransactionRow | null>(null);
  const [items, setItems] = useState<TransactionItemWithItem[]>([]);
  const [scrapItems, setScrapItems] = useState<ScrapItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  // Role Restriction Check: Only scrap controller can advance/edit stages
  const canEdit = hasPermission(profile, 'transactions', 'edit');

  // Editable Load Name State
  const [isEditingName, setIsEditingName] = useState(false);
  const [editedName, setEditedName] = useState('');

  // Modals & Forms
  const [weighingOpen, setWeighingOpen] = useState(false);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [itemRows, setItemRows] = useState<ItemEditorRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [cancelConfirm, setCancelConfirm] = useState(false);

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
    const [txRes, itemsRes, siRes] = await Promise.all([
      supabase.from('transactions').select('*, suppliers(*), vehicles(*)').eq('id', transactionId).maybeSingle(),
      supabase.from('transaction_items').select('*, scrap_items(*)').eq('transaction_id', transactionId).order('created_at'),
      supabase.from('scrap_items').select('*').eq('is_active', true).order('name'),
    ]);
    const data = (txRes.data ?? null) as TransactionRow | null;
    setLoadError(txRes.error?.message ?? null);
    setTx(data);
    if (data) setEditedName(data.transaction_number);
    setItems((itemsRes.data ?? []) as TransactionItemWithItem[]);
    setScrapItems((siRes.data ?? []) as ScrapItem[]);
    setLoading(false);
  }

  useEffect(() => { load(); }, [transactionId]);

  const status = tx?.status;
  const currentStepIndex = status ? STATUS_FLOW.indexOf(status) : -1;

  async function handleSaveLoadName() {
    if (!canEdit || !editedName.trim() || !tx) return;
    setSaving(true);
    await supabase.from('transactions').update({ transaction_number: editedName.trim() }).eq('id', transactionId);
    setSaving(false);
    setIsEditingName(false);
    load();
  }

  function advanceStatus(newStatus: TransactionStatus) {
    return supabase.from('transactions').update({ status: newStatus }).eq('id', transactionId);
  }

  function openWeighing() {
    if (!canEdit) return;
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

  const liveWeighingHireCalc = useMemo(() => {
    const fw = parseFloat(weighingForm.first_weight) || 0;
    const sw = parseFloat(weighingForm.second_weight) || 0;
    const common = Math.max(0, fw - sw);
    return calculateHireCost(common, tx?.vehicle_source || 'none', tx?.vehicles?.hire_cost);
  }, [weighingForm.first_weight, weighingForm.second_weight, tx?.vehicle_source, tx?.vehicles?.hire_cost]);

  async function handleSaveWeighing() {
    if (!tx || !canEdit) return;
    setSaving(true);
    const fw = parseFloat(weighingForm.first_weight) || 0;
    const sw = parseFloat(weighingForm.second_weight) || 0;
    const common = Math.max(0, fw - sw);

    let finalHireCost = 0;
    if (tx.vehicle_source === 'hired') {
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

    await supabase.from('transactions').update({
      first_weight: fw,
      second_weight: sw,
      common_weight: common,
      hire_cost: finalHireCost,
      status: nextStatus,
    }).eq('id', transactionId);

    setSaving(false);
    setWeighingOpen(false);
    load();
  }

  function openItemsEditor() {
    if (!canEdit) return;
    if (items.length > 0) {
      setItemRows(items.map((i) => ({
        id: i.id,
        scrap_item_id: i.scrap_item_id,
        scale2_weight: String(i.final_weight),
        supplier_weight: String(i.supplier_weight),
        final_weight: String(i.final_weight),
        dust_weight: String(i.dust_weight),
        return_weight: String(i.return_weight),
        price_per_kg: String(i.price_per_kg),
        pay_dust: i.pay_dust !== false,
        pay_short: i.pay_short !== false,
        parts_data: i.parts_data || null,
      })));
    } else {
      setItemRows([{
        scrap_item_id: '',
        scale2_weight: '',
        supplier_weight: '',
        final_weight: '',
        dust_weight: '',
        return_weight: '',
        price_per_kg: '',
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
      return_weight: '',
      price_per_kg: '',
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
      const item = scrapItems.find((si) => si.id === value);
      if (item) updated[idx].price_per_kg = String(item.price_per_kg);
    }
    // Auto sync scale2_weight to final_weight if final_weight not set
    if (field === 'scale2_weight' && !updated[idx].final_weight) {
      updated[idx].final_weight = String(value);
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
      scale2_weight: String(finalWeight),
      final_weight: String(finalWeight),
      parts_data: parts,
      overall_deduction: deduction,
    };
    setItemRows(updated);
  }

  // Calculated totals including Transport Freight apportionment
  const calculatedTotals = useMemo(() => {
    let totalSupplier = 0, totalShort = 0, totalReturn = 0, totalDust = 0, totalFinal = 0, totalScrapAmount = 0;

    const rowDetails = itemRows.map((row) => {
      const sw = parseFloat(row.supplier_weight) || 0;
      const fw = parseFloat(row.final_weight) || parseFloat(row.scale2_weight) || 0;
      const dw = parseFloat(row.dust_weight) || 0;
      const rw = parseFloat(row.return_weight) || 0;
      const price = parseFloat(row.price_per_kg) || 0;

      // Short = Supplier Claimed - (Final + Dust + Return)
      const short = Math.max(0, sw - (fw + dw + rw));
      const payable = fw + (row.pay_dust ? dw : 0) + (row.pay_short ? short : 0);
      const amount = payable * price;

      totalSupplier += sw;
      totalShort += short;
      totalReturn += rw;
      totalDust += dw;
      totalFinal += fw;
      totalScrapAmount += amount;

      return {
        ...row,
        sw, fw, dw, rw, price,
        computedShort: short,
        computedPayable: payable,
        computedAmount: amount,
      };
    });

    const netScale1Weight = tx?.common_weight && Number(tx.common_weight) > 0 ? Number(tx.common_weight) : totalFinal;
    const hireCalc = calculateHireCost(netScale1Weight, tx?.vehicle_source || 'none', tx?.vehicles?.hire_cost);
    const hireCost = tx?.vehicle_source === 'hired'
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
      totalFinal,
      totalScrapAmount,
      hireCost,
      hireCalc,
      grandTotal,
      rowsWithHire,
    };
  }, [itemRows, tx]);

  async function handleSaveItems() {
    if (!tx || !canEdit) return;
    setSaving(true);
    const validRows = itemRows.filter((r) => r.scrap_item_id);
    if (validRows.length === 0) {
      setSaving(false);
      return;
    }

    const totalFinal = calculatedTotals.totalFinal;
    const totalHire = calculatedTotals.hireCost;

    const itemPayloads = validRows.map((row) => {
      const sw = parseFloat(row.supplier_weight) || 0;
      const fw = parseFloat(row.final_weight) || parseFloat(row.scale2_weight) || 0;
      const dw = parseFloat(row.dust_weight) || 0;
      const rw = parseFloat(row.return_weight) || 0;
      const price = parseFloat(row.price_per_kg) || 0;

      const short = Math.max(0, sw - (fw + dw + rw));
      const payable = fw + (row.pay_dust ? dw : 0) + (row.pay_short ? short : 0);
      const amount = payable * price;
      const hireShare = totalFinal > 0 && totalHire > 0 ? (fw / totalFinal) * totalHire : 0;

      return {
        transaction_id: transactionId,
        scrap_item_id: row.scrap_item_id,
        supplier_weight: sw,
        final_weight: fw,
        short_weight: short,
        return_weight: rw,
        dust_weight: dw,
        payable_weight: payable,
        price_per_kg: price,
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
      hire_cost: totalHire,
      total_amount: calculatedTotals.grandTotal,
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
    if (!tx || !canEdit) return;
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
      if (!movement.reference?.startsWith('Buffer Stock:')) continue;
      const movementItemId = typeof movement.scrap_item_id === 'string'
        ? movement.scrap_item_id
        : movement.scrap_item_id?.id;
      if (movementItemId && activeItemIds.has(movementItemId)) continue;
      const { error: stockError } = await supabase.from('stock_movements')
        .update({
          quantity: 0,
          reference: `Load #${tx.transaction_number} completed; removed buffer (${Number(movement.quantity) || 0} kg)`,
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
  const totalItemSupplierWeight = items.reduce((s, i) => s + Number(i.supplier_weight || 0), 0);
  const scale1NetWeight = Number(tx.common_weight || 0);
  const scale1Variance = totalItemSupplierWeight > 0 && scale1NetWeight > 0 ? scale1NetWeight - totalItemSupplierWeight : 0;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-5 rounded-2xl border border-slate-200">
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
              Sent by <strong className="text-slate-800">{tx.suppliers?.name}</strong> • Received on {formatDate(tx.request_date)}
            </p>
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
        <Card>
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
      <Card title="Stage Actions (Scrap Controller)">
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
            {tx.status === 'second_weighing' && (
              <Button onClick={openItemsEditor} disabled={saving}>
                <Calculator size={18} /> Finalize Scale 2 Separate Items & Costs
              </Button>
            )}
            {tx.status === 'finalizing' && (
              <>
                <Button variant="secondary" onClick={openItemsEditor} disabled={saving}>
                  <Calculator size={18} /> Edit Scale 2 Items
                </Button>
                <Button onClick={handleComplete} disabled={saving || items.length === 0} className="bg-emerald-600 text-white">
                  <CheckCircle2 size={18} /> Complete Load
                </Button>
              </>
            )}
            {tx.status !== 'completed' && tx.status !== 'cancelled' && (
              <Button variant="danger" onClick={() => setCancelConfirm(true)} disabled={saving}>
                Cancel Load
              </Button>
            )}
          </div>
        )}
      </Card>

      {/* Two Scales & Weighbridge Comparison Cards */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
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

            {totalItemSupplierWeight > 0 && scale1NetWeight > 0 && (
              <div className="p-2.5 rounded-lg bg-blue-50/70 border border-blue-200 text-xs flex justify-between items-center text-blue-900">
                <span>Supplier Stated ({formatWeight(totalItemSupplierWeight)}) vs Scale 1:</span>
                <span className="font-bold">
                  {scale1Variance >= 0 ? `+${formatWeight(scale1Variance)}` : formatWeight(scale1Variance)}
                </span>
              </div>
            )}
          </div>
        </Card>

        {/* Scale 2: Separated Items Overview */}
        <Card title="Scale 2: Separated Platform Weighing">
          <div className="space-y-3">
            <div className="flex justify-between text-sm">
              <span className="text-slate-500">Separated Items Count:</span>
              <span className="font-bold text-slate-900">{items.length} Materials</span>
            </div>
            <div className="flex justify-between text-sm">
              <span className="text-slate-500">Total Scale 2 Weighed Weight:</span>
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
          </div>
        </Card>
      </div>

      {/* Scrap Items Cost Breakdown (Formula: Final + Dust + Short + Item Transport Cost) */}
      <Card
        title="Scale 2 Separated Scrap Items Cost Breakdown"
        subtitle="Item Cost = Final Weight Cost + Dust (if paid) + Short (if paid) + Item Transport Freight Share"
      >
        {items.length === 0 ? (
          <div className="py-8 text-center text-slate-400 text-sm">
            No items finalized yet on Scale 2.
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left bg-slate-50 text-slate-600 text-xs font-semibold">
                  <th className="px-3 py-2.5">Scrap Item</th>
                  <th className="px-3 py-2.5 text-right">Supplier Wt</th>
                  <th className="px-3 py-2.5 text-right font-bold text-slate-800">Final Wt</th>
                  <th className="px-3 py-2.5 text-right">Dust Wt</th>
                  <th className="px-3 py-2.5 text-right text-red-600">Return Wt</th>
                  <th className="px-3 py-2.5 text-right text-amber-600">Short Wt</th>
                  <th className="px-3 py-2.5 text-right font-bold">Payable Wt</th>
                  <th className="px-3 py-2.5 text-right">Price/kg</th>
                  <th className="px-3 py-2.5 text-right text-amber-800">Item Transport Cost</th>
                  <th className="px-3 py-2.5 text-right font-bold text-slate-900">Total Item Cost</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map((i) => {
                  const fw = Number(i.final_weight) || 0;
                  const itemTransportShare = totalItemFinalWeight > 0 && Number(tx.hire_cost || 0) > 0
                    ? (fw / totalItemFinalWeight) * Number(tx.hire_cost)
                    : 0;
                  const unitFreight = fw > 0 ? itemTransportShare / fw : 0;
                  const totalItemCost = Number(i.amount) + itemTransportShare;

                  return (
                    <tr key={i.id} className="hover:bg-slate-50/50">
                      <td className="px-3 py-2.5 font-bold text-slate-900">{i.scrap_items?.name ?? '-'}</td>
                      <td className="px-3 py-2.5 text-right text-slate-600">{Number(i.supplier_weight).toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right font-black text-slate-900">{Number(i.final_weight).toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right text-slate-600">{Number(i.dust_weight).toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right text-red-500">{Number(i.return_weight).toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right text-amber-600 font-semibold">{Number(i.short_weight).toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-slate-900 bg-slate-50/50">{Number(i.payable_weight).toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right text-slate-600">{formatCurrency(Number(i.price_per_kg))}</td>
                      <td className="px-3 py-2.5 text-right text-amber-700 font-semibold">
                        {formatCurrency(itemTransportShare)}
                        <span className="block text-[10px] text-slate-400">({formatCurrency(unitFreight)}/kg)</span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-black text-slate-900">{formatCurrency(totalItemCost)}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold text-xs">
                  <td className="px-3 py-3 text-slate-900">Total</td>
                  <td className="px-3 py-3 text-right">{totalItemSupplierWeight.toFixed(2)} kg</td>
                  <td className="px-3 py-3 text-right text-slate-900">{totalItemFinalWeight.toFixed(2)} kg</td>
                  <td className="px-3 py-3 text-right text-slate-600">{Number(tx.total_dust || 0).toFixed(2)} kg</td>
                  <td className="px-3 py-3 text-right text-red-500">{Number(tx.total_return || 0).toFixed(2)} kg</td>
                  <td className="px-3 py-3 text-right text-amber-600">{Number(tx.total_short || 0).toFixed(2)} kg</td>
                  <td className="px-3 py-3"></td>
                  <td className="px-3 py-3"></td>
                  <td className="px-3 py-3 text-right text-amber-700">{formatCurrency(Number(tx.hire_cost || 0))}</td>
                  <td className="px-3 py-3 text-right text-emerald-800 text-sm font-black">{formatCurrency(Number(tx.total_amount))}</td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>

      {/* COMPLETE LOAD TRACEABILITY IN OTHER SECTIONS */}
      <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4">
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
        </div>
      </Modal>

      {/* Scale 2 Items Editor Modal */}
      <Modal
        open={itemsOpen}
        onClose={() => setItemsOpen(false)}
        title="Scale 2: Separated Items & Cost Finalization"
        subtitle="Break down the unloaded load into separate scrap items (e.g. Bus Plate & Cable), enter final weights, dust, return and short items."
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
              const sw = parseFloat(row.supplier_weight) || 0;
              const fw = parseFloat(row.final_weight) || parseFloat(row.scale2_weight) || 0;
              const dw = parseFloat(row.dust_weight) || 0;
              const rw = parseFloat(row.return_weight) || 0;
              const price = parseFloat(row.price_per_kg) || 0;
              const short = Math.max(0, sw - (fw + dw + rw));
              const payable = fw + (row.pay_dust ? dw : 0) + (row.pay_short ? short : 0);
              const amount = payable * price;

              return (
                <div key={idx} className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="flex-1 min-w-[150px]">
                      <label className="text-xs font-semibold text-slate-600">Scrap Material</label>
                      <Select
                        value={row.scrap_item_id}
                        onChange={(e) => updateRow(idx, 'scrap_item_id', e.target.value)}
                        className="mt-1"
                      >
                        <option value="">Select item</option>
                        {scrapItems.map((si) => <option key={si.id} value={si.id}>{si.name}</option>)}
                      </Select>
                    </div>

                    <div className="w-24">
                      <label className="text-xs font-semibold text-slate-600">Supplier Wt</label>
                      <Input
                        type="number"
                        step="0.001"
                        value={row.supplier_weight}
                        onChange={(e) => updateRow(idx, 'supplier_weight', e.target.value)}
                        placeholder="0"
                        className="mt-1"
                      />
                    </div>

                    <div className="w-32">
                      <div className="flex items-center justify-between">
                        <label className="text-xs font-semibold text-slate-600">Scale 2 Final</label>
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
                        className="mt-1"
                      />
                    </div>

                    <button
                      type="button"
                      onClick={() => removeRow(idx)}
                      className="p-2 mb-0.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors"
                    >
                      <Trash2 size={16} />
                    </button>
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

          <Button variant="outline" size="sm" onClick={addRow}><Plus size={16} /> Add Separated Item</Button>

          {/* Totals Preview */}
          {itemRows.filter((r) => r.scrap_item_id).length > 0 && (
            <div className="bg-slate-900 rounded-xl p-4 text-white space-y-3">
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs">
                <div>
                  <p className="text-slate-400">Total Scale 2 Final</p>
                  <p className="text-sm font-bold text-white">{calculatedTotals.totalFinal.toFixed(2)} kg</p>
                </div>
                <div>
                  <p className="text-slate-400">Total Short (Paid)</p>
                  <p className="text-sm font-bold text-amber-400">{calculatedTotals.totalShort.toFixed(2)} kg</p>
                </div>
                <div>
                  <p className="text-slate-400">Total Dust (Paid)</p>
                  <p className="text-sm font-bold text-slate-300">{calculatedTotals.totalDust.toFixed(2)} kg</p>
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
    </div>
  );
}
