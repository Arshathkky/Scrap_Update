import { useEffect, useState, useMemo } from 'react';
import { Plus, Target, Trash2, Pencil, CheckCircle2, Clock, DollarSign, Package, Truck, ChevronDown, ChevronUp } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { SupplierTargetWithSupplier, Supplier, ScrapItem, SupplierItemPrice } from '@/lib/types';
import { getSupplierItemRate } from '@/lib/supplierPricing';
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
  supplier_item_price_rate?: number | null;
  supplier_price_band_rate?: number | null;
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
  scrap_item_ids?: string[];
  target_price?: number;
  item_price?: number;
  target_tiers?: Array<{ threshold_kg: number; rate_per_kg: number }>;
  one_to_one_condition?: {
    enabled: boolean;
    paired_scrap_item_id?: string | null;
    matched_price?: number;
    unmatched_price?: number;
  };
  payment_status?: 'pending' | 'paid';
  start_date?: string | null;
  end_date?: string | null;
  user_note?: string;
}

interface TargetTierForm {
  threshold_tons: string;
  rate_per_kg: string;
}

function localDateInput(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function lastDayOfMonth(monthValue: string) {
  const [year, month] = monthValue.slice(0, 7).split('-').map(Number);
  if (!year || !month) return '';
  return new Date(Date.UTC(year, month, 0)).toISOString().slice(0, 10);
}

function referenceId(reference: any): string | null {
  if (typeof reference === 'string') return reference;
  return reference?.id || reference?._id?.toString() || null;
}

function getTargetPeriod(target: SupplierTargetWithSupplier) {
  const month = (target.period_month || '').slice(0, 7);
  const monthStart = month ? `${month}-01` : '';
  return {
    start: target.start_date?.slice(0, 10) || monthStart,
    end: target.end_date?.slice(0, 10) || lastDayOfMonth(month),
  };
}

function defaultTiersForItem(itemName: string | undefined): TargetTierForm[] {
  const name = (itemName || '').toLowerCase();
  const thresholds = name.includes('fitting')
    ? [10, 20, 30, 40, 50, 60]
    : name.includes('cable')
      ? [5, 10, 15, 20, 25, 30, 35, 40]
      : [];

  return thresholds.map((threshold, index) => ({
    threshold_tons: String(threshold),
    rate_per_kg: String((index + 1) * 10),
  }));
}

function defaultTargetItemPrice(item: ScrapItem | undefined) {
  const name = (item?.name || '').toLowerCase();
  if (name.includes('fitting')) return 750;
  if (name.includes('bus')) return 550;
  return Number(item?.price_per_kg) || 0;
}

function rateForWeight(weightKg: number, tiers: Array<{ threshold_kg: number; rate_per_kg: number }>) {
  const matchingTiers = tiers
    .filter((tier) => tier.threshold_kg <= weightKg)
    .sort((a, b) => a.threshold_kg - b.threshold_kg);
  return matchingTiers.length ? matchingTiers[matchingTiers.length - 1].rate_per_kg : 0;
}

interface TargetsPageProps {
  onOpenLoad?: (transactionId: string) => void;
}

export function TargetsPage({ onOpenLoad }: TargetsPageProps = {}) {
  const { profile } = useAuth();
  const canCreate = hasPermission(profile, 'targets', 'create');
  const canEdit = hasPermission(profile, 'targets', 'edit');
  const canDelete = hasPermission(profile, 'targets', 'delete');
  const [targets, setTargets] = useState<SupplierTargetWithSupplier[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [scrapItems, setScrapItems] = useState<ScrapItem[]>([]);
  const [supplierItemPrices, setSupplierItemPrices] = useState<SupplierItemPrice[]>([]);
  const [loadItems, setLoadItems] = useState<ContributingLoadItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<SupplierTargetWithSupplier | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [expandedLoads, setExpandedLoads] = useState<Record<string, boolean>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [priceModalOpen, setPriceModalOpen] = useState(false);
  const [editingPrice, setEditingPrice] = useState<SupplierItemPrice | null>(null);
  const [priceDeleteId, setPriceDeleteId] = useState<string | null>(null);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [savingPrice, setSavingPrice] = useState(false);
  const [priceForm, setPriceForm] = useState({
    supplier_id: '',
    scrap_item_id: '',
    price_per_kg: '',
    effective_from: '',
    effective_to: '',
  });

  const [form, setForm] = useState({
    supplier_id: '',
    scrap_item_ids: [] as string[],
    target_price: '',
    item_price: '',
    target_tiers: [] as TargetTierForm[],
    one_to_one_enabled: false,
    paired_scrap_item_id: '',
    matched_price: '750',
    unmatched_price: '700',
    start_date: '',
    end_date: '',
    payment_status: 'pending' as 'pending' | 'paid',
    notes: '',
  });
  const [saveError, setSaveError] = useState<string | null>(null);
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

    const supplierReference = t.supplier_id || t.suppliers;
    const scrapItemReference = t.scrap_item_id || t.scrap_items;
    const supplierId = referenceId(supplierReference);
    const scrapItemId = referenceId(scrapItemReference) || meta.scrap_item_id || null;
    const targetPrice = t.target_price != null ? Number(t.target_price) : (meta.target_price != null ? Number(meta.target_price) : 0);
    const itemPrice = t.item_price != null
      ? Number(t.item_price)
      : meta.item_price != null ? Number(meta.item_price) : undefined;
    const targetTiers = Array.isArray(t.target_tiers) ? t.target_tiers : (meta.target_tiers || []);
    const rawCondition = t.one_to_one_condition || meta.one_to_one_condition || { enabled: false };
    const oneToOneCondition = {
      ...rawCondition,
      paired_scrap_item_id: referenceId(rawCondition.paired_scrap_item_id),
    };
    const paymentStatus = (t.payment_status || meta.payment_status || 'pending') as 'pending' | 'paid';
    const startDate = t.start_date || meta.start_date || null;
    const endDate = t.end_date || meta.end_date || null;

    return {
      ...t,
      supplier_id: supplierId || t.supplier_id,
      suppliers: t.suppliers || (typeof supplierReference === 'object' ? supplierReference : undefined),
      scrap_item_id: scrapItemId,
      scrap_item_ids: Array.isArray(t.scrap_item_ids) && t.scrap_item_ids.length
        ? t.scrap_item_ids.map(referenceId).filter((id: string | null): id is string => !!id)
        : meta.scrap_item_ids || (scrapItemId ? [scrapItemId] : []),
      scrap_items: t.scrap_items || (typeof scrapItemReference === 'object' ? scrapItemReference : undefined),
      target_price: targetPrice,
      item_price: itemPrice,
      target_tiers: targetTiers,
      one_to_one_condition: oneToOneCondition,
      payment_status: paymentStatus,
      start_date: startDate,
      end_date: endDate,
      notes: cleanNotes,
    };
  }

  async function load() {
    setLoading(true);
    const [tRes, sRes, siRes, txRes, priceRes] = await Promise.all([
      supabase.from('supplier_targets').select('*, suppliers(name)').order('period_month', { ascending: false }),
      supabase.from('suppliers').select('*').order('name'),
      supabase.from('scrap_items').select('*').order('name'),
      supabase.from('transactions').select('*, suppliers(name), transaction_items(*)'),
      supabase.from('supplier_item_prices').select('*'),
    ]);

    const requestError = [tRes.error, sRes.error, siRes.error, txRes.error, priceRes.error].find(Boolean);
    setLoadError(requestError?.message || null);

    const rawTargets = (tRes.data ?? []) as any[];
    const parsedTargets = rawTargets.map(parseTarget);
    const rawTransactions = (txRes.data ?? []) as any[];
    const transactionItems = rawTransactions.flatMap((transaction) => {
      const supplierRef = transaction.supplier_id ?? transaction.suppliers;
      const supplierId = typeof supplierRef === 'string'
        ? supplierRef
        : supplierRef?.id || supplierRef?._id?.toString() || '';

      return (transaction.transaction_items ?? []).map((item: any) => ({
        scrap_item_id: typeof item.scrap_item_id === 'string'
          ? item.scrap_item_id
          : item.scrap_item_id?.id || item.scrap_item_id?._id?.toString() || '',
        supplier_weight: Number(item.supplier_weight) || 0,
        final_weight: Number(item.final_weight) || 0,
        supplier_item_price_rate: item.supplier_item_price_rate == null
          ? item.supplier_price_band_rate == null ? null : Number(item.supplier_price_band_rate)
          : Number(item.supplier_item_price_rate),
        transactions: {
          id: transaction.id,
          transaction_number: transaction.transaction_number,
          supplier_id: supplierId,
          request_date: transaction.request_date,
          status: transaction.status,
        },
      }));
    });

    setTargets(parsedTargets);
    setSuppliers((sRes.data ?? []) as Supplier[]);
    setScrapItems((siRes.data ?? []) as ScrapItem[]);
    setSupplierItemPrices((priceRes.data ?? []) as SupplierItemPrice[]);
    setLoadItems(transactionItems as ContributingLoadItem[]);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  function openAddPriceSchedule() {
    if (!canCreate) return;
    setEditingPrice(null);
    setPriceError(null);
    setPriceForm({
      supplier_id: suppliers[0]?.id || '',
      scrap_item_id: scrapItems[0]?.id || '',
      price_per_kg: '',
      effective_from: localDateInput(new Date()),
      effective_to: '',
    });
    setPriceModalOpen(true);
  }

  function openEditPriceSchedule(price: SupplierItemPrice) {
    if (!canEdit) return;
    setEditingPrice(price);
    setPriceError(null);
    setPriceForm({
      supplier_id: price.supplier_id,
      scrap_item_id: price.scrap_item_id,
      price_per_kg: String(price.price_per_kg),
      effective_from: price.effective_from.slice(0, 10),
      effective_to: price.effective_to?.slice(0, 10) || '',
    });
    setPriceModalOpen(true);
  }

  async function handleSavePriceSchedule() {
    if (editingPrice ? !canEdit : !canCreate) return;
    if (!priceForm.supplier_id || !priceForm.scrap_item_id) {
      setPriceError('Choose both a supplier and a scrap item.');
      return;
    }

    const pricePerKg = Number(priceForm.price_per_kg);
    if (!priceForm.price_per_kg.trim() || !Number.isFinite(pricePerKg) || pricePerKg < 0) {
      setPriceError('Enter a valid non-negative price per kg.');
      return;
    }
    if (!priceForm.effective_from || (priceForm.effective_to && priceForm.effective_to < priceForm.effective_from)) {
      setPriceError('Enter a valid start date and an end date on or after it.');
      return;
    }
    const overlaps = supplierItemPrices.some((price) => price.supplier_id === priceForm.supplier_id
      && price.scrap_item_id === priceForm.scrap_item_id
      && price.id !== editingPrice?.id
      && priceForm.effective_from <= (price.effective_to?.slice(0, 10) || '9999-12-31')
      && price.effective_from <= (priceForm.effective_to || '9999-12-31'));
    if (overlaps) {
      setPriceError('This date range overlaps another price period for the same supplier and item.');
      return;
    }

    setSavingPrice(true);
    setPriceError(null);
    const payload = {
      supplier_id: priceForm.supplier_id,
      scrap_item_id: priceForm.scrap_item_id,
      price_per_kg: pricePerKg,
      effective_from: priceForm.effective_from,
      effective_to: priceForm.effective_to || null,
    };
    const result = editingPrice
      ? await supabase.from('supplier_item_prices').update(payload).eq('id', editingPrice.id)
      : await supabase.from('supplier_item_prices').insert(payload);
    if (result.error) {
      setPriceError(result.error.message || 'Could not save this supplier price period.');
      setSavingPrice(false);
      return;
    }
    setPriceModalOpen(false);
    setSavingPrice(false);
    await load();
  }

  async function handleDeletePriceSchedule() {
    if (!priceDeleteId || !canDelete) return;
    const { error } = await supabase.from('supplier_item_prices').delete().eq('id', priceDeleteId);
    if (error) {
      setLoadError(error.message || 'The supplier price schedule could not be deleted.');
      setPriceDeleteId(null);
      return;
    }
    setPriceDeleteId(null);
    await load();
  }

  // Compute progress and contributing loads per target
  const targetCalculations = useMemo(() => {
    const map: Record<string, {
      achieved: number;
      pct: number;
      isReached: boolean;
      qualified: boolean;
      appliedRate: number;
      appliedItemPrice: number;
      priceBonusAmount: number;
      pairedAchieved: number;
      ratioMatched: boolean | null;
      payoutAmount: number;
      projectedPayout: number;
      contributingLoads: Array<{
        transactionId: string;
        loadNumber: string;
        date: string;
        weight: number;
        status: string;
      }>;
    }> = {};

    targets.forEach((t) => {
      const period = getTargetPeriod(t);
      const supplierId = t.supplier_id;
      const targetPrice = Number(t.target_price) || 0;
      const targetItemIds = t.scrap_item_ids?.length
        ? t.scrap_item_ids
        : t.scrap_item_id ? [t.scrap_item_id] : scrapItems.map((item) => item.id);
      const itemName = targetItemIds.length === 1
        ? scrapItems.find((item) => item.id === targetItemIds[0])?.name
        : undefined;
      const savedTiers = t.target_tiers?.length ? t.target_tiers : defaultTiersForItem(itemName).map((tier) => ({
        threshold_kg: Number(tier.threshold_tons) * 1000,
        rate_per_kg: Number(tier.rate_per_kg),
      }));
      const tiers = savedTiers.map((tier) => ({
        threshold_kg: Number(tier.threshold_kg),
        rate_per_kg: Number(tier.rate_per_kg),
      }));
      const targetKg = tiers.length
        ? Math.max(...tiers.map((tier) => tier.threshold_kg))
        : Number(t.target_kg) || 0;
      const condition = t.one_to_one_condition;

      // Find all matching loads in this period for this supplier and scrap item
      const matchedLoadsByTransaction = new Map<string, {
        transactionId: string;
        loadNumber: string;
        date: string;
        weight: number;
        status: string;
      }>();

      let achievedKg = 0;
      let pairedAchieved = 0;
      let priceBonusAmount = 0;

      loadItems.forEach((li) => {
        const tx = li.transactions;
        if (!tx || (tx.status !== 'finalizing' && tx.status !== 'completed')) return;
        if (tx.supplier_id !== supplierId) return;

        const txDate = (tx.request_date || '').slice(0, 10);
        if (!txDate || txDate < period.start || txDate > period.end) return;

        const effectiveWeight = Number(li.final_weight) > 0 ? Number(li.final_weight) : Number(li.supplier_weight) || 0;
        if (targetItemIds.includes(li.scrap_item_id)) {
          achievedKg += effectiveWeight;
          const savedRate = li.supplier_item_price_rate ?? li.supplier_price_band_rate;
          const itemRate = savedRate == null
            ? getSupplierItemRate(supplierItemPrices, supplierId, li.scrap_item_id, txDate)
            : Number(savedRate);
          if (itemRate !== undefined) priceBonusAmount += effectiveWeight * itemRate;
          const existingLoad = matchedLoadsByTransaction.get(tx.id);
          if (existingLoad) {
            existingLoad.weight += effectiveWeight;
          } else {
            matchedLoadsByTransaction.set(tx.id, {
              transactionId: tx.id,
              loadNumber: tx.transaction_number,
              date: tx.request_date,
              weight: effectiveWeight,
              status: tx.status,
            });
          }
        }
        if (condition?.enabled && li.scrap_item_id === condition.paired_scrap_item_id) {
          pairedAchieved += effectiveWeight;
        }
      });

      const pct = targetKg > 0 ? Math.min(100, (achievedKg / targetKg) * 100) : 0;
      const isReached = targetKg > 0 && achievedKg >= targetKg;
      const appliedRate = targetPrice > 0 ? targetPrice : rateForWeight(achievedKg, tiers);
      const minimumTierKg = tiers.length
        ? Math.min(...tiers.map((tier) => tier.threshold_kg))
        : targetPrice > 0 && targetKg > 0 ? targetKg : Infinity;
      const qualified = achievedKg >= minimumTierKg && appliedRate > 0;
      const ratioMatched = condition?.enabled
        ? achievedKg > 0 && Math.abs(achievedKg - pairedAchieved) <= 0.001
        : null;
      const appliedItemPrice = condition?.enabled
        ? Number(ratioMatched ? condition.matched_price : condition.unmatched_price) || 0
        : Number(t.item_price) || 0;
      const payoutAmount = qualified ? achievedKg * appliedRate + priceBonusAmount : 0;
      const projectedRate = targetPrice > 0 ? targetPrice : rateForWeight(targetKg, tiers);
      const projectedPayout = targetKg * projectedRate;

      map[t.id] = {
        achieved: achievedKg,
        pct,
        isReached,
        qualified,
        appliedRate,
        appliedItemPrice,
        priceBonusAmount,
        pairedAchieved,
        ratioMatched,
        payoutAmount,
        projectedPayout,
        contributingLoads: Array.from(matchedLoadsByTransaction.values()),
      };
    });

    return map;
  }, [targets, loadItems, scrapItems, supplierItemPrices]);

  function openAdd() {
    if (!canCreate) return;
    setEditing(null);
    const now = new Date();
    const monthStart = localDateInput(new Date(now.getFullYear(), now.getMonth(), 1));
    const monthEnd = localDateInput(new Date(now.getFullYear(), now.getMonth() + 1, 0));
    const selectedItem = scrapItems[0];
    setSaveError(null);
    setForm({
      supplier_id: '',
      scrap_item_ids: scrapItems[0]?.id ? [scrapItems[0].id] : [],
      target_price: '',
      item_price: String(defaultTargetItemPrice(selectedItem) || ''),
      target_tiers: defaultTiersForItem(selectedItem?.name),
      one_to_one_enabled: false,
      paired_scrap_item_id: '',
      matched_price: '750',
      unmatched_price: '700',
      start_date: monthStart,
      end_date: monthEnd,
      payment_status: 'pending',
      notes: '',
    });
    setModalOpen(true);
  }

  function openEdit(t: SupplierTargetWithSupplier) {
    if (!canEdit) return;
    setEditing(t);
    const period = getTargetPeriod(t);
    const selectedItemIds = t.scrap_item_ids?.length
      ? t.scrap_item_ids
      : t.scrap_item_id ? [t.scrap_item_id] : [];
    const selectedItem = scrapItems.find((item) => item.id === selectedItemIds[0]);
    const condition = t.one_to_one_condition;
    const targetTiers = t.target_tiers?.length
      ? t.target_tiers.map((tier) => ({
        threshold_tons: String(Number(tier.threshold_kg) / 1000),
        rate_per_kg: String(tier.rate_per_kg),
      }))
      : defaultTiersForItem(selectedItem?.name);
    setSaveError(null);
    setForm({
      supplier_id: t.supplier_id,
      scrap_item_ids: selectedItemIds,
      target_price: t.target_price ? String(t.target_price) : '',
      item_price: String(t.item_price ?? defaultTargetItemPrice(selectedItem)),
      target_tiers: targetTiers,
      one_to_one_enabled: condition?.enabled || false,
      paired_scrap_item_id: condition?.paired_scrap_item_id || '',
      matched_price: String(condition?.matched_price ?? 750),
      unmatched_price: String(condition?.unmatched_price ?? 700),
      start_date: period.start,
      end_date: period.end,
      payment_status: t.payment_status || 'pending',
      notes: t.notes ?? '',
    });
    setModalOpen(true);
  }

  function toggleTargetItem(itemId: string) {
    setForm((current) => {
      const nextItemIds = current.scrap_item_ids.includes(itemId)
        ? current.scrap_item_ids.filter((id) => id !== itemId)
        : [...current.scrap_item_ids, itemId];
      return {
        ...current,
        scrap_item_ids: nextItemIds,
        item_price: current.scrap_item_ids.length
          ? current.item_price
          : String(defaultTargetItemPrice(scrapItems.find((item) => item.id === itemId)) || ''),
        target_tiers: nextItemIds.length === 1
          ? defaultTiersForItem(scrapItems.find((item) => item.id === nextItemIds[0])?.name)
          : [],
      };
    });
  }

  async function handleSave() {
    if (editing ? !canEdit : !canCreate) return;
    if (form.scrap_item_ids.length === 0) {
      setSaveError('Select at least one scrap item for the target.');
      return;
    }
    if (!form.start_date || !form.end_date || form.start_date > form.end_date) {
      setSaveError('Choose a valid date range. The start date must be on or before the end date.');
      return;
    }
    const targetTiers = form.target_tiers.map((tier) => ({
      threshold_kg: Number(tier.threshold_tons) * 1000,
      rate_per_kg: Number(tier.rate_per_kg),
    }));
    if (form.target_tiers.some((tier) => !tier.threshold_tons.trim() || !tier.rate_per_kg.trim()) || targetTiers.some((tier) => !Number.isFinite(tier.threshold_kg) || tier.threshold_kg <= 0 || !Number.isFinite(tier.rate_per_kg) || tier.rate_per_kg < 0)) {
      setSaveError('Each tier needs a positive ton threshold and a non-negative rate.');
      return;
    }
    targetTiers.sort((a, b) => a.threshold_kg - b.threshold_kg);
    if (new Set(targetTiers.map((tier) => tier.threshold_kg)).size !== targetTiers.length) {
      setSaveError('Each tier must have a unique ton threshold.');
      return;
    }
    if (form.one_to_one_enabled && (!form.paired_scrap_item_id || form.scrap_item_ids.includes(form.paired_scrap_item_id))) {
      setSaveError('Choose a different scrap item to compare for the 1:1 condition.');
      return;
    }
    const periodDate = `${form.start_date.slice(0, 7)}-01`;
    const targetPrice = parseFloat(form.target_price) || 0;
    const itemPrice = parseFloat(form.item_price) || 0;
    const matchedPrice = parseFloat(form.matched_price) || 0;
    const unmatchedPrice = parseFloat(form.unmatched_price) || 0;
    if (targetPrice < 0 || itemPrice < 0 || matchedPrice < 0 || unmatchedPrice < 0) {
      setSaveError('Prices and rates cannot be negative.');
      return;
    }
    setSaveError(null);
    setSaving(true);
    const targetKg = targetTiers.length ? targetTiers[targetTiers.length - 1].threshold_kg : 0;
    const oneToOneCondition = {
      enabled: form.one_to_one_enabled,
      paired_scrap_item_id: form.one_to_one_enabled ? form.paired_scrap_item_id : null,
      matched_price: matchedPrice,
      unmatched_price: unmatchedPrice,
    };
    const targetMeta: TargetMeta = {
      scrap_item_id: form.scrap_item_ids.length === 1 ? form.scrap_item_ids[0] : null,
      scrap_item_ids: form.scrap_item_ids,
      target_price: targetPrice,
      item_price: itemPrice,
      target_tiers: targetTiers,
      one_to_one_condition: oneToOneCondition,
      payment_status: form.payment_status,
      start_date: form.start_date,
      end_date: form.end_date,
      user_note: form.notes || '',
    };

    const nativePayload: Record<string, any> = {
      supplier_id: form.supplier_id,
      scrap_item_id: form.scrap_item_ids.length === 1 ? form.scrap_item_ids[0] : null,
      scrap_item_ids: form.scrap_item_ids,
      target_kg: targetKg,
      target_tiers: targetTiers,
      target_price: targetPrice,
      item_price: itemPrice,
      one_to_one_condition: oneToOneCondition,
      period_month: periodDate,
      start_date: form.start_date,
      end_date: form.end_date,
      payment_status: form.payment_status,
      notes: `__TARGET_META__:${JSON.stringify(targetMeta)}`,
    };

    let result: { error: { message?: string } | null };
    if (editing) {
      result = await supabase.from('supplier_targets').update(nativePayload).eq('id', editing.id);
    } else {
      result = await supabase.from('supplier_targets').insert(nativePayload);
    }

    if (result.error?.message?.includes('column')) {
      const fallbackPayload = {
        supplier_id: form.supplier_id,
        target_kg: targetKg,
        period_month: periodDate,
        notes: `__TARGET_META__:${JSON.stringify(targetMeta)}`,
      };

      result = editing
        ? await supabase.from('supplier_targets').update(fallbackPayload).eq('id', editing.id)
        : await supabase.from('supplier_targets').insert(fallbackPayload);
    }

    if (result.error) {
      console.error('Failed to save supplier target:', result.error);
      setSaveError(result.error.message || 'The target could not be saved.');
      setSaving(false);
      return;
    }

    setSaving(false);
    setModalOpen(false);
    await load();
  }

  function updateTier(index: number, field: keyof TargetTierForm, value: string) {
    setForm((current) => ({
      ...current,
      target_tiers: current.target_tiers.map((tier, tierIndex) => tierIndex === index ? { ...tier, [field]: value } : tier),
    }));
  }

  function addTier() {
    setForm((current) => ({
      ...current,
      target_tiers: [...current.target_tiers, { threshold_tons: '', rate_per_kg: '' }],
    }));
  }

  function removeTier(index: number) {
    setForm((current) => ({
      ...current,
      target_tiers: current.target_tiers.filter((_, tierIndex) => tierIndex !== index),
    }));
  }

  async function togglePaymentStatus(t: SupplierTargetWithSupplier) {
    if (!canEdit) return;
    const nextStatus = t.payment_status === 'paid' ? 'pending' : 'paid';
    let result = await supabase.from('supplier_targets').update({ payment_status: nextStatus }).eq('id', t.id);
    if (result.error?.message?.includes('column')) {
      const meta: TargetMeta = {
        scrap_item_id: t.scrap_item_id,
        scrap_item_ids: t.scrap_item_ids,
        target_price: t.target_price,
        item_price: t.item_price,
        target_tiers: t.target_tiers,
        one_to_one_condition: t.one_to_one_condition,
        payment_status: nextStatus,
        start_date: t.start_date,
        end_date: t.end_date,
        user_note: t.notes || '',
      };
      result = await supabase.from('supplier_targets').update({
        notes: `__TARGET_META__:${JSON.stringify(meta)}`,
      }).eq('id', t.id);
    }
    if (result.error) {
      setLoadError(result.error.message || 'The payment status could not be updated.');
      return;
    }
    await load();
  }

  async function handleDelete() {
    if (!deleteId || !canDelete) return;
    const { error } = await supabase.from('supplier_targets').delete().eq('id', deleteId);
    if (error) {
      setLoadError(error.message || 'The target could not be deleted.');
      return;
    }
    setDeleteId(null);
    await load();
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
            Set and track performance targets across one or more scrap items. Deliveries track by Load Number with automated target payouts.
          </p>
        </div>
        {canCreate && <Button onClick={openAdd}><Plus size={18} /> Set Target</Button>}
      </div>

      {loadError && <p className="text-sm text-red-600" role="alert">{loadError}</p>}

      <Card className="p-5">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <h3 className="font-bold text-slate-900">Supplier Item Prices</h3>
            <p className="mt-1 text-sm text-slate-500">
              Set a per-kg price for each supplier and item over an effective date range. The load date selects the rate; it is saved with each load and also adds to a qualified target payout.
            </p>
          </div>
          {canCreate && <Button size="sm" onClick={openAddPriceSchedule}><Plus size={16} /> Add Price Period</Button>}
        </div>
        {supplierItemPrices.length === 0 ? (
          <p className="mt-4 rounded-lg bg-slate-50 p-3 text-sm text-slate-500">
            No supplier-specific prices yet. Loads continue using the item’s standard price until a dated price is configured.
          </p>
        ) : (
          <div className="mt-4 divide-y divide-slate-100">
            {[...supplierItemPrices].sort((a, b) => b.effective_from.localeCompare(a.effective_from)).map((price) => {
              const supplierName = suppliers.find((supplier) => supplier.id === price.supplier_id)?.name || 'Unknown supplier';
              const itemName = scrapItems.find((item) => item.id === price.scrap_item_id)?.name || 'Unknown item';
              return (
                <div key={price.id} className="flex flex-col gap-2 py-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <p className="text-sm font-semibold text-slate-800">{supplierName} · {itemName}</p>
                    <p className="text-xs text-slate-500">
                      {formatCurrency(Number(price.price_per_kg))}/kg · {price.effective_from.slice(0, 10)} to {price.effective_to?.slice(0, 10) || 'ongoing'}
                    </p>
                  </div>
                  {(canEdit || canDelete) && (
                    <div className="flex shrink-0 items-center gap-1">
                      {canEdit && <button type="button" onClick={() => openEditPriceSchedule(price)} className="rounded-lg p-2 text-slate-400 hover:bg-slate-100 hover:text-slate-700" aria-label={`Edit ${supplierName} ${itemName} prices`}><Pencil size={15} /></button>}
                      {canDelete && <button type="button" onClick={() => setPriceDeleteId(price.id)} className="rounded-lg p-2 text-slate-400 hover:bg-red-50 hover:text-red-600" aria-label={`Delete ${supplierName} ${itemName} prices`}><Trash2 size={15} /></button>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </Card>

      {targets.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Target size={40} />}
            title="No supplier targets set"
            description="Set date-range targets for suppliers using one or more scrap items (e.g. Profile + Cable) with target payout rates"
            action={canCreate ? <Button onClick={openAdd}><Plus size={18} /> Set Target</Button> : undefined}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-5">
          {targets.map((t) => {
            const calcs = targetCalculations[t.id] || {
              achieved: 0,
              pct: 0,
              isReached: false,
              qualified: false,
              appliedRate: 0,
              appliedItemPrice: Number(t.item_price) || 0,
              priceBonusAmount: 0,
              pairedAchieved: 0,
              ratioMatched: null,
              payoutAmount: 0,
              projectedPayout: 0,
              contributingLoads: [],
            };
            const targetItemIds = t.scrap_item_ids?.length
              ? t.scrap_item_ids
              : t.scrap_item_id ? [t.scrap_item_id] : [];
            const targetItems = targetItemIds
              .map((id) => scrapItems.find((si) => si.id === id))
              .filter((targetItem): targetItem is ScrapItem => !!targetItem);
            const itemLabel = targetItems.length
              ? targetItems.map((targetItem) => targetItem.name).join(' + ')
              : 'All Items';
            const item = targetItems.length === 1 ? targetItems[0] : undefined;
            const condition = t.one_to_one_condition;
            const tierSchedule = t.target_tiers?.length
              ? t.target_tiers
              : defaultTiersForItem(item?.name).map((tier) => ({
                threshold_kg: Number(tier.threshold_tons) * 1000,
                rate_per_kg: Number(tier.rate_per_kg),
              }));
            const period = getTargetPeriod(t);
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
                            {itemLabel}
                          </span>
                          <span className="text-xs text-slate-400">
                            {formatDate(period.start)} to {formatDate(period.end)}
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
                      <span className="font-bold text-slate-900">{tierSchedule.length ? formatWeight(Number(t.target_kg)) : 'No Target'}</span>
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
                      <span>Item Price</span>
                      <span className="font-bold text-white">
                        {formatCurrency(calcs.appliedItemPrice)} / kg
                        {condition?.enabled && (
                          <span className="ml-2 text-slate-300">
                            ({calcs.ratioMatched ? '1:1 matched' : '1:1 not met'})
                          </span>
                        )}
                      </span>
                    </div>
                    <div className="flex items-center justify-between text-xs text-slate-300">
                      <span>{t.target_price ? 'Management Rate Override' : 'Current Tier Rate'}</span>
                      <span className="font-bold text-white">
                        {calcs.appliedRate > 0
                          ? `${formatCurrency(calcs.appliedRate)} / kg`
                          : 'No target tier reached'}
                      </span>
                    </div>
                    {calcs.qualified && calcs.priceBonusAmount > 0 && (
                      <div className="flex items-center justify-between text-xs text-slate-300">
                        <span>Supplier/item band bonus</span>
                        <span className="font-bold text-white">{formatCurrency(calcs.priceBonusAmount)}</span>
                      </div>
                    )}

                    <div className="flex items-center justify-between pt-2 border-t border-slate-700">
                      <div>
                        <p className="text-xs text-slate-400">
                          {calcs.qualified
                            ? calcs.isReached ? 'Target Payment Earned' : 'Current Tier Payout'
                            : 'Projected Payout at Target'}
                        </p>
                        <p className={`text-base font-extrabold ${calcs.qualified ? 'text-emerald-400' : 'text-slate-300'}`}>
                          {formatCurrency(calcs.qualified ? calcs.payoutAmount : calcs.projectedPayout)}
                        </p>
                        {calcs.qualified && (
                          <p className="text-xs text-slate-400 mt-1">
                            {formatWeight(calcs.achieved)} x {formatCurrency(calcs.appliedRate)} / kg
                            {calcs.priceBonusAmount > 0 && ` + ${formatCurrency(calcs.priceBonusAmount)} supplier/item band bonus`}
                          </p>
                        )}
                      </div>

                      {calcs.qualified && (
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
                    {condition?.enabled && (
                      <p className="text-xs text-slate-300">
                        1:1 check: {formatWeight(calcs.achieved)} {itemLabel} / {formatWeight(calcs.pairedAchieved)} {scrapItems.find((si) => si.id === condition.paired_scrap_item_id)?.name || 'paired item'}
                      </p>
                    )}
                    {tierSchedule.length > 0 && (
                      <p className="text-xs text-slate-300 border-t border-slate-700 pt-2">
                        Tiers: {tierSchedule.map((tier) => `${Number(tier.threshold_kg) / 1000}t = LKR ${tier.rate_per_kg}/kg`).join(' · ')}
                      </p>
                    )}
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
                                <button
                                  type="button"
                                  onClick={() => onOpenLoad?.(cl.transactionId)}
                                  className="font-semibold text-blue-700 hover:text-blue-900 hover:underline"
                                  title="Open collection load details"
                                >
                                  Load #{cl.loadNumber}
                                </button>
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

      <Modal
        open={priceModalOpen}
        onClose={() => setPriceModalOpen(false)}
        title={editingPrice ? 'Edit Supplier Item Price Period' : 'Add Supplier Item Price'}
        subtitle="The price applies to loads whose load date falls within the selected period."
        footer={
          <>
            <Button variant="outline" onClick={() => setPriceModalOpen(false)}>Cancel</Button>
            <Button onClick={handleSavePriceSchedule} disabled={savingPrice || !priceForm.supplier_id || !priceForm.scrap_item_id}>
              {savingPrice ? <Spinner size={18} /> : 'Save Price'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <Field label="Supplier">
              <Select value={priceForm.supplier_id} onChange={(event) => setPriceForm({ ...priceForm, supplier_id: event.target.value })}>
                <option value="">Select supplier</option>
                {suppliers.map((supplier) => <option key={supplier.id} value={supplier.id}>{supplier.name}</option>)}
              </Select>
            </Field>
            <Field label="Scrap Item">
              <Select value={priceForm.scrap_item_id} onChange={(event) => setPriceForm({ ...priceForm, scrap_item_id: event.target.value })}>
                <option value="">Select scrap item</option>
                {scrapItems.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <Field label="Price (LKR/kg)">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={priceForm.price_per_kg}
                onChange={(event) => setPriceForm({ ...priceForm, price_per_kg: event.target.value })}
                placeholder="e.g. 950"
              />
            </Field>
            <Field label="Effective from">
              <Input
                type="date"
                value={priceForm.effective_from}
                onChange={(event) => setPriceForm({ ...priceForm, effective_from: event.target.value })}
              />
            </Field>
            <Field label="Effective to (optional)">
              <Input
                type="date"
                min={priceForm.effective_from}
                value={priceForm.effective_to}
                onChange={(event) => setPriceForm({ ...priceForm, effective_to: event.target.value })}
              />
            </Field>
          </div>
          {priceError && <p className="text-sm text-red-600" role="alert">{priceError}</p>}
        </div>
      </Modal>

      {/* Target Modal */}
      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Supplier Target' : 'Set Supplier Target'}
        subtitle="Configure selected items and rates. Only qualifying loads dated within this range count toward progress."
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            {(editing ? canEdit : canCreate) && <Button onClick={handleSave} disabled={saving || !form.supplier_id || form.scrap_item_ids.length === 0 || !form.start_date || !form.end_date || form.start_date > form.end_date || (form.one_to_one_enabled && !form.paired_scrap_item_id)}>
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

          <Field label="Scrap Items" hint="Select one or more items; their delivered weights will be combined toward this target.">
            <div className="max-h-40 space-y-2 overflow-y-auto rounded-lg border border-slate-300 p-3">
              {scrapItems.map((si) => (
                <label key={si.id} className="flex items-center gap-2 text-sm text-slate-700">
                  <input
                    type="checkbox"
                    checked={form.scrap_item_ids.includes(si.id)}
                    onChange={() => toggleTargetItem(si.id)}
                  />
                  <span>{si.name}</span>
                  <span className="ml-auto text-xs text-slate-400">{formatCurrency(Number(si.price_per_kg))}/kg</span>
                </label>
              ))}
            </div>
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Item Price (LKR/kg)" hint="Regular item price, before any optional 1:1 adjustment.">
              <Input type="number" min="0" step="0.01" value={form.item_price} onChange={(e) => setForm({ ...form, item_price: e.target.value })} placeholder="e.g. 750" />
            </Field>

            <Field label="Management Rate Override (LKR/kg)" hint="Leave blank to use the tier schedule. For example, 25,000 kg at LKR 25/kg pays LKR 625,000.">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.target_price}
                onChange={(e) => setForm({ ...form, target_price: e.target.value })}
                placeholder="Blank = automatic tier rate"
              />
            </Field>
          </div>

          <section className="space-y-2 border-t border-slate-200 pt-4">
            <div className="flex items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-semibold text-slate-800">Target Tiers</h3>
                <p className="text-xs text-slate-500">Highest achieved ton threshold sets the rate for all delivered kg.</p>
              </div>
              <Button type="button" size="sm" variant="outline" onClick={addTier}><Plus size={14} /> Add Tier</Button>
            </div>
            {form.target_tiers.length === 0 ? (
              <p className="rounded-lg bg-slate-50 p-3 text-sm text-slate-500">No target configured for the selected items.</p>
            ) : (
              <div className="space-y-2">
                {form.target_tiers.map((tier, index) => (
                  <div key={index} className="grid grid-cols-[1fr_1fr_auto] items-end gap-2">
                    <Field label={index === 0 ? 'Target (tonnes)' : `Tier ${index + 1} (tonnes)`}>
                      <Input type="number" min="0.001" step="0.001" value={tier.threshold_tons} onChange={(e) => updateTier(index, 'threshold_tons', e.target.value)} placeholder="e.g. 10" />
                    </Field>
                    <Field label={index === 0 ? 'Rate (LKR/kg)' : 'Rate (LKR/kg)'}>
                      <Input type="number" min="0" step="0.01" value={tier.rate_per_kg} onChange={(e) => updateTier(index, 'rate_per_kg', e.target.value)} placeholder="e.g. 10" />
                    </Field>
                    <button type="button" onClick={() => removeTier(index)} aria-label={`Remove tier ${index + 1}`} className="mb-1 p-2 text-slate-400 hover:bg-red-50 hover:text-red-600 rounded-md"><Trash2 size={16} /></button>
                  </div>
                ))}
              </div>
            )}
          </section>

          <section className="space-y-3 border-t border-slate-200 pt-4">
            <label className="flex items-center gap-2 text-sm font-medium text-slate-800">
              <input type="checkbox" checked={form.one_to_one_enabled} onChange={(e) => setForm({ ...form, one_to_one_enabled: e.target.checked })} />
              Apply optional 1:1 item-price rule
            </label>
            {form.one_to_one_enabled && (
              <>
                <p className="text-xs text-slate-500">Compares completed kg for both items in this target period. Exact equality applies the matched price; otherwise the alternate price applies.</p>
                <Field label="Paired Item">
                  <Select value={form.paired_scrap_item_id} onChange={(e) => setForm({ ...form, paired_scrap_item_id: e.target.value })}>
                    <option value="">Select paired item</option>
                    {scrapItems.filter((si) => !form.scrap_item_ids.includes(si.id)).map((si) => <option key={si.id} value={si.id}>{si.name}</option>)}
                  </Select>
                </Field>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <Field label="Price when 1:1 matches (LKR/kg)">
                    <Input type="number" min="0" step="0.01" value={form.matched_price} onChange={(e) => setForm({ ...form, matched_price: e.target.value })} />
                  </Field>
                  <Field label="Price otherwise (LKR/kg)">
                    <Input type="number" min="0" step="0.01" value={form.unmatched_price} onChange={(e) => setForm({ ...form, unmatched_price: e.target.value })} />
                  </Field>
                </div>
              </>
            )}
          </section>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Start Date">
              <Input type="date" value={form.start_date} onChange={(e) => setForm({ ...form, start_date: e.target.value })} required />
            </Field>

            <Field label="End Date">
              <Input type="date" value={form.end_date} onChange={(e) => setForm({ ...form, end_date: e.target.value })} min={form.start_date || undefined} required />
            </Field>
          </div>

          <Field label="Payment Status">
            <Select
              value={form.payment_status}
              onChange={(e) => setForm({ ...form, payment_status: e.target.value as 'pending' | 'paid' })}
            >
              <option value="pending">Pending Payout</option>
              <option value="paid">Paid</option>
            </Select>
          </Field>

          {saveError && <p className="text-sm text-red-600" role="alert">{saveError}</p>}

          <Field label="Notes (optional)">
            <Textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              placeholder="e.g. Special festive incentive bonus for reaching 5 tonnes of profile scrap"
              rows={2}
            />
          </Field>
          {saveError && <p className="text-sm text-red-600" role="alert">{saveError}</p>}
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
      <ConfirmDialog
        open={canDelete && !!priceDeleteId}
        title="Delete Supplier Price Period"
        message="Are you sure you want to delete this supplier/item price period? Existing load prices will remain unchanged."
        onConfirm={handleDeletePriceSchedule}
        onCancel={() => setPriceDeleteId(null)}
        confirmLabel="Delete"
      />
    </div>
  );
}
