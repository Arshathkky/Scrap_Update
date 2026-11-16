import { useEffect, useState, useMemo } from 'react';
import { Plus, Target, Trash2, Pencil, CheckCircle2, Clock, DollarSign, Package, Truck, ChevronDown, ChevronUp } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SupplierTargetWithSupplier, Supplier, ScrapItem } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { EmptyState, Spinner, ConfirmDialog, Badge } from '@/components/ui/Common';
import { formatWeight, formatDate, formatCurrency } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { hasPermission } from '@/lib/permissions';

interface ContributingLoadItem {
  scrap_item_id: string;
  supplier_weight: number;
  final_weight: number;
  transactions: {
    id: string;
    transaction_number: string;
    supplier_id: string;
    request_date: string;
    status: string;
  } | null;
}

interface TargetMeta {
  scrap_item_id?: string | null;
  target_price?: number;
  payment_status?: 'pending' | 'paid';
  user_note?: string;
}

export function TargetsPage() {
  const { profile } = useAuth();
  const canCreate = hasPermission(profile, 'targets', 'create');
  const canEdit = hasPermission(profile, 'targets', 'edit');
  const canDelete = hasPermission(profile, 'targets', 'delete');
  const [targets, setTargets] = useState<SupplierTargetWithSupplier[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [scrapItems, setScrapItems] = useState<ScrapItem[]>([]);
  const [loadItems, setLoadItems] = useState<ContributingLoadItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierTargetWithSupplier | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [expandedLoads, setExpandedLoads] = useState<Record<string, boolean>>({});

  const [form, setForm] = useState({
    supplier_id: '',
    scrap_item_id: '',
    target_kg: '',
    target_price: '',
    period_month: '',
    payment_status: 'pending' as 'pending' | 'paid',
    notes: '',
  });
  const [saving, setSaving] = useState(false);

  // Helper to parse target meta if stored in notes
  function parseTarget(t: any): SupplierTargetWithSupplier {
    let meta: TargetMeta = {};
    let cleanNotes = t.notes || '';
    if (cleanNotes.startsWith('__TARGET_META__:')) {
      try {
        const jsonStr = cleanNotes.slice('__TARGET_META__:'.length);
        meta = JSON.parse(jsonStr);
        cleanNotes = meta.user_note || '';
      } catch (e) {
        // ignore parse error
      }
    }

    const scrapItemId = t.scrap_item_id || meta.scrap_item_id || null;
    const targetPrice = t.target_price != null ? Number(t.target_price) : (meta.target_price != null ? Number(meta.target_price) : 0);
    const paymentStatus = (t.payment_status || meta.payment_status || 'pending') as 'pending' | 'paid';

    return {
      ...t,
      scrap_item_id: scrapItemId,
      target_price: targetPrice,
      payment_status: paymentStatus,
      notes: cleanNotes,
    };
  }

  async function load() {
    setLoading(true);
    const [tRes, sRes, siRes, txRes] = await Promise.all([
      supabase.from('supplier_targets').select('*, suppliers(name)').order('period_month', { ascending: false }),
      supabase.from('suppliers').select('*').order('name'),
      supabase.from('scrap_items').select('*').order('name'),
      supabase.from('transaction_items').select('scrap_item_id, supplier_weight, final_weight, transactions(id, transaction_number, supplier_id, request_date, status)'),
    ]);

    const rawTargets = (tRes.data ?? []) as any[];
    const parsedTargets = rawTargets.map(parseTarget);

    setTargets(parsedTargets);
    setSuppliers((sRes.data ?? []) as Supplier[]);
    setScrapItems((siRes.data ?? []) as ScrapItem[]);
    setLoadItems((txRes.data ?? []) as unknown as ContributingLoadItem[]);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  // Compute progress and contributing loads per target
  const targetCalculations = useMemo(() => {
    const map: Record<string, {
      achieved: number;
      pct: number;
      isReached: boolean;
      payoutAmount: number;
      contributingLoads: Array<{
        loadNumber: string;
        date: string;
        weight: number;
        status: string;
      }>;
    }> = {};

    targets.forEach((t) => {
      const monthPrefix = t.period_month.slice(0, 7);
      const supplierId = t.supplier_id;
      const targetKg = Number(t.target_kg) || 0;
      const targetPrice = Number(t.target_price) || 0;

      // Find all matching loads in this period for this supplier and scrap item
      const matchedLoads: Array<{
        loadNumber: string;
        date: string;
        weight: number;
        status: string;
      }> = [];

      let achievedKg = 0;

      loadItems.forEach((li) => {
        const tx = li.transactions;
        if (!tx || tx.status === 'cancelled') return;
        if (tx.supplier_id !== supplierId) return;

        // Check date in month
        const txMonth = (tx.request_date || '').slice(0, 7);
        if (txMonth !== monthPrefix) return;

        // Check scrap item (if target has item specified)
        if (t.scrap_item_id && li.scrap_item_id !== t.scrap_item_id) {
          return;
        }

        const effectiveWeight = Number(li.final_weight) > 0 ? Number(li.final_weight) : Number(li.supplier_weight) || 0;
        achievedKg += effectiveWeight;

        matchedLoads.push({
          loadNumber: tx.transaction_number,
          date: tx.request_date,
          weight: effectiveWeight,
          status: tx.status,
        });
      });

      const pct = targetKg > 0 ? Math.min(100, (achievedKg / targetKg) * 100) : 0;
      const isReached = targetKg > 0 && achievedKg >= targetKg;
      // Target payment: achieved * target_price when reached, or 0
      const payoutAmount = achievedKg * targetPrice;

      map[t.id] = {
        achieved: achievedKg,
        pct,
        isReached,
        payoutAmount,
        contributingLoads: matchedLoads,
      };
    });

    return map;
  }, [targets, loadItems]);

  function openAdd() {
    if (!canCreate) return;
    setEditing(null);
    const now = new Date().toISOString().slice(0, 7);
    setForm({
      supplier_id: '',
      scrap_item_id: scrapItems[0]?.id || '',
      target_kg: '',
      target_price: '',
      period_month: now,
      payment_status: 'pending',
      notes: '',
    });
    setModalOpen(true);
  }

  function openEdit(t: SupplierTargetWithSupplier) {
    if (!canEdit) return;
    setEditing(t);
    setForm({
      supplier_id: t.supplier_id,
      scrap_item_id: t.scrap_item_id || '',
      target_kg: String(t.target_kg),
      target_price: t.target_price ? String(t.target_price) : '',
      period_month: t.period_month.slice(0, 7),
      payment_status: t.payment_status || 'pending',
      notes: t.notes ?? '',
    });
    setModalOpen(true);
  }

  async function handleSave() {
    if (editing ? !canEdit : !canCreate) return;
    setSaving(true);
    const periodDate = form.period_month + '-01';
    const targetKg = parseFloat(form.target_kg) || 0;
    const targetPrice = parseFloat(form.target_price) || 0;

    // First attempt to insert/update with native columns
    const nativePayload: Record<string, any> = {
      supplier_id: form.supplier_id,
      scrap_item_id: form.scrap_item_id || null,
      target_kg: targetKg,
      target_price: targetPrice,
      period_month: periodDate,
      payment_status: form.payment_status,
      notes: form.notes || null,
    };

    let error: any = null;
    if (editing) {
      const res = await supabase.from('supplier_targets').update(nativePayload).eq('id', editing.id);
      error = res.error;
    } else {
      const res = await supabase.from('supplier_targets').insert(nativePayload);
      error = res.error;
    }

    // If native column does not exist yet in DB, fallback to storing meta in notes
    if (error && error.message && error.message.includes('column')) {
      const meta: TargetMeta = {
        scrap_item_id: form.scrap_item_id || null,
        target_price: targetPrice,
        payment_status: form.payment_status,
        user_note: form.notes || '',
      };
      const fallbackPayload = {
        supplier_id: form.supplier_id,
        target_kg: targetKg,
        period_month: periodDate,
        notes: `__TARGET_META__:${JSON.stringify(meta)}`,
      };

      if (editing) {
        await supabase.from('supplier_targets').update(fallbackPayload).eq('id', editing.id);
      } else {
        await supabase.from('supplier_targets').insert(fallbackPayload);
      }
    }

    setSaving(false);
    setModalOpen(false);
    load();
  }

  async function togglePaymentStatus(t: SupplierTargetWithSupplier) {
    if (!canEdit) return;
    const nextStatus = t.payment_status === 'paid' ? 'pending' : 'paid';
    
    // Attempt update with column
    const { error } = await supabase.from('supplier_targets').update({ payment_status: nextStatus }).eq('id', t.id);
    if (error && error.message && error.message.includes('column')) {
      // Fallback in notes
      const meta: TargetMeta = {
        scrap_item_id: t.scrap_item_id,
        target_price: t.target_price,
        payment_status: nextStatus,
        user_note: t.notes || '',
      };
      await supabase.from('supplier_targets').update({
        notes: `__TARGET_META__:${JSON.stringify(meta)}`,
      }).eq('id', t.id);
    }
    load();
  }

  async function handleDelete() {
    if (!deleteId || !canDelete) return;
    await supabase.from('supplier_targets').delete().eq('id', deleteId);
    setDeleteId(null);
    load();
  }

  function toggleLoadExpansion(id: string) {
    setExpandedLoads((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Supplier Targets</h2>
          <p className="text-sm text-slate-500">
            Set and track performance targets per scrap item. Deliveries track by Load Number with automated target payouts.
          </p>
        </div>
        {canCreate && <Button onClick={openAdd}><Plus size={18} /> Set Item Target</Button>}
      </div>

      {targets.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Target size={40} />}
            title="No supplier targets set"
            description="Set monthly targets for suppliers on specific scrap items (e.g. Profile, Sheet) with target payout rates"
            action={canCreate ? <Button onClick={openAdd}><Plus size={18} /> Set Item Target</Button> : undefined}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {targets.map((t) => {
            const calcs = targetCalculations[t.id] || {
              achieved: 0,
              pct: 0,
              isReached: false,
              payoutAmount: 0,
              contributingLoads: [],
            };
            const item = scrapItems.find((si) => si.id === t.scrap_item_id);
            const isExpanded = !!expandedLoads[t.id];

            return (
              <Card key={t.id} className="hover:shadow-md transition-shadow overflow-hidden border border-slate-200">
                <div className="p-5 space-y-4">
                  {/* Card Header */}
                  <div className="flex items-start justify-between">
                    <div className="flex items-center gap-3">
                      <div className={`w-11 h-11 rounded-xl flex items-center justify-center ${
                        calcs.isReached ? 'bg-emerald-50 text-emerald-600' : 'bg-blue-50 text-blue-600'
                      }`}>
                        <Target size={22} />
                      </div>
                      <div>
                        <h3 className="text-base font-bold text-slate-900">{t.suppliers?.name ?? 'Unknown Supplier'}</h3>
                        <div className="flex items-center gap-2 mt-1">
                          <span className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-0.5 rounded-full bg-slate-100 text-slate-700">
                            <Package size={12} className="text-slate-500" />
                            {item ? item.name : 'All Items'}
                          </span>
                          <span className="text-xs text-slate-400">
                            {formatDate(t.period_month)}
                          </span>
                        </div>
                      </div>
                    </div>

                    {(canEdit || canDelete) && (
                      <div className="flex items-center gap-1">
                        {canEdit && <button onClick={() => openEdit(t)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"><Pencil size={16} /></button>}
                        {canDelete && <button onClick={() => setDeleteId(t.id)} className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors"><Trash2 size={16} /></button>}
                      </div>
                    )}
                  </div>

                  {/* Target Weights and Progress */}
                  <div className="space-y-2 bg-slate-50/70 p-3.5 rounded-xl border border-slate-100">
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">Target Weight</span>
                      <span className="font-bold text-slate-900">{formatWeight(Number(t.target_kg))}</span>
                    </div>
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">Delivered in Period</span>
                      <span className={`font-bold ${calcs.isReached ? 'text-emerald-600' : 'text-blue-600'}`}>
                        {formatWeight(calcs.achieved)}
                      </span>
                    </div>

                    {/* Progress Bar */}
                    <div className="pt-1.5">
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-slate-400">Achievement</span>
                        <span className={`font-semibold ${calcs.isReached ? 'text-emerald-600' : 'text-slate-700'}`}>
                          {calcs.pct.toFixed(1)}% {calcs.isReached && '• Target Reached! 🎯'}
                        </span>
                      </div>
                      <div className="h-2.5 bg-slate-200 rounded-full overflow-hidden">
                        <div
                          className={`h-full rounded-full transition-all ${
                            calcs.isReached ? 'bg-emerald-500' : calcs.pct >= 50 ? 'bg-blue-500' : 'bg-amber-500'
                          }`}
                          style={{ width: `${Math.min(100, calcs.pct)}%` }}
                        />
                      </div>
                    </div>
                  </div>

                  {/* Pricing and Target Payment */}
                  <div className="p-3.5 bg-gradient-to-r from-slate-900 to-slate-800 rounded-xl text-white space-y-2">
                    <div className="flex items-center justify-between text-xs text-slate-300">
                      <span>Item Target Rate / Incentive</span>
                      <span className="font-bold text-white">
                        {t.target_price ? `${formatCurrency(Number(t.target_price))} / kg` : 'Rate not set'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-slate-700">
                      <div>
                        <p className="text-xs text-slate-400">
                          {calcs.isReached ? 'Target Payment Earned' : 'Projected Payout on Target'}
                        </p>
                        <p className={`text-base font-extrabold ${calcs.isReached ? 'text-emerald-400' : 'text-slate-300'}`}>
                          {formatCurrency(calcs.isReached ? calcs.payoutAmount : (Number(t.target_kg) * Number(t.target_price || 0)))}
                        </p>
                      </div>

                      {calcs.isReached && (
                        <div className="flex items-center gap-2">
                          <Badge className={t.payment_status === 'paid' ? 'bg-emerald-500 text-white' : 'bg-amber-500 text-slate-900'}>
                            {t.payment_status === 'paid' ? 'Paid' : 'Pending Payout'}
                          </Badge>
                          {canEdit && <Button
                            size="sm"
                            variant={t.payment_status === 'paid' ? 'outline' : 'secondary'}
                            onClick={() => togglePaymentStatus(t)}
                            className="text-xs h-7 py-0"
                          >
                            {t.payment_status === 'paid' ? 'Mark Pending' : 'Mark Paid'}
                          </Button>}
                        </div>
                      )}
                    </div>
                  </div>

                  {/* Contributing Loads Accordion */}
                  <div className="pt-1 border-t border-slate-100">
                    <button
                      type="button"
                      onClick={() => toggleLoadExpansion(t.id)}
                      className="w-full flex items-center justify-between text-xs font-medium text-slate-600 hover:text-slate-900 py-1"
                    >
                      <span className="flex items-center gap-1.5">
                        <Truck size={14} className="text-slate-400" />
                        <span>Contributing Loads ({calcs.contributingLoads.length})</span>
                      </span>
                      {isExpanded ? <ChevronUp size={16} /> : <ChevronDown size={16} />}
                    </button>

                    {isExpanded && (
                      <div className="mt-2 space-y-1.5 max-h-40 overflow-y-auto">
                        {calcs.contributingLoads.length === 0 ? (
                          <p className="text-xs text-slate-400 py-2 text-center">No delivered loads in this period yet</p>
                        ) : (
                          calcs.contributingLoads.map((cl, i) => (
                            <div key={i} className="flex items-center justify-between text-xs p-2 rounded-lg bg-slate-50">
                              <div>
                                <span className="font-semibold text-slate-900">Load #{cl.loadNumber}</span>
                                <span className="text-slate-400 ml-2">{formatDate(cl.date)}</span>
                              </div>
                              <span className="font-bold text-slate-700">{formatWeight(cl.weight)}</span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>

                  {t.notes && <p className="text-xs text-slate-500 pt-1 border-t border-slate-100">{t.notes}</p>}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Target Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Item Target' : 'Set Supplier Item Target'}
        subtitle="Configure target weight and target price for a supplier's scrap item during this period"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            {(editing ? canEdit : canCreate) && <Button onClick={handleSave} disabled={saving || !form.supplier_id || !form.scrap_item_id}>
              {saving ? <Spinner size={18} /> : 'Save Target'}
            </Button>}
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Supplier">
            <Select value={form.supplier_id} onChange={(e) => setForm({ ...form, supplier_id: e.target.value })}>
              <option value="">Select supplier</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </Field>

          <Field label="Scrap Item (Target is set per item)">
            <Select value={form.scrap_item_id} onChange={(e) => setForm({ ...form, scrap_item_id: e.target.value })}>
              <option value="">Select scrap item</option>
              {scrapItems.map((si) => (
                <option key={si.id} value={si.id}>
                  {si.name} (Base: {formatCurrency(Number(si.price_per_kg))}/kg)
                </option>
              ))}
            </Select>
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Target Weight (kg)">
              <Input
                type="number"
                step="0.001"
                value={form.target_kg}
                onChange={(e) => setForm({ ...form, target_kg: e.target.value })}
                placeholder="e.g. 5000"
              />
            </Field>

            <Field label="Target Price / Incentive (LKR/kg)" hint="Rate paid when supplier reaches target">
              <Input
                type="number"
                step="0.01"
                value={form.target_price}
                onChange={(e) => setForm({ ...form, target_price: e.target.value })}
                placeholder="e.g. 950.00"
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Target Month Period">
              <Input type="month" value={form.period_month} onChange={(e) => setForm({ ...form, period_month: e.target.value })} />
            </Field>

            <Field label="Payment Status">
              <Select
                value={form.payment_status}
                onChange={(e) => setForm({ ...form, payment_status: e.target.value as 'pending' | 'paid' })}
              >
                <option value="pending">Pending Payout</option>
                <option value="paid">Paid</option>
              </Select>
            </Field>
          </div>

          <Field label="Notes (optional)">
            <Textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="e.g. Special festive incentive bonus for reaching 5 tonnes of profile scrap"
              rows={2}
            />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={canDelete && !!deleteId}
        title="Delete Target"
        message="Are you sure you want to delete this supplier target? This cannot be undone."
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
        confirmLabel="Delete"
      />
    </div>
  );
}
