import { useEffect, useState, useMemo } from 'react';
import {
  Factory, Plus, Play, Sparkles, Layers, AlertCircle, CheckCircle2,
  PieChart as PieIcon, Settings, BarChart3, Package, ArrowUpCircle, Trash2, Scale,
  FileSpreadsheet,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  ProductionUsageWithItem, ScrapItem, StockSummary,
  CastingRecipe, CastingRecipeItem, CastingBatchRun, TransactionWithRelations,
} from '@/lib/types';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/Button';
import { Card, StatCard } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Badge, EmptyState, Spinner, ConfirmDialog } from '@/components/ui/Common';
import { PieChart, PieChartSlice } from '@/components/ui/PieChart';
import { formatWeight, formatDateTime, formatCurrency } from '@/lib/utils';
import { buildLoadCostAllocator } from '@/lib/castingCost';
import { BilletCostingSheet } from '@/components/production/BilletCostingSheet';
import { ScrapMixMatrix } from '@/components/production/ScrapMixMatrix';
import { hasPermission } from '@/lib/permissions';

const BILLET_TYPE_GROUPS = [
  { group: 'Imported Billet', options: ['Imported billet'] },
  {
    group: 'Local Billet - Cable Billets Total',
    options: ['Cable', 'Cable(2 MT) + Ingot (1 MT)', 'Cable (2.5 MT) + Ingot (0.5 MT)'],
  },
  {
    group: 'Local Billet - ULR Total',
    options: ['ULR (bus 8.5 MT)', 'ULR - Thickness / Net', 'ULR (bus 4.25 MT + ingot 4.25 MT) - Net'],
  },
  { group: 'Local Billet - Binding Wire Total', options: ['Local Billet - Binding Wire Total'] },
  {
    group: 'Ladder Billet Total',
    options: ['ladder (bus)', 'ladder (bus + Profile)', 'ladder 1'],
  },
];

const LOCAL_STORAGE_RECIPES_KEY = 'scrap_casting_recipes_v1';
const LOCAL_STORAGE_BATCH_RUNS_KEY = 'scrap_casting_batch_runs_v1';

function normalizeRecipe(recipe: CastingRecipe): CastingRecipe {
  const batchSize = Number(recipe.batch_size_kg) || 1000;
  return {
    ...recipe,
    batch_size_kg: batchSize,
    items: recipe.items.map((item) => {
      const savedQuantity = Math.max(0, Number(item.quantity_kg) || 0);
      const legacyPercentage = Math.max(0, Number(item.percentage) || 0);
      const quantity = savedQuantity > 0 || legacyPercentage === 0
        ? savedQuantity
        : (legacyPercentage / 100) * batchSize;
      return {
        ...item,
        quantity_kg: quantity,
        percentage: batchSize > 0 ? (quantity / batchSize) * 100 : 0,
      };
    }),
  };
}

export function ProductionPage() {
  const { user, profile } = useAuth();
  const canCreate = hasPermission(profile, 'production', 'create');
  const canEdit = hasPermission(profile, 'production', 'edit');
  const canDelete = hasPermission(profile, 'production', 'delete');
  const [activeTab, setActiveTab] = useState<'batches' | 'costing_sheet' | 'mix_matrix' | 'analytics' | 'adhoc'>('batches');
  const [records, setRecords] = useState<ProductionUsageWithItem[]>([]);
  const [scrapItems, setScrapItems] = useState<ScrapItem[]>([]);
  const [stockSummary, setStockSummary] = useState<StockSummary[]>([]);
  const [recipes, setRecipes] = useState<CastingRecipe[]>([]);
  const [batchRuns, setBatchRuns] = useState<CastingBatchRun[]>([]);
  const [transactions, setTransactions] = useState<TransactionWithRelations[]>([]);
  const [loading, setLoading] = useState(true);

  // Active selected recipe for planning & execution
  const [selectedRecipeId, setSelectedRecipeId] = useState<string>('');

  // Target batch planner state
  const [targetBatchesCount, setTargetBatchesCount] = useState<string>('10');

  // Modals
  const [loadBatchModalOpen, setLoadBatchModalOpen] = useState(false);
  const [recipeModalOpen, setRecipeModalOpen] = useState(false);
  const [adhocModalOpen, setAdhocModalOpen] = useState(false);
  const [deleteUsageId, setDeleteUsageId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  // Daily in-house output (billet cut pcs from last batch casting & extrusion)
  const [inhouseOutputForm, setInhouseOutputForm] = useState({
    date: new Date().toISOString().slice(0, 10),
    source: 'Casting Output' as 'Casting Output' | 'Extrusion Output',
    batch_ref: '',
    scrap_item_id: '',
    quantity: '',
  });
  const [savingInhouse, setSavingInhouse] = useState(false);

  async function handleSaveInhouseOutput() {
    if (!canCreate) return;
    const qty = parseFloat(inhouseOutputForm.quantity) || 0;
    const itemId = inhouseOutputForm.scrap_item_id || scrapItems.find((s) => s.name.toLowerCase().includes('billet cut'))?.id || scrapItems[0]?.id;
    if (!itemId || qty <= 0) return;
    setSavingInhouse(true);
    const refLabel = `${inhouseOutputForm.date} ${inhouseOutputForm.source}${inhouseOutputForm.batch_ref.trim() ? ` (${inhouseOutputForm.batch_ref.trim()})` : ''}`;
    await supabase.from('stock_movements').insert({
      scrap_item_id: itemId,
      type: 'inward',
      quantity: qty,
      reference: `In-House Output: ${refLabel}`,
      created_by: user?.id,
    });
    setInhouseOutputForm((f) => ({ ...f, batch_ref: '', quantity: '' }));
    setSavingInhouse(false);
    loadData();
  }

  // Load Batch form
  const [loadBatchForm, setLoadBatchForm] = useState({
    batchesToLoad: '1',
    furnace_number: 'Furnace #1',
    billet_output_kg: '',
    batch_status: 'completed' as 'completed' | 'partial' | 'stopped_maintenance',
    planned_month: new Date().toISOString().slice(0, 7),
    billet_type: 'Cable',
    quality_grade: 'Grade A (Prime)',
    extrusion_die: 'Cable / Conductor Die',
    die_number: '',
    notes: '',
  });
  const [selectedLoadByItem, setSelectedLoadByItem] = useState<Record<string, string>>({});

  // Recipe editing form
  const [recipeForm, setRecipeForm] = useState({
    id: '',
    name: '',
    batch_size_kg: '1000',
    target_batches: '10',
    items: [] as CastingRecipeItem[],
    notes: '',
  });

  // Ad-hoc single usage form
  const [adhocForm, setAdhocForm] = useState({
    scrap_item_id: '',
    quantity: '',
    reference: '',
    notes: '',
  });

  // Load initial data
  async function loadData() {
    setLoading(true);

    const [recRes, siRes, stockRes, txRes] = await Promise.all([
      supabase.from('production_usage').select('*, scrap_items(*)').order('created_at', { ascending: false }),
      supabase.from('scrap_items').select('*').eq('is_active', true).order('name'),
      supabase.from('stock_summary').select('*'),
      supabase.from('transactions').select('*, transaction_items(*)'),
    ]);

    const activeItems = (siRes.data ?? []) as ScrapItem[];
    setRecords((recRes.data ?? []) as ProductionUsageWithItem[]);
    setScrapItems(activeItems);
    setStockSummary((stockRes.data ?? []) as StockSummary[]);
    setTransactions((txRes.data ?? []) as unknown as TransactionWithRelations[]);

    // Load Recipes from DB or fallback to localStorage
    const { data: dbRecipes, error: rErr } = await supabase.from('casting_recipes').select('*').order('created_at', { ascending: false });
    if (!rErr && dbRecipes && dbRecipes.length > 0) {
      const normalizedRecipes = (dbRecipes as unknown as CastingRecipe[]).map(normalizeRecipe);
      setRecipes(normalizedRecipes);
      if (!selectedRecipeId) setSelectedRecipeId(dbRecipes[0].id);
    } else {
      try {
        const stored = localStorage.getItem(LOCAL_STORAGE_RECIPES_KEY);
        if (stored) {
          const parsed = (JSON.parse(stored) as CastingRecipe[]).map(normalizeRecipe);
          setRecipes(parsed);
          if (parsed.length > 0 && !selectedRecipeId) setSelectedRecipeId(parsed[0].id);
        } else if (activeItems.length >= 2) {
          // Pre-populate with a sensible default foundry casting recipe
          const defaultRecipe: CastingRecipe = {
            id: `rec-${Date.now()}`,
            name: 'Standard Aluminum Casting Mix',
            batch_size_kg: 1000,
            target_batches: 10,
            is_active: true,
            notes: 'High-tensile furnace melt batch',
            created_at: new Date().toISOString(),
            items: [
              { scrap_item_id: activeItems[0]?.id || '', quantity_kg: 450, percentage: 45 },
              { scrap_item_id: activeItems[1]?.id || '', quantity_kg: 350, percentage: 35 },
              ...(activeItems[2] ? [{ scrap_item_id: activeItems[2].id, quantity_kg: 200, percentage: 20 }] : []),
            ],
          };
          setRecipes([defaultRecipe]);
          setSelectedRecipeId(defaultRecipe.id);
          localStorage.setItem(LOCAL_STORAGE_RECIPES_KEY, JSON.stringify([defaultRecipe]));
        }
      } catch (e) {
        // ignore
      }
    }

    // Load Batch Runs
    const { data: dbRuns, error: runErr } = await supabase.from('casting_batch_runs').select('*').order('created_at', { ascending: false });
    if (!runErr && dbRuns && dbRuns.length > 0) {
      setBatchRuns(dbRuns as unknown as CastingBatchRun[]);
    } else {
      try {
        const storedRuns = localStorage.getItem(LOCAL_STORAGE_BATCH_RUNS_KEY);
        if (storedRuns) {
          setBatchRuns(JSON.parse(storedRuns));
        }
      } catch (e) {
        // ignore
      }
    }

    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  // Map of current stock
  const stockMap = useMemo(() => {
    const map: Record<string, number> = {};
    stockSummary.forEach((s) => {
      map[s.scrap_item_id] = Math.max(0, Number(s.current_stock) || 0);
    });
    return map;
  }, [stockSummary]);

  const cableAverageCost = useMemo(() => {
    const landedCosts: number[] = [];
    transactions.forEach((transaction) => {
      if (transaction.status !== 'completed') return;
      (transaction.transaction_items ?? []).forEach((item) => {
        const itemName = item.scrap_items?.name
          ?? scrapItems.find((scrapItem) => scrapItem.id === item.scrap_item_id)?.name
          ?? '';
        if (!itemName.toLowerCase().includes('cable') || itemName.toLowerCase().includes('ingot')) return;

        const weight = Number(item.payable_weight) || 0;
        if (weight <= 0) return;
        const landedCost = (Number(item.amount) || 0) + (Number(item.hire_cost_share) || 0);
        landedCosts.push(landedCost / weight);
      });
    });

    return landedCosts.length > 0
      ? landedCosts.reduce((total, cost) => total + cost, 0) / landedCosts.length
      : null;
  }, [transactions, scrapItems]);

  // Current active recipe
  const allocateCost = useMemo(
    () => buildLoadCostAllocator(transactions, records, scrapItems),
    [transactions, records, scrapItems],
  );

  const currentRecipe = useMemo(() => {
    return recipes.find((r) => r.id === selectedRecipeId) || recipes[0] || null;
  }, [recipes, selectedRecipeId]);

  // Stock sufficiency calculations for current recipe
  const recipeStockCalculations = useMemo(() => {
    if (!currentRecipe) return null;

    const batchSize = Number(currentRecipe.batch_size_kg) || 1000;
    const targetBatches = Math.max(1, parseInt(targetBatchesCount, 10) || 10);

    let maxPossibleBatches = Infinity;
    let bottleneckItemName = '';
    let bottleneckShortage = 0;

    const ingredientDetails = currentRecipe.items.map((item) => {
      const si = scrapItems.find((s) => s.id === item.scrap_item_id);
      const name = si?.name || 'Scrap Material';
      const savedQuantity = Number(item.quantity_kg);
      const neededPerBatch = Number.isFinite(savedQuantity)
        ? Math.max(0, savedQuantity)
        : ((Number(item.percentage) || 0) / 100) * batchSize;
      const pct = batchSize > 0 ? (neededPerBatch / batchSize) * 100 : 0;
      const currentStock = stockMap[item.scrap_item_id] ?? 0;

      const batchesSupported = neededPerBatch > 0 ? currentStock / neededPerBatch : 0;
      if (batchesSupported < maxPossibleBatches) {
        maxPossibleBatches = batchesSupported;
        bottleneckItemName = name;
        bottleneckShortage = Math.max(0, (targetBatches * neededPerBatch) - currentStock);
      }

      const totalNeededForTarget = neededPerBatch * targetBatches;
      const shortageForTarget = Math.max(0, totalNeededForTarget - currentStock);
      const coveragePct = totalNeededForTarget > 0 ? Math.min(100, (currentStock / totalNeededForTarget) * 100) : 100;

      return {
        scrap_item_id: item.scrap_item_id,
        name,
        percentage: pct,
        neededPerBatch,
        currentStock,
        batchesSupported,
        totalNeededForTarget,
        shortageForTarget,
        coveragePct,
      };
    });

    const safeMaxBatches = maxPossibleBatches === Infinity ? 0 : Math.max(0, Math.floor(maxPossibleBatches));

    return {
      batchSize,
      targetBatches,
      maxPossibleBatches: safeMaxBatches,
      exactMaxBatches: maxPossibleBatches === Infinity ? 0 : Math.max(0, maxPossibleBatches),
      bottleneckItemName,
      bottleneckShortage,
      ingredientDetails,
    };
  }, [currentRecipe, stockMap, scrapItems, targetBatchesCount]);

  // Pie chart data for current recipe criteria
  const recipePieData: PieChartSlice[] = useMemo(() => {
    if (!currentRecipe) return [];
    return currentRecipe.items.map((it) => {
      const si = scrapItems.find((s) => s.id === it.scrap_item_id);
      const name = si?.name || 'Scrap Item';
      const batchSize = Number(currentRecipe.batch_size_kg) || 1000;
      const kg = it.quantity_kg == null
        ? ((it.percentage || 0) / 100) * batchSize
        : Number(it.quantity_kg) || 0;
      const percentage = batchSize > 0 ? (kg / batchSize) * 100 : 0;
      return {
        label: name,
        value: percentage,
        sublabel: `${kg.toFixed(0)} kg / batch`,
      };
    });
  }, [currentRecipe, scrapItems]);

  // Pie chart data for actual production consumption across all items
  const actualUsagePieData: PieChartSlice[] = useMemo(() => {
    const itemMap: Record<string, number> = {};
    records.forEach((r) => {
      const name = r.scrap_items?.name || 'Scrap Material';
      itemMap[name] = (itemMap[name] || 0) + Number(r.quantity || 0);
    });

    const totalWeight = Object.values(itemMap).reduce((a, b) => a + b, 0);

    return Object.entries(itemMap).map(([name, weight]) => ({
      label: name,
      value: totalWeight > 0 ? (weight / totalWeight) * 100 : 0,
      sublabel: formatWeight(weight),
    }));
  }, [records]);

  // Open Load Batch Modal
  function openLoadBatch() {
    if (!canCreate) return;
    setError(null);
    setSelectedLoadByItem({});
    setLoadBatchForm({
      batchesToLoad: '1',
      furnace_number: 'Furnace #1',
      billet_output_kg: '',
      batch_status: 'completed',
      planned_month: new Date().toISOString().slice(0, 7),
      billet_type: 'Cable',
      quality_grade: 'Grade A (Prime)',
      extrusion_die: 'Cable / Conductor Die',
      die_number: '',
      notes: '',
    });
    setLoadBatchModalOpen(true);
  }

  // Execute Batch Loading (Deduct stock and record usage)
  async function handleExecuteBatchLoading() {
    if (!canCreate || !currentRecipe || !recipeStockCalculations) return;
    setError(null);

    const count = parseFloat(loadBatchForm.batchesToLoad) || 0;
    if (count <= 0) {
      setError('Please specify at least 1 batch to load.');
      return;
    }

    if (count > recipeStockCalculations.maxPossibleBatches) {
      setError(
        `Insufficient stock for ${count} batches. Maximum loadable batches based on current inventory is ${recipeStockCalculations.maxPossibleBatches} batches.`
      );
      return;
    }

    setSaving(true);
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const batchNum = `BATCH-${dateStr}-${Math.floor(100 + Math.random() * 900)}`;

    const itemsConsumed = recipeStockCalculations.ingredientDetails.map((ing) => {
      const qty = ing.neededPerBatch * count;
      const alloc = allocateCost(ing.scrap_item_id, qty, selectedLoadByItem[ing.scrap_item_id] || undefined);
      return {
        scrap_item_id: ing.scrap_item_id,
        scrap_item_name: ing.name,
        quantity_kg: qty,
        percentage: ing.percentage,
        cost_per_kg: alloc.avgCostPerKg,
        total_cost: alloc.totalCost,
        load_sources: alloc.summaryText,
      };
    });

    const totalBatchWeight = Number(currentRecipe.batch_size_kg) * count;
    const billetOutputKg = parseFloat(loadBatchForm.billet_output_kg) || 0;
    const yieldPct = totalBatchWeight > 0 && billetOutputKg > 0 ? ((billetOutputKg / totalBatchWeight) * 100).toFixed(2) : null;
    const extrusionMeta = [
      loadBatchForm.billet_type,
      loadBatchForm.quality_grade,
      loadBatchForm.extrusion_die + (loadBatchForm.die_number.trim() ? ` (${loadBatchForm.die_number.trim()})` : ''),
      yieldPct ? `Yield: ${yieldPct}%` : '',
    ].filter(Boolean).join(' • ');

    // 1. Create outward stock movements and production usage records
    for (const item of itemsConsumed) {
      const costNote = item.load_sources
        ? `Cost/kg (incl. freight): ${formatCurrency(item.cost_per_kg)} | Total: ${formatCurrency(item.total_cost)} | Loads: ${item.load_sources}`
        : '';
      // Production usage record
      await supabase.from('production_usage').insert({
        scrap_item_id: item.scrap_item_id,
        quantity: item.quantity_kg,
        reference: `Batch Loading: ${batchNum} (${currentRecipe.name})`,
        notes: [loadBatchForm.furnace_number, loadBatchForm.notes || 'Batch casting loaded', costNote].filter(Boolean).join(' • '),
        created_by: user?.id,
      });

      // Outward stock movement
      await supabase.from('stock_movements').insert({
        scrap_item_id: item.scrap_item_id,
        type: 'outward',
        quantity: item.quantity_kg,
        reference: `Casting Load: ${batchNum} (${currentRecipe.name})`,
        created_by: user?.id,
      });
    }

    // 2. Save batch run log
    const newRun: CastingBatchRun = {
      id: `run-${Date.now()}`,
      batch_number: batchNum,
      recipe_id: currentRecipe.id,
      batch_size_kg: Number(currentRecipe.batch_size_kg),
      batches_count: count,
      total_weight_kg: totalBatchWeight,
      billet_output_kg: billetOutputKg,
      planned_month: loadBatchForm.planned_month,
      items_consumed: itemsConsumed,
      status: loadBatchForm.batch_status,
      notes: [loadBatchForm.furnace_number, extrusionMeta, loadBatchForm.notes].filter(Boolean).join(' • '),
      created_by: user?.id || null,
      created_at: new Date().toISOString(),
    };

    // Try DB insert for batch run
    await supabase.from('casting_batch_runs').insert({
      batch_number: newRun.batch_number,
      recipe_id: newRun.recipe_id,
      batch_size_kg: newRun.batch_size_kg,
      batches_count: newRun.batches_count,
      total_weight_kg: newRun.total_weight_kg,
      billet_output_kg: newRun.billet_output_kg,
      planned_month: newRun.planned_month,
      items_consumed: newRun.items_consumed,
      status: newRun.status,
      notes: newRun.notes,
      created_by: newRun.created_by,
    });

    const updatedRuns = [newRun, ...batchRuns];
    setBatchRuns(updatedRuns);
    try {
      localStorage.setItem(LOCAL_STORAGE_BATCH_RUNS_KEY, JSON.stringify(updatedRuns));
    } catch (e) {
      // ignore
    }

    setSaving(false);
    setLoadBatchModalOpen(false);
    loadData();
  }

  async function handleUpdateBatchStatus(runId: string, nextStatus: 'completed' | 'stopped_maintenance' | 'moved_to_extrusion') {
    if (!canEdit && !canCreate) return;
    const movedAt = nextStatus === 'moved_to_extrusion' ? new Date().toISOString() : undefined;
    const updatedRuns = batchRuns.map((r) =>
      r.id === runId ? { ...r, status: nextStatus, ...(movedAt ? { moved_to_extrusion_at: movedAt } : {}) } : r,
    );
    setBatchRuns(updatedRuns);
    try {
      localStorage.setItem(LOCAL_STORAGE_BATCH_RUNS_KEY, JSON.stringify(updatedRuns));
    } catch {
      // ignore
    }
    await supabase.from('casting_batch_runs').update({
      status: nextStatus,
      ...(movedAt ? { moved_to_extrusion_at: movedAt } : {}),
    }).eq('id', runId);
  }

  // Open Recipe Editor Modal
  function openRecipeEditor(recipe?: CastingRecipe) {
    if (recipe ? !canEdit : !canCreate) return;
    setError(null);
    if (recipe) {
      const normalizedRecipe = normalizeRecipe(recipe);
      setRecipeForm({
        id: recipe.id,
        name: recipe.name,
        batch_size_kg: String(recipe.batch_size_kg),
        target_batches: String(recipe.target_batches || 10),
        items: normalizedRecipe.items,
        notes: recipe.notes || '',
      });
    } else {
      setRecipeForm({
        id: '',
        name: 'New Casting Recipe',
        batch_size_kg: '1000',
        target_batches: '10',
        items: scrapItems.slice(0, 3).map((si, i) => ({
          scrap_item_id: si.id,
          quantity_kg: i === 0 ? 500 : i === 1 ? 300 : 200,
          percentage: i === 0 ? 50 : i === 1 ? 30 : 20,
        })),
        notes: '',
      });
    }
    setRecipeModalOpen(true);
  }

  // Handle Save Recipe
  async function handleSaveRecipe() {
    if (recipeForm.id ? !canEdit : !canCreate) return;
    const batchSize = parseFloat(recipeForm.batch_size_kg) || 0;
    const totalKg = recipeForm.items.reduce((sum, item) => sum + (Number(item.quantity_kg) || 0), 0);
    if (batchSize <= 0 || Math.abs(totalKg - batchSize) > 0.01) {
      setError(`Composition weights must total the batch weight (${formatWeight(batchSize)}). Current total: ${formatWeight(totalKg)}.`);
      return;
    }

    setSaving(true);
    const recipeId = recipeForm.id || `rec-${Date.now()}`;
    const payload: CastingRecipe = {
      id: recipeId,
      name: recipeForm.name,
      batch_size_kg: batchSize,
      target_batches: parseInt(recipeForm.target_batches, 10) || 10,
      items: recipeForm.items.map((item) => {
        const quantity = Number(item.quantity_kg) || 0;
        return {
          ...item,
          quantity_kg: quantity,
          percentage: batchSize > 0 ? (quantity / batchSize) * 100 : 0,
        };
      }),
      is_active: true,
      notes: recipeForm.notes || null,
      created_at: new Date().toISOString(),
    };

    // Try DB insert/update
    const { error: saveError } = await supabase.from('casting_recipes').upsert({
      id: payload.id,
      name: payload.name,
      batch_size_kg: payload.batch_size_kg,
      target_batches: payload.target_batches,
      items: payload.items,
      is_active: payload.is_active,
      notes: payload.notes,
    });
    if (saveError) {
      setSaving(false);
      setError(`Could not save recipe: ${saveError.message}`);
      return;
    }

    let updatedRecipes: CastingRecipe[] = [];
    if (recipeForm.id) {
      updatedRecipes = recipes.map((r) => (r.id === recipeForm.id ? payload : r));
    } else {
      updatedRecipes = [payload, ...recipes];
    }

    setRecipes(updatedRecipes);
    setSelectedRecipeId(payload.id);
    try {
      localStorage.setItem(LOCAL_STORAGE_RECIPES_KEY, JSON.stringify(updatedRecipes));
    } catch (e) {
      // ignore
    }

    setSaving(false);
    setRecipeModalOpen(false);
  }

  // Handle Ad-hoc single issue save
  async function handleSaveAdhoc() {
    if (!canCreate) return;
    setError(null);
    const qty = parseFloat(adhocForm.quantity) || 0;
    if (qty <= 0) {
      setError('Quantity must be greater than 0.');
      return;
    }
    const avail = stockMap[adhocForm.scrap_item_id] ?? 0;
    if (qty > avail) {
      setError(`Insufficient stock. Current available is ${formatWeight(avail)}`);
      return;
    }

    setSaving(true);
    const alloc = allocateCost(adhocForm.scrap_item_id, qty);
    const costNote = alloc.summaryText
      ? `Cost/kg (incl. freight): ${formatCurrency(alloc.avgCostPerKg)} | Total: ${formatCurrency(alloc.totalCost)} | Loads: ${alloc.summaryText}`
      : '';
    const mergedNotes = [adhocForm.notes.trim(), costNote].filter(Boolean).join(' • ') || null;

    await supabase.from('production_usage').insert({
      scrap_item_id: adhocForm.scrap_item_id,
      quantity: qty,
      reference: adhocForm.reference || 'Manual scrap issue',
      notes: mergedNotes,
      created_by: user?.id,
    });

    await supabase.from('stock_movements').insert({
      scrap_item_id: adhocForm.scrap_item_id,
      type: 'outward',
      quantity: qty,
      reference: `Production issue: ${adhocForm.reference || 'Manual usage'}`,
      created_by: user?.id,
    });

    setSaving(false);
    setAdhocModalOpen(false);
    loadData();
  }

  // Handle delete usage record
  async function handleDeleteUsage() {
    if (!deleteUsageId || !canDelete) return;
    const rec = records.find((r) => r.id === deleteUsageId);
    if (rec) {
      await supabase.from('stock_movements').insert({
        scrap_item_id: rec.scrap_item_id,
        type: 'inward',
        quantity: rec.quantity,
        reference: `Reversal of Production Usage: ${rec.reference || ''}`,
        created_by: user?.id,
      });
    }
    await supabase.from('production_usage').delete().eq('id', deleteUsageId);
    setDeleteUsageId(null);
    loadData();
  }

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Production Casting & Batch Loading</h2>
          <p className="text-sm text-slate-500">
            Define scrap composition criteria for casting batches (e.g. % Cable, % Profile, % Cutpieces), calculate loadable batches from stock, and track furnace melts.
          </p>
        </div>

        <div className="flex items-center gap-2">
          {canEdit && <Button
            variant="outline"
            onClick={() => openRecipeEditor(currentRecipe || undefined)}
          >
            <Settings size={16} /> Recipe Criteria
          </Button>}
          {canCreate && <Button
            onClick={openLoadBatch}
            disabled={!recipeStockCalculations || recipeStockCalculations.maxPossibleBatches === 0}
            className="bg-emerald-600 hover:bg-emerald-700 text-white"
          >
            <Play size={16} /> Load Casting Batch
          </Button>}
        </div>
      </div>

      {/* Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2 overflow-x-auto">
        <button
          onClick={() => setActiveTab('costing_sheet')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
            activeTab === 'costing_sheet'
              ? 'bg-emerald-800 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <FileSpreadsheet size={16} />
          <span>Casting Billet Costing Sheet</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-emerald-700 text-white font-bold">Image 1</span>
        </button>

        <button
          onClick={() => setActiveTab('mix_matrix')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
            activeTab === 'mix_matrix'
              ? 'bg-indigo-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Layers size={16} />
          <span>Scrap Mix & Stock Availability Matrix</span>
          <span className="text-[10px] px-1.5 py-0.5 rounded bg-indigo-800 text-white font-bold">Image 2</span>
        </button>

        <button
          onClick={() => setActiveTab('batches')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
            activeTab === 'batches'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Factory size={16} />
          <span>Furnace Batch Manager</span>
        </button>

        <button
          onClick={() => setActiveTab('analytics')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
            activeTab === 'analytics'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <PieIcon size={16} />
          <span>Analytical Charts</span>
          <span className="ml-1 text-xs px-2 py-0.5 rounded-full bg-slate-700 text-slate-200">
            {records.length} logs
          </span>
        </button>

        <button
          onClick={() => setActiveTab('adhoc')}
          className={`flex items-center gap-2 px-3.5 py-2 rounded-lg text-sm font-semibold transition-all whitespace-nowrap ${
            activeTab === 'adhoc'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <ArrowUpCircle size={16} />
          <span>Single Scrap Issue</span>
        </button>
      </div>

      {/* TAB 1: EXECUTIVE CASTING BILLET COSTING SHEET (IMAGE 1) */}
      {activeTab === 'costing_sheet' && (
        <BilletCostingSheet stockSummary={stockSummary} cableAverageCost={cableAverageCost} batchRuns={batchRuns} />
      )}

      {/* TAB 2: BILLET SCRAP MIX & STOCK AVAILABILITY MATRIX (IMAGE 2) */}
      {activeTab === 'mix_matrix' && (
        <ScrapMixMatrix
          stockSummary={stockSummary}
          onExecuteBatch={canCreate ? () => {
            openLoadBatch();
          } : undefined}
        />
      )}

      {/* TAB 1: BATCH CASTING & STOCK CALCULATOR */}
      {activeTab === 'batches' && (
        <div className="space-y-6">
          {/* Recipe Selector Bar */}
          <div className="bg-white border border-slate-200 rounded-xl p-4 flex flex-wrap items-center justify-between gap-4">
            <div className="flex flex-wrap items-center gap-3">
              <span className="text-xs font-semibold text-slate-500 uppercase tracking-wider">Active Casting Recipe:</span>
              <Select
                value={selectedRecipeId}
                onChange={(e) => setSelectedRecipeId(e.target.value)}
                className="w-72 font-semibold text-slate-900"
              >
                {recipes.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name} ({formatWeight(Number(r.batch_size_kg))} / batch)
                  </option>
                ))}
              </Select>
              <Select
                value=""
                onChange={(e) => {
                  if (!e.target.value) return;
                  const match = recipes.find((r) => r.name.toLowerCase().includes(e.target.value.toLowerCase()));
                  if (match) setSelectedRecipeId(match.id);
                }}
                className="w-64 text-xs"
                aria-label="Billet type preset"
              >
                <option value="">Billet Type Reference...</option>
                {BILLET_TYPE_GROUPS.map((grp) => (
                  <optgroup key={grp.group} label={grp.group}>
                    {grp.options.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </div>

            {canCreate && <Button variant="outline" size="sm" onClick={() => openRecipeEditor()}>
              <Plus size={15} /> Create New Recipe
            </Button>}
          </div>

          {/* Key Batch Metrics Grid */}
          {recipeStockCalculations && (
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
              <StatCard
                label="Batch Standard Size"
                value={formatWeight(recipeStockCalculations.batchSize)}
                icon={<Scale size={22} />}
              />
              <StatCard
                label="Batches Loadable Right Now"
                value={`${recipeStockCalculations.maxPossibleBatches} Batches`}
                icon={<Play size={22} />}
                color={recipeStockCalculations.maxPossibleBatches > 0 ? 'text-emerald-600' : 'text-red-600'}
                trend={
                  recipeStockCalculations.maxPossibleBatches > 0
                    ? `${formatWeight(recipeStockCalculations.maxPossibleBatches * recipeStockCalculations.batchSize)} total scrap`
                    : 'Stock depleted'
                }
              />
              <StatCard
                label="Bottleneck Scrap Material"
                value={recipeStockCalculations.bottleneckItemName || 'None'}
                icon={<AlertCircle size={22} />}
                color="text-amber-600"
                trend="Limits maximum loadable batches"
              />
              <StatCard
                label="Target Batches Goal"
                value={`${recipeStockCalculations.targetBatches} Batches`}
                icon={<Layers size={22} />}
                color="text-blue-600"
                trend={`${formatWeight(recipeStockCalculations.targetBatches * recipeStockCalculations.batchSize)} required`}
              />
            </div>
          )}

          {/* Recipe Composition & Pie Chart Grid */}
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Visual Pie Chart of Recipe Criteria */}
            <Card
              title="Casting Recipe Composition Criteria"
              subtitle={`Required material weights per ${formatWeight(recipeStockCalculations?.batchSize || 1000)} batch`}
            >
              <div className="py-2">
                <PieChart
                  data={recipePieData}
                  size={190}
                  donutThickness={34}
                  centerLabel={formatWeight(recipeStockCalculations?.batchSize || 1000)}
                  centerSublabel="Per Batch"
                />
              </div>

              <div className="mt-4 pt-3 border-t border-slate-100 flex items-center justify-between text-xs text-slate-500">
                <span>Total Recipe Weight: <strong>{formatWeight(recipeStockCalculations?.ingredientDetails.reduce((sum, item) => sum + item.neededPerBatch, 0) || 0)}</strong></span>
                {canEdit && <button
                  onClick={() => openRecipeEditor(currentRecipe || undefined)}
                  className="text-blue-600 hover:text-blue-700 font-medium"
                >
                  Edit recipe criteria
                </button>}
              </div>
            </Card>

            {/* Target Batch Planning & Shortage Calculator */}
            <div className="lg:col-span-2">
              <Card
                title="Stock Sufficiency & Target Batch Requirement Calculator"
                subtitle="Calculates how many batches can be loaded and quantity needed to reach production target"
                action={
                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-500">Target Batches:</span>
                    <Input
                      type="number"
                      min="1"
                      max="1000"
                      value={targetBatchesCount}
                      onChange={(e) => setTargetBatchesCount(e.target.value)}
                      className="w-20 h-8 text-xs font-bold text-center"
                    />
                  </div>
                }
              >
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left bg-slate-50 text-slate-600 text-xs font-semibold">
                        <th className="px-3 py-2.5">Scrap Material</th>
                        <th className="px-3 py-2.5 text-right">Per Batch (kg)</th>
                        <th className="px-3 py-2.5 text-right">In Stock (kg)</th>
                        <th className="px-3 py-2.5 text-right">Target Needed</th>
                        <th className="px-3 py-2.5 text-right">Shortage to Procure</th>
                        <th className="px-3 py-2.5 text-right">Sufficiency</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {recipeStockCalculations?.ingredientDetails.map((ing) => (
                        <tr key={ing.scrap_item_id} className="hover:bg-slate-50/50">
                          <td className="px-3 py-2.5 font-bold text-slate-900">{ing.name}</td>
                          <td className="px-3 py-2.5 text-right text-slate-600">{formatWeight(ing.neededPerBatch)}</td>
                          <td className="px-3 py-2.5 text-right font-bold text-slate-900">{formatWeight(ing.currentStock)}</td>
                          <td className="px-3 py-2.5 text-right text-blue-700 font-medium">
                            {formatWeight(ing.totalNeededForTarget)}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold">
                            {ing.shortageForTarget > 0 ? (
                              <span className="text-amber-700">+{formatWeight(ing.shortageForTarget)}</span>
                            ) : (
                              <span className="text-emerald-600 text-xs font-semibold">Sufficient</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5 text-right">
                            <span className={`inline-flex text-[11px] font-bold px-2 py-0.5 rounded-full ${
                              ing.coveragePct >= 100
                                ? 'bg-emerald-100 text-emerald-800'
                                : ing.coveragePct >= 50
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-amber-100 text-amber-800'
                            }`}>
                              {ing.coveragePct.toFixed(0)}%
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {/* Bottleneck Warning */}
                {recipeStockCalculations && recipeStockCalculations.bottleneckShortage > 0 && (
                  <div className="mt-4 p-3 bg-amber-50 border border-amber-200 rounded-xl flex items-center justify-between text-xs text-amber-900">
                    <div className="flex items-center gap-2">
                      <AlertCircle size={16} className="text-amber-600 flex-shrink-0" />
                      <span>
                        <strong>Production Bottleneck:</strong> You need an additional{' '}
                        <strong>{formatWeight(recipeStockCalculations.bottleneckShortage)}</strong> of{' '}
                        <strong>{recipeStockCalculations.bottleneckItemName}</strong> to fulfill the{' '}
                        {recipeStockCalculations.targetBatches} batches target.
                      </span>
                    </div>

                    {canCreate && <Button
                      size="sm"
                      onClick={openLoadBatch}
                      disabled={recipeStockCalculations.maxPossibleBatches === 0}
                      className="h-7 text-xs bg-emerald-600 text-white"
                    >
                      Load {recipeStockCalculations.maxPossibleBatches} Available Batches
                    </Button>}
                  </div>
                )}
              </Card>
            </div>
          </div>

          {/* Daily In-House Output (Billet Cut Pcs from Casting & Extrusion) */}
          <Card
            title="Daily In-House Scrap Collection (Billet Cut Pcs / Casting & Extrusion Output)"
            subtitle={`Daily max 2 casting batches recommended • Loaded today: ${batchRuns.filter((r) => (r.created_at || '').slice(0, 10) === new Date().toISOString().slice(0, 10)).reduce((s, r) => s + Number(r.batches_count || 0), 0)} / 2 batches`}
          >
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3 items-end">
              <Field label="Date">
                <Input
                  type="date"
                  value={inhouseOutputForm.date}
                  onChange={(e) => setInhouseOutputForm((f) => ({ ...f, date: e.target.value }))}
                />
              </Field>
              <Field label="Output Source">
                <Select
                  value={inhouseOutputForm.source}
                  onChange={(e) => setInhouseOutputForm((f) => ({ ...f, source: e.target.value as 'Casting Output' | 'Extrusion Output' }))}
                >
                  <option value="Casting Output">Casting Output</option>
                  <option value="Extrusion Output">Extrusion Output</option>
                </Select>
              </Field>
              <Field label="Batch No. / Ref">
                <Input
                  value={inhouseOutputForm.batch_ref}
                  onChange={(e) => setInhouseOutputForm((f) => ({ ...f, batch_ref: e.target.value }))}
                  placeholder="e.g. Batch 5 & 6"
                />
              </Field>
              <Field label="In-House Scrap Item">
                <Select
                  value={inhouseOutputForm.scrap_item_id || scrapItems.find((s) => s.name.toLowerCase().includes('billet cut'))?.id || ''}
                  onChange={(e) => setInhouseOutputForm((f) => ({ ...f, scrap_item_id: e.target.value }))}
                >
                  {scrapItems.map((si) => (
                    <option key={si.id} value={si.id}>{si.name}</option>
                  ))}
                </Select>
              </Field>
              <Field label="Weight (kg)">
                <Input
                  type="number"
                  min="0"
                  step="0.01"
                  value={inhouseOutputForm.quantity}
                  onChange={(e) => setInhouseOutputForm((f) => ({ ...f, quantity: e.target.value }))}
                  placeholder="0.00"
                />
              </Field>
              {canCreate && (
                <Button onClick={handleSaveInhouseOutput} disabled={savingInhouse || !(parseFloat(inhouseOutputForm.quantity) > 0)}>
                  <Plus size={16} /> Add to Stock
                </Button>
              )}
            </div>
          </Card>

          {/* Casting Batch Execution History */}
          <Card
            title="Casting Batch Execution Logs"
            subtitle="History of batch casting melts loaded and deducted from scrap stock"
          >
            {batchRuns.length === 0 ? (
              <div className="py-8 text-center text-slate-400 text-sm">
                No casting batches loaded yet. Click "Load Casting Batch" to execute a production melt.
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left bg-slate-50 text-slate-600 text-xs font-semibold">
                      <th className="px-3 py-2.5">Date &amp; Time</th>
                      <th className="px-3 py-2.5">Batch Run #</th>
                      <th className="px-3 py-2.5 text-right">Batches</th>
                      <th className="px-3 py-2.5 text-right">Melt Weight</th>
                      <th className="px-3 py-2.5 text-right">Billet Output</th>
                      <th className="px-3 py-2.5">Composition Deducted</th>
                      <th className="px-3 py-2.5">Status</th>
                      <th className="px-3 py-2.5 text-right">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {batchRuns.map((run) => (
                      <tr key={run.id} className="hover:bg-slate-50/50">
                        <td className="px-3 py-2.5 text-slate-600 text-xs">{formatDateTime(run.created_at)}</td>
                        <td className="px-3 py-2.5 font-bold text-slate-900">
                          {run.batch_number}
                          {run.planned_month && <span className="block text-[10px] font-normal text-slate-400">{run.planned_month}</span>}
                        </td>
                        <td className="px-3 py-2.5 text-right font-semibold text-blue-700">{run.batches_count} batch</td>
                        <td className="px-3 py-2.5 text-right font-black text-slate-900">{formatWeight(run.total_weight_kg)}</td>
                        <td className="px-3 py-2.5 text-right font-bold text-emerald-700">
                          {Number(run.billet_output_kg || 0) > 0 ? formatWeight(Number(run.billet_output_kg)) : '-'}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1.5">
                            {run.items_consumed.map((it, idx) => (
                              <span key={idx} className="text-[11px] px-2 py-0.5 rounded bg-slate-100 text-slate-700">
                                {it.scrap_item_name}: <strong>{formatWeight(it.quantity_kg)}</strong>
                              </span>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 text-xs">
                          <span className={`px-2 py-0.5 rounded-full font-semibold ${
                            run.status === 'moved_to_extrusion'
                              ? 'bg-emerald-100 text-emerald-800'
                              : run.status === 'stopped_maintenance'
                                ? 'bg-red-100 text-red-700'
                                : run.status === 'partial'
                                  ? 'bg-amber-100 text-amber-800'
                                  : 'bg-blue-100 text-blue-800'
                          }`}>
                            {run.status === 'moved_to_extrusion'
                              ? 'Moved to Extrusion'
                              : run.status === 'stopped_maintenance'
                                ? 'Maintenance Stop'
                                : run.status === 'partial'
                                  ? 'Partial'
                                  : 'Completed'}
                          </span>
                        </td>
                        <td className="px-3 py-2.5 text-right">
                          <div className="flex justify-end gap-1">
                            {run.status !== 'moved_to_extrusion' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleUpdateBatchStatus(run.id, 'moved_to_extrusion')}
                                className="h-7 text-[11px] px-2"
                              >
                                Move to Extrusion
                              </Button>
                            )}
                            {run.status !== 'stopped_maintenance' && run.status !== 'moved_to_extrusion' && (
                              <Button
                                size="sm"
                                variant="outline"
                                onClick={() => handleUpdateBatchStatus(run.id, 'stopped_maintenance')}
                                className="h-7 text-[11px] px-2 text-red-600 border-red-200"
                              >
                                Maintenance Stop
                              </Button>
                            )}
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 2: ANALYTICAL VIEW & PRODUCTION CHARTS */}
      {activeTab === 'analytics' && (
        <div className="space-y-6">
          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            {/* Actual Production Pie Chart */}
            <Card
              title="Actual Production Scrap Consumption"
              subtitle="Weight and derived share of each scrap material consumed in production"
            >
              <div className="py-2">
                <PieChart
                  data={actualUsagePieData}
                  size={200}
                  donutThickness={36}
                  centerLabel={formatWeight(records.reduce((s, r) => s + Number(r.quantity || 0), 0))}
                  centerSublabel="Total Melted"
                />
              </div>
            </Card>

            {/* Consumption Summary Cards */}
            <div className="lg:col-span-2 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <StatCard
                  label="Total Scrap Consumed"
                  value={formatWeight(records.reduce((s, r) => s + Number(r.quantity || 0), 0))}
                  icon={<Factory size={22} />}
                  color="text-red-600"
                />
                <StatCard
                  label="Total Batch Runs"
                  value={`${batchRuns.length} Runs`}
                  icon={<Layers size={22} />}
                  color="text-blue-600"
                />
                <StatCard
                  label="Unique Scrap Items"
                  value={actualUsagePieData.length}
                  icon={<Package size={22} />}
                />
              </div>

              {/* Material Consumption Breakdown Table */}
              <Card title="Material Consumption Breakdown Table">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead>
                      <tr className="border-b border-slate-200 text-left bg-slate-50 text-slate-600 text-xs font-semibold">
                        <th className="px-3 py-2">Material</th>
                        <th className="px-3 py-2 text-right">Total Consumed (kg)</th>
                        <th className="px-3 py-2 text-right">Consumption Share (%)</th>
                        <th className="px-3 py-2 text-right">Current Stock Remaining</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {actualUsagePieData.map((slice, i) => {
                        const si = scrapItems.find((s) => s.name === slice.label);
                        const stock = si ? (stockMap[si.id] ?? 0) : 0;
                        return (
                          <tr key={i} className="hover:bg-slate-50/50">
                            <td className="px-3 py-2 font-bold text-slate-900">{slice.label}</td>
                            <td className="px-3 py-2 text-right font-semibold text-slate-900">{slice.sublabel}</td>
                            <td className="px-3 py-2 text-right font-medium text-blue-700">{slice.value.toFixed(1)}%</td>
                            <td className="px-3 py-2 text-right text-slate-700">{formatWeight(stock)}</td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </Card>
            </div>
          </div>

          {/* Detailed Production Logs */}
          <Card title="Individual Production Usage History">
            {records.length === 0 ? (
              <p className="text-sm text-slate-400 py-6 text-center">No production usage records logged yet</p>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left bg-slate-50 text-slate-600 text-xs font-semibold">
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Material</th>
                      <th className="px-3 py-2.5 text-right">Quantity Consumed</th>
                      <th className="px-3 py-2.5">Batch / Reference</th>
                      <th className="px-3 py-2.5">Notes</th>
                      <th className="px-3 py-2.5 w-10"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {records.map((r) => (
                      <tr key={r.id} className="hover:bg-slate-50/50">
                        <td className="px-3 py-2.5 text-slate-600 text-xs">{formatDateTime(r.created_at)}</td>
                        <td className="px-3 py-2.5 font-bold text-slate-900">{r.scrap_items?.name ?? '-'}</td>
                        <td className="px-3 py-2.5 text-right font-bold text-red-600">-{formatWeight(Number(r.quantity))}</td>
                        <td className="px-3 py-2.5 text-slate-700 text-xs">{r.reference || '-'}</td>
                        <td className="px-3 py-2.5 text-slate-500 text-xs">{r.notes || '-'}</td>
                        <td className="px-3 py-2.5 text-center">
                          {canDelete && <button
                            onClick={() => setDeleteUsageId(r.id)}
                            className="p-1 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                            title="Reverse usage"
                          >
                            <Trash2 size={15} />
                          </button>}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 3: AD-HOC SINGLE SCRAP ISSUE */}
      {activeTab === 'adhoc' && (
        <Card
          title="Manual / Ad-hoc Single Scrap Issue"
          subtitle="Directly issue a single scrap material to furnace or foundry outside of standard casting batches"
          action={canCreate ? (
            <Button onClick={() => { setError(null); setAdhocModalOpen(true); }}>
              <Plus size={16} /> Issue Scrap Item
            </Button>
          ) : undefined}
        >
          <div className="py-6 text-center">
            <p className="text-sm text-slate-500 mb-3">
              Need to issue a single material (e.g. 50 kg of cable for trimming, or 100 kg of sheet)?
            </p>
            {canCreate && <Button onClick={() => { setError(null); setAdhocModalOpen(true); }}>
              <Plus size={16} /> Record Single Scrap Issue
            </Button>}
          </div>
        </Card>
      )}

      {/* Load Casting Batch Modal */}
      <Modal
        open={loadBatchModalOpen}
        onClose={() => setLoadBatchModalOpen(false)}
        title="Execute Casting Batch Load"
        subtitle={`Deducts exact ingredients for "${currentRecipe?.name || 'Batch'}" from scrap inventory into the melting furnace.`}
        footer={
          <>
            <Button variant="outline" onClick={() => setLoadBatchModalOpen(false)}>Cancel</Button>
            {canCreate && <Button
              onClick={handleExecuteBatchLoading}
              disabled={saving || !recipeStockCalculations || recipeStockCalculations.maxPossibleBatches === 0}
              className="bg-emerald-600 hover:bg-emerald-700 text-white"
            >
              {saving ? <Spinner size={18} /> : 'Confirm & Deduct Stock'}
            </Button>}
          </>
        }
      >
        <div className="space-y-4">
          <div className="p-3 bg-emerald-50 border border-emerald-200 rounded-xl text-xs text-emerald-900 space-y-1">
            <p className="font-bold">Available Stock Sufficiency:</p>
            <p>
              Current scrap inventory can support <strong>{recipeStockCalculations?.maxPossibleBatches}</strong> full batches (
              {formatWeight((recipeStockCalculations?.maxPossibleBatches || 0) * (recipeStockCalculations?.batchSize || 1000))}).
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Batches to Load">
              <Input
                type="number"
                min="1"
                max={String(recipeStockCalculations?.maxPossibleBatches || 1)}
                value={loadBatchForm.batchesToLoad}
                onChange={(e) => setLoadBatchForm({ ...loadBatchForm, batchesToLoad: e.target.value })}
              />
            </Field>

            <Field label="Target Furnace / Line">
              <Select
                value={loadBatchForm.furnace_number}
                onChange={(e) => setLoadBatchForm({ ...loadBatchForm, furnace_number: e.target.value })}
              >
                <option value="Furnace #1 (Main Induction)">Furnace #1 (Main Induction)</option>
                <option value="Furnace #2 (Alloy Melt)">Furnace #2 (Alloy Melt)</option>
                <option value="Furnace #3 (Holding)">Furnace #3 (Holding)</option>
                <option value="Casting Line A">Casting Line A</option>
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Unloaded Billet Output (kg)">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={loadBatchForm.billet_output_kg}
                onChange={(e) => setLoadBatchForm({ ...loadBatchForm, billet_output_kg: e.target.value })}
                placeholder="e.g. 7500"
              />
            </Field>
            <Field label="Batch Run Status">
              <Select
                value={loadBatchForm.batch_status}
                onChange={(e) => setLoadBatchForm({ ...loadBatchForm, batch_status: e.target.value as 'completed' | 'partial' | 'stopped_maintenance' })}
              >
                <option value="completed">Completed</option>
                <option value="partial">Partial (Target not reached)</option>
                <option value="stopped_maintenance">Stopped for Maintenance</option>
              </Select>
            </Field>
            <Field label="Production Month">
              <Input
                type="month"
                value={loadBatchForm.planned_month}
                onChange={(e) => setLoadBatchForm({ ...loadBatchForm, planned_month: e.target.value })}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Billet Type">
              <Select
                value={loadBatchForm.billet_type}
                onChange={(e) => setLoadBatchForm({ ...loadBatchForm, billet_type: e.target.value })}
              >
                {BILLET_TYPE_GROUPS.map((grp) => (
                  <optgroup key={grp.group} label={grp.group}>
                    {grp.options.map((opt) => (
                      <option key={opt} value={opt}>{opt}</option>
                    ))}
                  </optgroup>
                ))}
              </Select>
            </Field>
            <Field label="Billet Quality / Grade">
              <Select
                value={loadBatchForm.quality_grade}
                onChange={(e) => setLoadBatchForm({ ...loadBatchForm, quality_grade: e.target.value })}
              >
                <option value="Grade A (Prime)">Grade A (Prime)</option>
                <option value="Grade B (Commercial)">Grade B (Commercial)</option>
                <option value="Re-melt / Hold">Re-melt / Hold</option>
              </Select>
            </Field>
            <Field label="Target Extrusion / Die">
              <Select
                value={loadBatchForm.extrusion_die}
                onChange={(e) => setLoadBatchForm({ ...loadBatchForm, extrusion_die: e.target.value })}
              >
                <option value="Cable / Conductor Die">Cable / Conductor Die</option>
                <option value="Net / Thickness Die">Net / Thickness Die</option>
                <option value="Ladder Section Die">Ladder Section Die</option>
                <option value="Profile / Custom Die">Profile / Custom Die</option>
              </Select>
            </Field>
            <Field label="Die Number / Size (Optional)">
              <Input
                value={loadBatchForm.die_number}
                onChange={(e) => setLoadBatchForm({ ...loadBatchForm, die_number: e.target.value })}
                placeholder="e.g. DIE-104 / 6mm"
              />
            </Field>
          </div>

          {/* Live Preview of Deductions */}
          <div className="p-3 bg-slate-50 border border-slate-200 rounded-xl space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="text-xs font-semibold text-slate-700">Stock Deductions &amp; Load Cost Preview (Cost/kg incl. freight):</p>
              {(() => {
                const count = parseFloat(loadBatchForm.batchesToLoad) || 0;
                const meltKg = (recipeStockCalculations?.batchSize || 0) * count;
                const outKg = parseFloat(loadBatchForm.billet_output_kg) || 0;
                const yPct = meltKg > 0 && outKg > 0 ? (outKg / meltKg) * 100 : null;
                return yPct !== null ? (
                  <span className="text-[11px] font-bold px-2 py-0.5 rounded bg-emerald-100 text-emerald-800">
                    Yield: {yPct.toFixed(2)}%
                  </span>
                ) : null;
              })()}
            </div>
            <div className="space-y-2 text-xs">
              {recipeStockCalculations?.ingredientDetails.map((ing) => {
                const count = parseFloat(loadBatchForm.batchesToLoad) || 0;
                const toDeduct = ing.neededPerBatch * count;
                const availableLots = allocateCost.getAvailableLots(ing.scrap_item_id);
                const preferredTxId = selectedLoadByItem[ing.scrap_item_id] || '';
                const alloc = allocateCost(ing.scrap_item_id, toDeduct, preferredTxId || undefined);
                return (
                  <div key={ing.scrap_item_id} className="rounded-lg border border-slate-200 bg-white p-2.5 space-y-1.5">
                    <div className="flex justify-between items-center text-slate-700">
                      <span className="font-semibold">{ing.name} ({formatWeight(ing.neededPerBatch)} per batch):</span>
                      <span className="font-bold text-red-600">-{formatWeight(toDeduct)}</span>
                    </div>
                    {availableLots.length > 0 && (
                      <Select
                        value={preferredTxId}
                        onChange={(e) => setSelectedLoadByItem((prev) => ({ ...prev, [ing.scrap_item_id]: e.target.value }))}
                        className="h-7 text-[11px]"
                        aria-label={`Select supplier load for ${ing.name}`}
                      >
                        <option value="">Auto (FIFO) — oldest completed load first</option>
                        {availableLots.map((lot) => (
                          <option key={lot.transaction_id} value={lot.transaction_id}>
                            {lot.transaction_number} {lot.supplier_name ? `(${lot.supplier_name})` : ''} — {lot.remaining_kg.toFixed(0)} kg @ LKR {lot.cost_per_kg.toFixed(2)}/kg
                          </option>
                        ))}
                      </Select>
                    )}
                    {toDeduct > 0 && (
                      <div className="flex flex-wrap justify-between gap-2 text-[11px] text-slate-500">
                        <span>Avg Cost/kg: <strong className="text-slate-800">{formatCurrency(alloc.avgCostPerKg)}/kg</strong> • Total: <strong className="text-emerald-700">{formatCurrency(alloc.totalCost)}</strong></span>
                        <span className="text-slate-600">{alloc.summaryText}</span>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <Field label="Notes / Shift Supervisor">
            <Textarea
              value={loadBatchForm.notes}
              onChange={(e) => setLoadBatchForm({ ...loadBatchForm, notes: e.target.value })}
              placeholder="e.g. Morning melt batch, cast into 50kg ingots"
              rows={2}
            />
          </Field>

          {error && <p className="text-xs text-red-600 font-medium">{error}</p>}
        </div>
      </Modal>

      {/* Recipe Criteria Configuration Modal */}
      <Modal
        open={recipeModalOpen}
        onClose={() => setRecipeModalOpen(false)}
        title={recipeForm.id ? 'Edit Casting Recipe Criteria' : 'Create Casting Recipe Criteria'}
        subtitle="Set each scrap item's required weight in kg. Item weights must total the batch weight."
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setRecipeModalOpen(false)}>Cancel</Button>
            {(recipeForm.id ? canEdit : canCreate) && <Button onClick={handleSaveRecipe} disabled={saving || !recipeForm.name}>
              {saving ? <Spinner size={18} /> : 'Save Recipe'}
            </Button>}
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Recipe Name">
            <Input
              value={recipeForm.name}
              onChange={(e) => setRecipeForm({ ...recipeForm, name: e.target.value })}
              placeholder="e.g. Standard Foundry Casting Mix"
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Batch Weight Size (kg)">
              <Input
                type="number"
                step="1"
                value={recipeForm.batch_size_kg}
                onChange={(e) => setRecipeForm({ ...recipeForm, batch_size_kg: e.target.value })}
                placeholder="1000"
              />
            </Field>

            <Field label="Default Target Batches Goal">
              <Input
                type="number"
                step="1"
                value={recipeForm.target_batches}
                onChange={(e) => setRecipeForm({ ...recipeForm, target_batches: e.target.value })}
                placeholder="10"
              />
            </Field>
          </div>

          {/* Ingredient Rows */}
          <div className="space-y-2">
            <div className="flex justify-between items-center">
              <p className="text-xs font-semibold text-slate-700">Composition Items & Weights (kg per batch)</p>
              <Button
                variant="outline"
                size="sm"
                onClick={() => {
                  setRecipeForm({
                    ...recipeForm,
                    items: [...recipeForm.items, { scrap_item_id: scrapItems[0]?.id || '', quantity_kg: 0, percentage: 0 }],
                  });
                }}
                className="h-7 text-xs"
              >
                <Plus size={14} /> Add Item
              </Button>
            </div>

            <div className="space-y-2 max-h-56 overflow-y-auto">
              {recipeForm.items.map((it, idx) => (
                <div key={idx} className="flex items-center gap-2 p-2 bg-slate-50 border border-slate-200 rounded-lg">
                  <Select
                    value={it.scrap_item_id}
                    onChange={(e) => {
                      const updated = [...recipeForm.items];
                      updated[idx].scrap_item_id = e.target.value;
                      setRecipeForm({ ...recipeForm, items: updated });
                    }}
                    className="flex-1 text-xs"
                  >
                    {scrapItems.map((si) => <option key={si.id} value={si.id}>{si.name}</option>)}
                  </Select>

                  <div className="flex items-center gap-1 w-36">
                    <Input
                      type="number"
                      step="0.001"
                      min="0"
                      value={it.quantity_kg ?? 0}
                      onChange={(e) => {
                        const updated = [...recipeForm.items];
                        const quantity = parseFloat(e.target.value) || 0;
                        const batchSize = parseFloat(recipeForm.batch_size_kg) || 0;
                        updated[idx].quantity_kg = quantity;
                        updated[idx].percentage = batchSize > 0 ? (quantity / batchSize) * 100 : 0;
                        setRecipeForm({ ...recipeForm, items: updated });
                      }}
                      className="text-xs text-right font-bold"
                    />
                    <span className="text-xs font-semibold text-slate-600">kg</span>
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      setRecipeForm({
                        ...recipeForm,
                        items: recipeForm.items.filter((_, i) => i !== idx),
                      });
                    }}
                    className="p-1.5 text-slate-400 hover:text-red-600"
                  >
                    <Trash2 size={15} />
                  </button>
                </div>
              ))}
            </div>

            {/* Total recipe weight indicator */}
            {(() => {
              const totalKg = recipeForm.items.reduce((sum, item) => sum + (Number(item.quantity_kg) || 0), 0);
              const batchSize = Number(recipeForm.batch_size_kg) || 0;
              const isValid = batchSize > 0 && Math.abs(totalKg - batchSize) < 0.01;
              return (
                <div className={`p-2.5 rounded-lg flex justify-between items-center text-xs font-bold ${
                  isValid ? 'bg-emerald-50 text-emerald-800 border border-emerald-200' : 'bg-red-50 text-red-800 border border-red-200'
                }`}>
                  <span>Total Composition Weight:</span>
                  <span>{formatWeight(totalKg)} / {formatWeight(batchSize)} {isValid ? '(Valid)' : '(Must equal batch weight)'}</span>
                </div>
              );
            })()}
          </div>

          <Field label="Notes (optional)">
            <Textarea
              value={recipeForm.notes}
              onChange={(e) => setRecipeForm({ ...recipeForm, notes: e.target.value })}
              placeholder="e.g. Standard formula for casting Grade-B ingots"
              rows={2}
            />
          </Field>

          {error && <p className="text-xs text-red-600 font-medium">{error}</p>}
        </div>
      </Modal>

      {/* Ad-hoc Issue Modal */}
      <Modal
        open={adhocModalOpen}
        onClose={() => setAdhocModalOpen(false)}
        title="Record Single Scrap Issue"
        subtitle="Issue scrap material for maintenance, casting trimming, or direct foundry usage."
        footer={
          <>
            <Button variant="outline" onClick={() => setAdhocModalOpen(false)}>Cancel</Button>
            {canCreate && <Button onClick={handleSaveAdhoc} disabled={saving || !adhocForm.quantity}>
              {saving ? <Spinner size={18} /> : 'Issue Scrap'}
            </Button>}
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Scrap Material">
            <Select
              value={adhocForm.scrap_item_id}
              onChange={(e) => setAdhocForm({ ...adhocForm, scrap_item_id: e.target.value })}
            >
              <option value="">Select scrap item</option>
              {scrapItems.map((si) => (
                <option key={si.id} value={si.id}>
                  {si.name} (Stock: {formatWeight(stockMap[si.id] ?? 0)})
                </option>
              ))}
            </Select>
          </Field>

          <Field label="Quantity to Issue (kg)">
            <Input
              type="number"
              step="0.001"
              value={adhocForm.quantity}
              onChange={(e) => setAdhocForm({ ...adhocForm, quantity: e.target.value })}
              placeholder="0.000"
            />
          </Field>

          {adhocForm.scrap_item_id && (parseFloat(adhocForm.quantity) || 0) > 0 && (() => {
            const alloc = allocateCost(adhocForm.scrap_item_id, parseFloat(adhocForm.quantity) || 0);
            return (
              <div className="p-3 rounded-lg border border-blue-200 bg-blue-50/70 text-xs space-y-1">
                <div className="flex justify-between">
                  <span className="text-blue-900 font-semibold">Cost/kg (incl. freight):</span>
                  <span className="font-bold text-blue-950">{formatCurrency(alloc.avgCostPerKg)}/kg</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-blue-900 font-semibold">Total Material Cost:</span>
                  <span className="font-bold text-emerald-700">{formatCurrency(alloc.totalCost)}</span>
                </div>
                <p className="text-[11px] text-blue-800 pt-1 border-t border-blue-200">
                  <strong>Loads Used:</strong> {alloc.summaryText}
                </p>
              </div>
            );
          })()}

          <Field label="Reference / Work Order">
            <Input
              type="text"
              value={adhocForm.reference}
              onChange={(e) => setAdhocForm({ ...adhocForm, reference: e.target.value })}
              placeholder="e.g. WO-20261104-01"
            />
          </Field>

          <Field label="Notes (optional)">
            <Textarea
              value={adhocForm.notes}
              onChange={(e) => setAdhocForm({ ...adhocForm, notes: e.target.value })}
              placeholder="Additional notes"
              rows={2}
            />
          </Field>

          {error && <p className="text-xs text-red-600 font-medium">{error}</p>}
        </div>
      </Modal>

      {/* Confirm Delete Usage */}
      <ConfirmDialog
        open={canDelete && !!deleteUsageId}
        title="Reverse Production Usage"
        message="Are you sure you want to reverse this production usage record? The consumed quantity will be credited back into available stock."
        onConfirm={handleDeleteUsage}
        onCancel={() => setDeleteUsageId(null)}
        confirmLabel="Reverse & Restore Stock"
      />
    </div>
  );
}
