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
import {
  Plus, ClipboardList, ArrowLeft, Truck, Scale, Package, DollarSign,
  CheckCircle2, ChevronRight, Trash2, AlertCircle, Calculator, Sparkles, Check, CheckSquare, Square,
} from 'lucide-react';

type View = 'list' | 'detail';

interface TransactionRow extends Transaction {
  suppliers?: Supplier;
  vehicles?: Vehicle | null;
}

export function TransactionsPage() {
  const { user } = useAuth();
  const [view, setView] = useState<View>('list');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<TransactionRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [statusFilter, setStatusFilter] = useState<string>('all');
  const [createOpen, setCreateOpen] = useState(false);
  const [createForm, setCreateForm] = useState({ supplier_id: '', vehicle_source: 'none' as VehicleSource, vehicle_id: '', notes: '' });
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
      .select('*, suppliers(name), vehicles(vehicle_number, type, driver_name, hire_cost)')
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
    setSaving(true);
    const payload: Record<string, unknown> = {
      supplier_id: createForm.supplier_id,
      vehicle_source: createForm.vehicle_source,
      notes: createForm.notes || null,
      created_by: user?.id,
      status: 'request_received' as TransactionStatus,
    };
    if (createForm.vehicle_id) payload.vehicle_id = createForm.vehicle_id;

    const { data, error } = await supabase.from('transactions').insert(payload).select('id').single();
    if (error || !data) {
      setSaving(false);
      setCreateError('Could not create the load. Please try again.');
      return;
    }
    if (createForm.vehicle_id || createForm.vehicle_source !== 'none') {
      await supabase.from('transactions').update({ status: 'vehicle_arranged' }).eq('id', data.id);
    }
    const validItems = createItems.filter((r) => r.scrap_item_id && parseFloat(r.supplier_weight) > 0);
    if (validItems.length > 0) {
      const itemPayloads = validItems.map((r) => ({
        transaction_id: data.id,
        scrap_item_id: r.scrap_item_id,
        supplier_weight: parseFloat(r.supplier_weight),
        price_per_kg: Number(scrapItems.find((si) => si.id === r.scrap_item_id)?.price_per_kg ?? 0),
      }));
      const { error: itemsError } = await supabase.from('transaction_items').insert(itemPayloads);
      if (itemsError) {
        setSaving(false);
        setCreateError('The load was created but its scrap items could not be saved. Open it to add them.');
        loadList();
        return;
      }
    }
    setSaving(false);
    setCreateOpen(false);
    setCreateError(null);
    setCreateItems([]);
    setCreateForm({ supplier_id: '', vehicle_source: 'none', vehicle_id: '', notes: '' });
    loadList();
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
    return <TransactionDetail transactionId={selectedId} onBack={() => { setView('list'); loadList(); }} />;
  }

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="w-48">
            <option value="all">All Statuses</option>
            {(Object.keys(STATUS_LABELS) as TransactionStatus[]).map((s) => (
              <option key={s} value={s}>{STATUS_LABELS[s]}</option>
            ))}
          </Select>
          <span className="text-sm text-slate-500">{filtered.length} Loads</span>
        </div>
        <Button onClick={() => { loadOptions(); setCreateOpen(true); }}>
          <Plus size={18} /> New Load Request
        </Button>
      </div>

      {filtered.length === 0 ? (
        <Card>
          <EmptyState
            icon={<ClipboardList size={40} />}
            title="No loads recorded yet"
            description="Create a collection load when a supplier requests scrap collection"
            action={<Button onClick={() => { loadOptions(); setCreateOpen(true); }}><Plus size={18} /> New Load Request</Button>}
          />
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left">
                  <th className="px-4 py-3 font-medium text-slate-500">Load Number</th>
                  <th className="px-4 py-3 font-medium text-slate-500">Supplier</th>
                  <th className="px-4 py-3 font-medium text-slate-500">Date</th>
                  <th className="px-4 py-3 font-medium text-slate-500">Vehicle</th>
                  <th className="px-4 py-3 font-medium text-slate-500 text-right">Net Weight</th>
                  <th className="px-4 py-3 font-medium text-slate-500 text-right">Hire Cost</th>
                  <th className="px-4 py-3 font-medium text-slate-500 text-right">Total Amount</th>
                  <th className="px-4 py-3 font-medium text-slate-500">Status</th>
                  <th className="px-4 py-3"></th>
                </tr>
              </thead>
              <tbody>
                {filtered.map((tx) => (
                  <tr
                    key={tx.id}
                    className="border-b border-slate-50 hover:bg-slate-50/50 transition-colors cursor-pointer"
                    onClick={() => { setSelectedId(tx.id); setView('detail'); }}
                  >
                    <td className="px-4 py-3 font-bold text-slate-900 flex items-center gap-1.5">
                      <Truck size={14} className="text-slate-400" />
                      <span>{tx.transaction_number}</span>
                    </td>
                    <td className="px-4 py-3 text-slate-700 font-medium">{tx.suppliers?.name ?? '-'}</td>
                    <td className="px-4 py-3 text-slate-600">{formatDate(tx.request_date)}</td>
                    <td className="px-4 py-3 text-slate-600">
                      {tx.vehicles?.vehicle_number ?? VEHICLE_SOURCE_LABELS[tx.vehicle_source]}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-700 font-medium">
                      {tx.final_weight ? formatWeight(Number(tx.final_weight)) : (tx.common_weight ? formatWeight(Number(tx.common_weight)) : '-')}
                    </td>
                    <td className="px-4 py-3 text-right text-amber-700 font-medium">
                      {tx.hire_cost ? formatCurrency(Number(tx.hire_cost)) : '-'}
                    </td>
                    <td className="px-4 py-3 text-right text-slate-900 font-bold">
                      {tx.status === 'completed' || Number(tx.total_amount) > 0 ? formatCurrency(Number(tx.total_amount)) : '-'}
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
        subtitle="Record the vehicle, supplier and scrap items for this load"
        footer={
          <>
            <Button variant="outline" onClick={() => setCreateOpen(false)}>Cancel</Button>
            <Button onClick={handleCreate} disabled={saving || !createForm.supplier_id}>
              {saving ? <Spinner size={18} /> : 'Create Load'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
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
                      {v.vehicle_number} - {v.driver_name ?? 'No driver'} {v.type === 'hired' && v.hire_cost ? `(Unique Rate: ${formatCurrency(Number(v.hire_cost))})` : ''}
                    </option>
                  ))}
              </Select>
            </Field>
          )}
          <Field label="Supplier">
            <Select value={createForm.supplier_id} onChange={(e) => setCreateForm({ ...createForm, supplier_id: e.target.value })}>
              <option value="">Select supplier</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>
          <div className="space-y-2">
            <p className="text-sm font-medium text-slate-700">Initial Scrap Items (Supplier Claimed)</p>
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
            <Button variant="outline" onClick={addCreateItem}><Plus size={18} /> Add Item</Button>
          </div>
          {createError && <p className="text-sm text-red-600">{createError}</p>}
          <Field label="Notes (optional)">
            <Textarea value={createForm.notes} onChange={(e) => setCreateForm({ ...createForm, notes: e.target.value })} placeholder="Any notes about this request" rows={2} />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

// ============================================================================
// TRANSACTION / LOAD DETAIL
// ============================================================================

interface ItemEditorRow {
  id?: string;
  scrap_item_id: string;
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
  const { user } = useAuth();
  const [tx, setTx] = useState<TransactionRow | null>(null);
  const [items, setItems] = useState<TransactionItemWithItem[]>([]);
  const [scrapItems, setScrapItems] = useState<ScrapItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [weighingOpen, setWeighingOpen] = useState(false);
  const [itemsOpen, setItemsOpen] = useState(false);
  const [itemRows, setItemRows] = useState<ItemEditorRow[]>([]);
  const [saving, setSaving] = useState(false);
  const [cancelConfirm, setCancelConfirm] = useState(false);

  // Multi-part scale modal state
  const [multiPartModalOpen, setMultiPartModalOpen] = useState(false);
  const [activeMultiPartIndex, setActiveMultiPartIndex] = useState<number | null>(null);

  // Weighing form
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
    setTx((txRes.data ?? null) as TransactionRow | null);
    setItems((itemsRes.data ?? []) as TransactionItemWithItem[]);
    setScrapItems((siRes.data ?? []) as ScrapItem[]);
    setLoading(false);
  }

  useEffect(() => { load(); }, [transactionId]);

  const status = tx?.status;
  const currentStepIndex = status ? STATUS_FLOW.indexOf(status) : -1;

  function advanceStatus(newStatus: TransactionStatus) {
    return supabase.from('transactions').update({ status: newStatus }).eq('id', transactionId);
  }

  async function handleAdvance(target: TransactionStatus) {
    setSaving(true);
    await advanceStatus(target);
    setSaving(false);
    load();
  }

  function openWeighing() {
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

  // Live calculation of hire cost in weighing modal
  const liveWeighingHireCalc = useMemo(() => {
    const fw = parseFloat(weighingForm.first_weight) || 0;
    const sw = parseFloat(weighingForm.second_weight) || 0;
    const common = Math.max(0, fw - sw);
    return calculateHireCost(common, tx?.vehicle_source || 'none', tx?.vehicles?.hire_cost);
  }, [weighingForm.first_weight, weighingForm.second_weight, tx?.vehicle_source, tx?.vehicles?.hire_cost]);

  async function handleSaveWeighing() {
    if (!tx) return;
    setSaving(true);
    const fw = parseFloat(weighingForm.first_weight) || 0;
    const sw = parseFloat(weighingForm.second_weight) || 0;
    const common = Math.max(0, fw - sw);

    // Auto compute hire cost if vehicle is hired and not overridden
    let finalHireCost = 0;
    if (tx.vehicle_source === 'hired') {
      if (weighingForm.is_custom_hire_cost && weighingForm.hire_cost) {
        finalHireCost = parseFloat(weighingForm.hire_cost) || 0;
      } else {
        finalHireCost = liveWeighingHireCalc.hireCost;
      }
    }

    const nextStatus = tx.status === 'collected'
      ? 'first_weighing'
      : tx.status === 'first_weighing'
      ? 'second_weighing'
      : tx.status;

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
    if (items.length > 0) {
      setItemRows(items.map((i) => ({
        id: i.id,
        scrap_item_id: i.scrap_item_id,
        supplier_weight: String(i.supplier_weight),
        final_weight: String(i.final_weight),
        dust_weight: String(i.dust_weight),
        return_weight: String(i.return_weight),
        price_per_kg: String(i.price_per_kg),
        pay_dust: i.pay_dust !== false, // default true
        pay_short: i.pay_short !== false, // default true
        parts_data: i.parts_data || null,
      })));
    } else {
      setItemRows([{
        scrap_item_id: '',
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

  // Calculate totals and item breakdowns from item rows
  const calculatedTotals = useMemo(() => {
    let totalSupplier = 0, totalShort = 0, totalReturn = 0, totalDust = 0, totalFinal = 0, totalScrapAmount = 0;

    const rowDetails = itemRows.map((row) => {
      const sw = parseFloat(row.supplier_weight) || 0;
      const fw = parseFloat(row.final_weight) || 0;
      const dw = parseFloat(row.dust_weight) || 0;
      const rw = parseFloat(row.return_weight) || 0;
      const price = parseFloat(row.price_per_kg) || 0;

      // User's formula:
      // Short = supplier_weight - (final_weight + dust_weight + return_weight)
      const short = Math.max(0, sw - (fw + dw + rw));

      // Payable weight = final_weight + dust (if paid) + short (if paid). Return is NOT paid.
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

    // Hire Cost calculation
    // Net weight is common_weight from weighing (or total final weight if common_weight not yet recorded)
    const netWeight = tx?.common_weight && Number(tx.common_weight) > 0 ? Number(tx.common_weight) : totalFinal;
    const hireCalc = calculateHireCost(netWeight, tx?.vehicle_source || 'none', tx?.vehicles?.hire_cost);
    const hireCost = tx?.vehicle_source === 'hired'
      ? (tx.hire_cost && Number(tx.hire_cost) > 0 ? Number(tx.hire_cost) : hireCalc.hireCost)
      : 0;

    // Divide hire cost into each final weight strictly for each item
    const rowsWithHire = rowDetails.map((r) => {
      const hireShare = totalFinal > 0 && hireCost > 0 ? (r.fw / totalFinal) * hireCost : 0;
      return {
        ...r,
        hireShare,
        netTotalItem: r.computedAmount + hireShare,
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
    if (!tx) return;
    setSaving(true);
    const validRows = itemRows.filter((r) => r.scrap_item_id);
    if (validRows.length === 0) {
      setSaving(false);
      return;
    }

    // Delete existing items
    await supabase.from('transaction_items').delete().eq('transaction_id', transactionId);

    // Insert new items
    const totalFinal = calculatedTotals.totalFinal;
    const totalHire = calculatedTotals.hireCost;

    const itemPayloads = validRows.map((row) => {
      const sw = parseFloat(row.supplier_weight) || 0;
      const fw = parseFloat(row.final_weight) || 0;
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

    // Defensive insert: if new columns don't exist yet, strip them
    let { error: insertErr } = await supabase.from('transaction_items').insert(itemPayloads);
    if (insertErr && insertErr.message && insertErr.message.includes('column')) {
      const safePayloads = itemPayloads.map(({ pay_dust, pay_short, parts_data, hire_cost_share, ...rest }) => rest);
      await supabase.from('transaction_items').insert(safePayloads);
    }

    // Update transaction totals
    await supabase.from('transactions').update({
      final_weight: calculatedTotals.totalFinal,
      total_short: calculatedTotals.totalShort,
      total_return: calculatedTotals.totalReturn,
      total_dust: calculatedTotals.totalDust,
      hire_cost: totalHire,
      total_amount: calculatedTotals.grandTotal,
      status: 'finalizing' as TransactionStatus,
    }).eq('id', transactionId);

    setSaving(false);
    setItemsOpen(false);
    load();
  }

  async function handleComplete() {
    if (!tx) return;
    setSaving(true);

    // Update status
    await supabase.from('transactions').update({ status: 'completed' as TransactionStatus }).eq('id', transactionId);

    // Create stock movements for each item based on payable weight
    const stockPayloads = items.map((i) => ({
      scrap_item_id: i.scrap_item_id,
      transaction_id: transactionId,
      type: 'inward' as const,
      quantity: i.payable_weight,
      reference: `Load #${tx.transaction_number}`,
      created_by: user?.id,
    }));
    if (stockPayloads.length > 0) {
      await supabase.from('stock_movements').insert(stockPayloads);
    }

    setSaving(false);
    load();
  }

  async function handleCancel() {
    setCancelConfirm(false);
    await supabase.from('transactions').update({ status: 'cancelled' as TransactionStatus }).eq('id', transactionId);
    load();
  }

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;
  if (!tx) return <div className="py-20 text-center text-slate-500">Load not found</div>;

  const canCancel = tx.status !== 'completed' && tx.status !== 'cancelled';
  const totalItemFinalWeight = items.reduce((s, i) => s + Number(i.final_weight || 0), 0);

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-3">
          <button onClick={onBack} className="p-2 rounded-lg text-slate-500 hover:bg-slate-100 transition-colors">
            <ArrowLeft size={20} />
          </button>
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-xl font-bold text-slate-900">Load #{tx.transaction_number}</h2>
              <span className="text-xs px-2 py-0.5 rounded-full bg-slate-100 text-slate-600 font-medium">
                {VEHICLE_SOURCE_LABELS[tx.vehicle_source]}
              </span>
            </div>
            <p className="text-sm text-slate-500">{tx.suppliers?.name} • Requested {formatDate(tx.request_date)}</p>
          </div>
        </div>
        <Badge className={STATUS_COLORS[tx.status]}>{STATUS_LABELS[tx.status]}</Badge>
      </div>

      {/* Status progress tracker */}
      {tx.status !== 'cancelled' && (
        <Card>
          <div className="flex items-center justify-between overflow-x-auto pb-2">
            {STATUS_FLOW.map((s, idx) => {
              const done = idx <= currentStepIndex;
              const isCurrent = idx === currentStepIndex;
              return (
                <div key={s} className="flex items-center flex-1 min-w-0">
                  <div className="flex flex-col items-center gap-1.5 flex-shrink-0">
                    <div className={`w-8 h-8 rounded-full flex items-center justify-center text-xs font-medium transition-all ${
                      done ? 'bg-emerald-500 text-white' : 'bg-slate-100 text-slate-400'
                    } ${isCurrent ? 'ring-4 ring-emerald-100' : ''}`}>
                      {done ? <CheckCircle2 size={16} /> : idx + 1}
                    </div>
                    <span className={`text-xs whitespace-nowrap ${done ? 'text-slate-700 font-medium' : 'text-slate-400'}`}>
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

      {/* Summary stats */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Common Net Weight"
          value={tx.common_weight ? formatWeight(Number(tx.common_weight)) : '-'}
          icon={<Scale size={22} />}
        />
        <StatCard
          label="Final Weighed Weight"
          value={tx.final_weight ? formatWeight(Number(tx.final_weight)) : '-'}
          icon={<Package size={22} />}
          color="text-blue-600"
        />
        <StatCard
          label="Vehicle Hire Cost"
          value={tx.hire_cost ? formatCurrency(Number(tx.hire_cost)) : (tx.vehicle_source === 'hired' ? '₹0.00' : 'N/A')}
          icon={<Truck size={22} />}
          color="text-amber-600"
          trend={
            tx.vehicle_source === 'hired' && Number(tx.common_weight) > 0
              ? (Number(tx.common_weight) < 5500 ? '< 5,500 kg (₹15/kg)' : '≥ 5,500 kg (Vehicle Rate)')
              : undefined
          }
        />
        <StatCard
          label="Total Load Amount"
          value={tx.total_amount ? formatCurrency(Number(tx.total_amount)) : '-'}
          icon={<DollarSign size={22} />}
          color="text-emerald-600"
        />
      </div>

      {/* Action buttons based on status */}
      <Card title="Load Operations">
        <div className="flex flex-wrap gap-3">
          {tx.status === 'request_received' && (
            <Button variant="secondary" onClick={() => handleAdvance('vehicle_arranged')} disabled={saving}>
              <Truck size={18} /> Mark Vehicle Arranged
            </Button>
          )}
          {tx.status === 'vehicle_arranged' && (
            <Button variant="secondary" onClick={() => handleAdvance('in_transit')} disabled={saving}>
              <Truck size={18} /> Mark In Transit
            </Button>
          )}
          {tx.status === 'in_transit' && (
            <Button variant="secondary" onClick={() => handleAdvance('collected')} disabled={saving}>
              <Package size={18} /> Mark Collected
            </Button>
          )}
          {tx.status === 'collected' && (
            <Button variant="secondary" onClick={() => openWeighing()} disabled={saving}>
              <Scale size={18} /> Enter First Weighing (Gross)
            </Button>
          )}
          {tx.status === 'first_weighing' && (
            <Button variant="secondary" onClick={() => openWeighing()} disabled={saving}>
              <Scale size={18} /> Enter Second Weighing (Tare)
            </Button>
          )}
          {tx.status === 'second_weighing' && (
            <Button variant="secondary" onClick={() => openItemsEditor()} disabled={saving}>
              <Calculator size={18} /> Finalize Scrap Items & Weights
            </Button>
          )}
          {tx.status === 'finalizing' && (
            <>
              <Button variant="secondary" onClick={() => openItemsEditor()} disabled={saving}>
                <Calculator size={18} /> Edit Finalization
              </Button>
              <Button onClick={() => handleComplete()} disabled={saving || items.length === 0}>
                <CheckCircle2 size={18} /> Complete Load Transaction
              </Button>
            </>
          )}
          {canCancel && (
            <Button variant="danger" onClick={() => setCancelConfirm(true)} disabled={saving}>
              Cancel Load
            </Button>
          )}
        </div>
      </Card>

      {/* Weighing & Vehicle info */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
        <Card title="Weighbridge Details">
          <div className="space-y-3">
            <div className="flex justify-between">
              <span className="text-sm text-slate-500">First Weight (Gross with Scrap)</span>
              <span className="text-sm font-medium text-slate-900">{tx.first_weight ? formatWeight(Number(tx.first_weight)) : '-'}</span>
            </div>
            <div className="flex justify-between">
              <span className="text-sm text-slate-500">Second Weight (Tare after Unload)</span>
              <span className="text-sm font-medium text-slate-900">{tx.second_weight ? formatWeight(Number(tx.second_weight)) : '-'}</span>
            </div>
            <div className="flex justify-between pt-3 border-t border-slate-100">
              <span className="text-sm font-medium text-slate-700">Common Net Weight (Gross - Tare)</span>
              <span className="text-sm font-bold text-slate-900">{tx.common_weight ? formatWeight(Number(tx.common_weight)) : '-'}</span>
            </div>
          </div>
        </Card>

        <Card title="Vehicle & Hire Cost Calculation">
          <div className="space-y-3">
            <div className="flex justify-between">
              <span className="text-sm text-slate-500">Vehicle Source</span>
              <span className="text-sm font-medium text-slate-900">{VEHICLE_SOURCE_LABELS[tx.vehicle_source]}</span>
            </div>
            {tx.vehicles && (
              <div className="flex justify-between">
                <span className="text-sm text-slate-500">Assigned Vehicle</span>
                <span className="text-sm font-medium text-slate-900">
                  {tx.vehicles.vehicle_number} {tx.vehicles.hire_cost ? `(Unique: ${formatCurrency(Number(tx.vehicles.hire_cost))})` : ''}
                </span>
              </div>
            )}
            {tx.vehicle_source === 'hired' && (
              <div className="p-3 bg-amber-50/70 border border-amber-200 rounded-lg space-y-1">
                <div className="flex justify-between items-center text-xs">
                  <span className="text-amber-800 font-semibold">Hire Cost Rule Applied:</span>
                  <span className="text-amber-900 font-bold">{formatCurrency(Number(tx.hire_cost || 0))}</span>
                </div>
                <p className="text-xs text-amber-700">
                  {Number(tx.common_weight) < 5500
                    ? `Load weight (${formatWeight(Number(tx.common_weight || 0))}) < 5,500 kg: Calculated at ₹15 per kg`
                    : `Load weight (${formatWeight(Number(tx.common_weight || 0))}) ≥ 5,500 kg: Vehicle unique rate applied`}
                </p>
                <p className="text-[11px] text-amber-600">
                  Hire cost is apportioned strictly into each item based on its final weight.
                </p>
              </div>
            )}
          </div>
        </Card>
      </div>

      {/* Transaction items breakdown */}
      <Card
        title="Scrap Items Cost Breakdown"
        subtitle="Itemized weights, dust, return, short and hire cost apportionment per item"
      >
        {items.length === 0 ? (
          <div className="py-10 text-center">
            <Package className="mx-auto text-slate-300" size={32} />
            <p className="text-sm text-slate-400 mt-2">No items finalized yet for this load</p>
            {(tx.status === 'second_weighing' || tx.status === 'finalizing') && (
              <Button variant="secondary" className="mt-3" onClick={() => openItemsEditor()}>
                <Calculator size={18} /> Finalize Items & Costs
              </Button>
            )}
          </div>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 text-left bg-slate-50/60">
                  <th className="px-3 py-2.5 font-semibold text-slate-600">Item</th>
                  <th className="px-3 py-2.5 font-semibold text-slate-600 text-right">Supplier Wt</th>
                  <th className="px-3 py-2.5 font-semibold text-slate-600 text-right">Final Wt</th>
                  <th className="px-3 py-2.5 font-semibold text-slate-600 text-right">Dust</th>
                  <th className="px-3 py-2.5 font-semibold text-slate-600 text-right">Return</th>
                  <th className="px-3 py-2.5 font-semibold text-slate-600 text-right">Short</th>
                  <th className="px-3 py-2.5 font-semibold text-slate-600 text-right">Payable Wt</th>
                  <th className="px-3 py-2.5 font-semibold text-slate-600 text-right">Price/kg</th>
                  {tx.vehicle_source === 'hired' && (
                    <th className="px-3 py-2.5 font-semibold text-amber-800 text-right">Hire Share</th>
                  )}
                  <th className="px-3 py-2.5 font-semibold text-slate-700 text-right">Scrap Amount</th>
                </tr>
              </thead>
              <tbody>
                {items.map((i) => {
                  const fw = Number(i.final_weight) || 0;
                  const hireShare = totalItemFinalWeight > 0 && tx.vehicle_source === 'hired' && Number(tx.hire_cost) > 0
                    ? (fw / totalItemFinalWeight) * Number(tx.hire_cost)
                    : 0;

                  return (
                    <tr key={i.id} className="border-b border-slate-50 hover:bg-slate-50/40">
                      <td className="px-3 py-2.5 font-semibold text-slate-900">
                        {i.scrap_items?.name ?? '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-600">{Number(i.supplier_weight).toFixed(3)}</td>
                      <td className="px-3 py-2.5 text-right font-medium text-slate-900">{Number(i.final_weight).toFixed(3)}</td>
                      <td className="px-3 py-2.5 text-right text-slate-600">
                        {Number(i.dust_weight).toFixed(3)}
                        <span className="text-[10px] ml-1 text-emerald-700 font-medium">paid</span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-red-500">
                        {Number(i.return_weight).toFixed(3)}
                        <span className="text-[10px] ml-1 text-red-600">returned</span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-amber-600 font-medium">
                        {Number(i.short_weight).toFixed(3)}
                        <span className="text-[10px] ml-1 text-emerald-700 font-medium">paid</span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-slate-900 bg-slate-50/50">
                        {Number(i.payable_weight).toFixed(3)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-slate-600">{formatCurrency(Number(i.price_per_kg))}</td>
                      {tx.vehicle_source === 'hired' && (
                        <td className="px-3 py-2.5 text-right text-amber-700 font-medium">
                          {formatCurrency(hireShare)}
                        </td>
                      )}
                      <td className="px-3 py-2.5 text-right font-bold text-slate-900">{formatCurrency(Number(i.amount))}</td>
                    </tr>
                  );
                })}
              </tbody>
              <tfoot>
                <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold">
                  <td className="px-3 py-3 text-slate-900">Totals</td>
                  <td className="px-3 py-3"></td>
                  <td className="px-3 py-3 text-right text-slate-900">{Number(tx.final_weight).toFixed(3)} kg</td>
                  <td className="px-3 py-3 text-right text-slate-600">{Number(tx.total_dust).toFixed(3)} kg</td>
                  <td className="px-3 py-3 text-right text-red-500">{Number(tx.total_return).toFixed(3)} kg</td>
                  <td className="px-3 py-3 text-right text-amber-600">{Number(tx.total_short).toFixed(3)} kg</td>
                  <td className="px-3 py-3"></td>
                  <td className="px-3 py-3"></td>
                  {tx.vehicle_source === 'hired' && (
                    <td className="px-3 py-3 text-right text-amber-700">{formatCurrency(Number(tx.hire_cost || 0))}</td>
                  )}
                  <td className="px-3 py-3 text-right text-emerald-700 text-base">{formatCurrency(Number(tx.total_amount))}</td>
                </tr>
              </tfoot>
            </table>

            {/* Explanatory Banner */}
            <div className="mt-4 p-3 bg-blue-50 border border-blue-200 rounded-xl text-xs text-blue-900 space-y-1">
              <p className="font-semibold">Calculation Breakdown Applied:</p>
              <p>
                • <strong>Payable Weight</strong> = Final Weighed Weight + Dust (paid) + Short (paid).
              </p>
              <p>
                • <strong>Return Items</strong> ({Number(tx.total_return).toFixed(3)} kg) were returned to supplier and are <em>not</em> paid.
              </p>
              {tx.vehicle_source === 'hired' && (
                <p>
                  • <strong>Hired Vehicle Cost</strong> ({formatCurrency(Number(tx.hire_cost || 0))}) is apportioned to each item in direct proportion to its final weight.
                </p>
              )}
            </div>
          </div>
        )}
      </Card>

      {/* Weighing Modal */}
      <Modal
        open={weighingOpen}
        onClose={() => setWeighingOpen(false)}
        title={tx.status === 'collected' ? 'First Weighing (Gross)' : 'Second Weighing (Tare)'}
        subtitle="Enter gross and tare weighbridge weights to compute net common load weight and vehicle hire cost."
        footer={
          <>
            <Button variant="outline" onClick={() => setWeighingOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveWeighing} disabled={saving}>{saving ? <Spinner size={18} /> : 'Save Weighing'}</Button>
          </>
        }
      >
        <div className="space-y-4">
          {tx.status === 'collected' && (
            <Field label="First Weight - Gross (Vehicle with loaded scrap) in kg">
              <Input
                type="number"
                step="0.001"
                value={weighingForm.first_weight}
                onChange={(e) => setWeighingForm({ ...weighingForm, first_weight: e.target.value })}
                placeholder="0.000"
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
                  placeholder="0.000"
                />
              </Field>
            </>
          )}

          {weighingForm.first_weight && weighingForm.second_weight && (
            <div className="bg-emerald-50 border border-emerald-200 rounded-xl p-3.5 space-y-2">
              <div className="flex justify-between text-sm">
                <span className="text-emerald-800 font-semibold">Common Net Weight (Gross - Tare):</span>
                <span className="font-bold text-emerald-900">
                  {formatWeight(Math.max(0, (parseFloat(weighingForm.first_weight) || 0) - (parseFloat(weighingForm.second_weight) || 0)))}
                </span>
              </div>

              {tx.vehicle_source === 'hired' && (
                <div className="pt-2 border-t border-emerald-200 text-xs space-y-1">
                  <div className="flex justify-between">
                    <span className="text-emerald-800 font-medium">Automatic Hire Cost:</span>
                    <span className="font-bold text-emerald-900">{formatCurrency(liveWeighingHireCalc.hireCost)}</span>
                  </div>
                  <p className="text-[11px] text-emerald-700">{liveWeighingHireCalc.description}</p>
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Items Editor Modal */}
      <Modal
        open={itemsOpen}
        onClose={() => setItemsOpen(false)}
        title="Finalize Scrap Items & Weight Costing"
        subtitle="Enter measured final weight, dust, return and short items. Supports multi-part platform scale breakdowns."
        size="xl"
        footer={
          <>
            <Button variant="outline" onClick={() => setItemsOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveItems} disabled={saving || itemRows.filter((r) => r.scrap_item_id).length === 0}>
              {saving ? <Spinner size={18} /> : 'Save & Finalize Costing'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          {tx.common_weight > 0 && (
            <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 flex justify-between items-center text-sm">
              <span className="text-blue-800 font-medium">Weighbridge Common Net Weight</span>
              <span className="font-bold text-blue-900">{formatWeight(Number(tx.common_weight))}</span>
            </div>
          )}

          <div className="space-y-3">
            {itemRows.map((row, idx) => {
              const sw = parseFloat(row.supplier_weight) || 0;
              const fw = parseFloat(row.final_weight) || 0;
              const dw = parseFloat(row.dust_weight) || 0;
              const rw = parseFloat(row.return_weight) || 0;
              const price = parseFloat(row.price_per_kg) || 0;

              const short = Math.max(0, sw - (fw + dw + rw));
              const payable = fw + (row.pay_dust ? dw : 0) + (row.pay_short ? short : 0);
              const amount = payable * price;

              const itemName = scrapItems.find((s) => s.id === row.scrap_item_id)?.name || 'Item';

              return (
                <div key={idx} className="p-3.5 bg-slate-50 border border-slate-200 rounded-xl space-y-3">
                  <div className="flex flex-wrap items-end gap-2">
                    <div className="flex-1 min-w-[150px]">
                      <label className="text-xs font-semibold text-slate-600">Scrap Item</label>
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
                        <label className="text-xs font-semibold text-slate-600">Final Wt</label>
                        <button
                          type="button"
                          onClick={() => openMultiPartModal(idx)}
                          className="text-[10px] text-blue-600 hover:text-blue-800 font-semibold flex items-center gap-0.5"
                          title="Open multi-part scale calculator (e.g. 13 parts)"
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
                      <label className="text-xs font-semibold text-slate-600">Price (₹/kg)</label>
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
                      title="Remove row"
                    >
                      <Trash2 size={16} />
                    </button>
                  </div>

                  {/* Options & Formula Breakdown for this row */}
                  <div className="pt-2 border-t border-slate-200/80 flex flex-wrap items-center justify-between text-xs gap-3">
                    <div className="flex items-center gap-4">
                      <label className="flex items-center gap-1.5 cursor-pointer text-slate-700">
                        <input
                          type="checkbox"
                          checked={row.pay_dust}
                          onChange={(e) => updateRow(idx, 'pay_dust', e.target.checked)}
                          className="rounded text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                        />
                        <span>Pay for Dust (+{dw.toFixed(2)} kg)</span>
                      </label>

                      <label className="flex items-center gap-1.5 cursor-pointer text-slate-700">
                        <input
                          type="checkbox"
                          checked={row.pay_short}
                          onChange={(e) => updateRow(idx, 'pay_short', e.target.checked)}
                          className="rounded text-blue-600 focus:ring-blue-500 h-3.5 w-3.5"
                        />
                        <span>Pay for Short (+{short.toFixed(2)} kg)</span>
                      </label>

                      {row.parts_data && row.parts_data.length > 0 && (
                        <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded bg-blue-100 text-blue-800 text-[11px] font-medium">
                          <Sparkles size={11} /> {row.parts_data.length} parts weighed
                        </span>
                      )}
                    </div>

                    {/* Calculated row summary */}
                    <div className="text-right">
                      <span className="text-slate-500 mr-2">
                        Payable: <strong className="text-slate-800">{payable.toFixed(3)} kg</strong>
                      </span>
                      <span className="font-bold text-emerald-700 text-sm">
                        {formatCurrency(amount)}
                      </span>
                    </div>
                  </div>

                  {/* Formula visual callout */}
                  {sw > 0 && price > 0 && (
                    <div className="p-2 rounded-lg bg-white border border-slate-200 text-[11px] text-slate-600">
                      <strong>Breakdown:</strong> Final ({fw.toFixed(2)} × ₹{price})
                      {row.pay_dust && dw > 0 && ` + Dust (${dw.toFixed(2)} × ₹${price})`}
                      {row.pay_short && short > 0 && ` + Short (${short.toFixed(2)} × ₹${price})`}
                      {rw > 0 && <span className="text-red-600"> [Return: {rw.toFixed(2)} kg returned, unpaid]</span>}
                      {' = '}
                      <strong className="text-slate-900">{formatCurrency(amount)}</strong>
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          <Button variant="outline" onClick={addRow}><Plus size={18} /> Add Another Scrap Item</Button>

          {/* Calculated Totals Box */}
          {itemRows.filter((r) => r.scrap_item_id).length > 0 && (
            <div className="bg-slate-900 rounded-xl p-4 text-white space-y-3">
              <div className="flex items-center justify-between border-b border-slate-700 pb-2">
                <p className="text-sm font-semibold text-slate-200">Load Totals & Hire Cost Distribution</p>
                {tx.vehicle_source === 'hired' && (
                  <span className="text-xs text-amber-400 font-medium">
                    Hired Vehicle Rate: {formatCurrency(calculatedTotals.hireCost)}
                  </span>
                )}
              </div>

              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div>
                  <p className="text-xs text-slate-400">Total Final Wt</p>
                  <p className="text-sm font-bold text-white">{calculatedTotals.totalFinal.toFixed(3)} kg</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Total Dust (Paid)</p>
                  <p className="text-sm font-bold text-slate-300">{calculatedTotals.totalDust.toFixed(3)} kg</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Total Short (Paid)</p>
                  <p className="text-sm font-bold text-amber-400">{calculatedTotals.totalShort.toFixed(3)} kg</p>
                </div>
                <div>
                  <p className="text-xs text-slate-400">Total Return (Unpaid)</p>
                  <p className="text-sm font-bold text-red-400">{calculatedTotals.totalReturn.toFixed(3)} kg</p>
                </div>
              </div>

              <div className="pt-2 border-t border-slate-700 flex flex-wrap justify-between items-center gap-3">
                <div className="text-xs text-slate-300">
                  <span>Scrap Payable: <strong>{formatCurrency(calculatedTotals.totalScrapAmount)}</strong></span>
                  {tx.vehicle_source === 'hired' && (
                    <span className="ml-3">
                      + Hire Cost: <strong className="text-amber-400">{formatCurrency(calculatedTotals.hireCost)}</strong>
                    </span>
                  )}
                </div>

                <div>
                  <span className="text-xs text-slate-400 mr-2">Grand Total:</span>
                  <span className="text-lg font-black text-emerald-400">
                    {formatCurrency(calculatedTotals.grandTotal)}
                  </span>
                </div>
              </div>

              {tx.vehicle_source === 'hired' && calculatedTotals.totalFinal > 0 && (
                <div className="p-2.5 rounded-lg bg-slate-800 text-[11px] text-slate-300 space-y-1">
                  <p className="text-amber-300 font-semibold">Hire Cost Division by Final Weight:</p>
                  {calculatedTotals.rowsWithHire.map((r, i) => (
                    <div key={i} className="flex justify-between">
                      <span>{scrapItems.find((s) => s.id === r.scrap_item_id)?.name || `Item ${i + 1}`}: {r.fw.toFixed(2)} kg</span>
                      <span className="text-amber-400 font-medium">{formatCurrency(r.hireShare)}</span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      </Modal>

      {/* Multi-Part Weighing Modal */}
      {activeMultiPartIndex !== null && (
        <MultiPartWeighingModal
          open={multiPartModalOpen}
          onClose={() => setMultiPartModalOpen(false)}
          itemName={scrapItems.find((s) => s.id === itemRows[activeMultiPartIndex]?.scrap_item_id)?.name || 'Scrap Item'}
          initialParts={itemRows[activeMultiPartIndex]?.parts_data || null}
          initialDeduction={itemRows[activeMultiPartIndex]?.overall_deduction || 0}
          onApply={handleApplyMultiPart}
        />
      )}

      {/* Cancel Confirmation */}
      <ConfirmDialog
        open={cancelConfirm}
        title="Cancel Load Transaction"
        message="Are you sure you want to cancel this load? This cannot be undone."
        onConfirm={handleCancel}
        onCancel={() => setCancelConfirm(false)}
        confirmLabel="Cancel Load"
      />
    </div>
  );
}
