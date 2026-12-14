import { useEffect, useMemo, useState } from 'react';
import { Boxes, ArrowDownCircle, ArrowUpCircle, Package, Plus, Sparkles, Trash2, FileSpreadsheet } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { StockSummary, StockMovementWithRelations, ScrapItem, TransactionWithRelations } from '@/lib/types';
import { useAuth } from '@/context/AuthContext';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Badge, ConfirmDialog, EmptyState, Spinner } from '@/components/ui/Common';
import { formatWeight, formatDateTime } from '@/lib/utils';
import { hasPermission } from '@/lib/permissions';

interface StockPageProps {
  onOpenLoad?: (transactionId: string) => void;
}

export function StockPage({ onOpenLoad }: StockPageProps = {}) {
  const { user, profile } = useAuth();
  const canCreateStock = hasPermission(profile, 'stock', 'create');
  const canDeleteStock = hasPermission(profile, 'stock', 'delete');
  const [summary, setSummary] = useState<StockSummary[]>([]);
  const [movements, setMovements] = useState<StockMovementWithRelations[]>([]);
  const [scrapItems, setScrapItems] = useState<ScrapItem[]>([]);
  const [completedLoads, setCompletedLoads] = useState<TransactionWithRelations[]>([]);
  const [loadDetailsLoading, setLoadDetailsLoading] = useState(false);
  const [loadDetailsError, setLoadDetailsError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [selectedItem, setSelectedItem] = useState<string | null>(null);
  const [reportDate, setReportDate] = useState<string>(() => new Date().toISOString().slice(0, 10));

  // Internal scrap modal state
  const [internalModalOpen, setInternalModalOpen] = useState(false);
  const [internalForm, setInternalForm] = useState({
    scrap_item_id: '',
    quantity: '',
    source_type: 'Foundry Return',
    reference: '',
    notes: '',
  });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [deleteMovementId, setDeleteMovementId] = useState<string | null>(null);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [deletingMovement, setDeletingMovement] = useState(false);

  async function load() {
    setLoading(true);
    const [sumRes, movRes, siRes] = await Promise.all([
      supabase.from('stock_summary').select('*'),
      supabase
        .from('stock_movements')
        .select('*, scrap_items(name), transactions(transaction_number)')
        .order('created_at', { ascending: false })
        .limit(60),
      supabase.from('scrap_items').select('*').eq('is_active', true).order('name'),
    ]);
    setSummary((sumRes.data ?? []) as StockSummary[]);
    setMovements((movRes.data ?? []) as StockMovementWithRelations[]);
    setScrapItems((siRes.data ?? []) as ScrapItem[]);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (!selectedItem) {
      setCompletedLoads([]);
      setLoadDetailsError(null);
      return;
    }

    let active = true;
    async function loadItemLoads() {
      setLoadDetailsLoading(true);
      setLoadDetailsError(null);
      const { data, error: detailsError } = await supabase
        .from('stock_item_loads')
        .select('*, transaction_items(*)')
        .eq('scrap_item_id', selectedItem);
      if (!active) return;
      if (detailsError) {
        setLoadDetailsError(detailsError.message);
        setCompletedLoads([]);
      } else {
        setCompletedLoads((data ?? []) as unknown as TransactionWithRelations[]);
      }
      setLoadDetailsLoading(false);
    }

    loadItemLoads();
    return () => { active = false; };
  }, [selectedItem]);

  const filteredMovements = selectedItem
    ? movements.filter((m) => m.scrap_item_id === selectedItem)
    : movements;
    const selectedLoadItems = selectedItem
    ? completedLoads.flatMap((transaction) => (transaction.transaction_items ?? [])
      .filter((item) => item.scrap_item_id === selectedItem)
      .map((item) => ({ transaction, item })))
    : [];

  const dailyReport = useMemo(() => {
    const dayMovements = movements.filter((m) => (m.created_at || '').slice(0, 10) === reportDate);
    let incomeToday = 0;
    let bufferToday = 0;
    let outToday = 0;
    const bufferItems: Array<{ name: string; reference: string; quantity: number }> = [];

    const byItem: Record<string, { income: number; buffer: number; outward: number }> = {};
    dayMovements.forEach((m) => {
      const id = m.scrap_item_id;
      if (!byItem[id]) byItem[id] = { income: 0, buffer: 0, outward: 0 };
      const qty = Number(m.quantity || 0);
      if (m.type === 'inward') {
        if (m.reference?.startsWith('Buffer Stock:')) {
          bufferToday += qty;
          byItem[id].buffer += qty;
          bufferItems.push({
            name: m.scrap_items?.name || 'Scrap Item',
            reference: m.reference || 'Buffer Stock',
            quantity: qty,
          });
        } else {
          incomeToday += qty;
          byItem[id].income += qty;
        }
      } else if (m.type === 'outward') {
        outToday += qty;
        byItem[id].outward += qty;
      }
    });

    const rows = summary.map((s) => {
      const stats = byItem[s.scrap_item_id] || { income: 0, buffer: 0, outward: 0 };
      return {
        scrap_item_id: s.scrap_item_id,
        name: s.scrap_item_name,
        income: stats.income,
        buffer: stats.buffer,
        outward: stats.outward,
        current_stock: Number(s.current_stock || 0),
      };
    });

    return { incomeToday, bufferToday, outToday, bufferItems, rows };
  }, [movements, summary, reportDate]);

  function handleExportDailyExcel() {
    const escapeCsv = (val: string | number) => `"${String(val).replace(/"/g, '""')}"`;
    const lines = [
      ['Daily Stock Report', reportDate].map(escapeCsv).join(','),
      ['Income Today (kg)', dailyReport.incomeToday.toFixed(2), 'Buffer Added Today (kg)', dailyReport.bufferToday.toFixed(2), 'Outward Today (kg)', dailyReport.outToday.toFixed(2)].map(escapeCsv).join(','),
      '',
      ['Scrap Item', 'Income (kg)', 'Buffer Added (kg)', 'Outward (kg)', 'Current Stock (kg)'].map(escapeCsv).join(','),
      ...dailyReport.rows.map((r) =>
        [r.name, r.income.toFixed(2), r.buffer.toFixed(2), r.outward.toFixed(2), r.current_stock.toFixed(2)].map(escapeCsv).join(','),
      ),
    ];
    if (dailyReport.bufferItems.length > 0) {
      lines.push('', ['Buffer Items Added', 'Reference', 'Quantity (kg)'].map(escapeCsv).join(','));
      dailyReport.bufferItems.forEach((b) => {
        lines.push([b.name, b.reference, b.quantity.toFixed(2)].map(escapeCsv).join(','));
      });
    }
    const blob = new Blob([`\uFEFF${lines.join('\r\n')}`], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `stock-daily-report-${reportDate}.csv`;
    link.click();
    URL.revokeObjectURL(url);
  }

  function openInternalModal() {
    if (!canCreateStock) return;
    setError(null);
    setInternalForm({
      scrap_item_id: scrapItems[0]?.id || '',
      quantity: '',
      source_type: 'Foundry Return',
      reference: `INT-${new Date().toISOString().slice(0, 10).replace(/-/g, '')}`,
      notes: '',
    });
    setInternalModalOpen(true);
  }

  async function handleSaveInternalScrap() {
    if (!canCreateStock) return;
    setError(null);
    const qty = parseFloat(internalForm.quantity) || 0;
    if (qty <= 0) {
      setError('Please enter a valid weight in kg.');
      return;
    }
    if (!internalForm.scrap_item_id) {
      setError('Please select a scrap item.');
      return;
    }

    setSaving(true);
    const refText = `Internal: ${internalForm.source_type}${internalForm.reference ? ` (${internalForm.reference})` : ''}${internalForm.notes ? ` - ${internalForm.notes}` : ''}`;

    const { error: insertErr } = await supabase.from('stock_movements').insert({
      scrap_item_id: internalForm.scrap_item_id,
      type: 'inward',
      quantity: qty,
      reference: refText,
      created_by: user?.id,
    });

    if (insertErr) {
      setError(`Could not add internal stock: ${insertErr.message}`);
      setSaving(false);
      return;
    }

    setSaving(false);
    setInternalModalOpen(false);
    load();
  }

  async function handleDeleteStockMovement() {
    if (!deleteMovementId || !canDeleteStock || deletingMovement) return;
    setDeletingMovement(true);
    setDeleteError(null);

    const { error: deleteErr } = await supabase
      .from('stock_movements')
      .delete()
      .eq('id', deleteMovementId);

    if (deleteErr) {
      setDeleteError(`Could not delete stock movement: ${deleteErr.message}`);
      setDeletingMovement(false);
      return;
    }

    setDeleteMovementId(null);
    setDeletingMovement(false);
    load();
  }

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Stock Inventory & Movements</h2>
          <p className="text-sm text-slate-500">
            Current available stock includes provisional load weights until final weighing confirms each load.
          </p>
        </div>

        {canCreateStock && <Button onClick={openInternalModal} className="bg-purple-600 hover:bg-purple-700 text-white">
          <Sparkles size={16} /> Add Internal Scrap (No Purchase)
        </Button>}
      </div>

      {/* Daily Stock Report & Excel Export */}
      <Card
        title="Daily Stock Report"
        subtitle="Income, outward, and buffer stock added for the selected date"
        action={
          <div className="flex flex-wrap items-center gap-2">
            <Input
              type="date"
              value={reportDate}
              onChange={(e) => setReportDate(e.target.value)}
              className="h-8 w-auto text-xs"
              aria-label="Daily report date"
            />
            <Button size="sm" variant="outline" onClick={handleExportDailyExcel}>
              <FileSpreadsheet size={15} /> Export Excel (.csv)
            </Button>
          </div>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="p-3 rounded-lg bg-emerald-50 border border-emerald-200">
              <p className="text-emerald-700 font-medium">Income ({reportDate})</p>
              <p className="text-lg font-bold text-emerald-900 mt-0.5">{formatWeight(dailyReport.incomeToday)}</p>
            </div>
            <div className="p-3 rounded-lg bg-amber-50 border border-amber-200">
              <p className="text-amber-700 font-medium">Buffer Stock Added ({reportDate})</p>
              <p className="text-lg font-bold text-amber-900 mt-0.5">{formatWeight(dailyReport.bufferToday)}</p>
            </div>
            <div className="p-3 rounded-lg bg-red-50 border border-red-200">
              <p className="text-red-700 font-medium">Outward ({reportDate})</p>
              <p className="text-lg font-bold text-red-900 mt-0.5">{formatWeight(dailyReport.outToday)}</p>
            </div>
          </div>

          {dailyReport.bufferItems.length > 0 && (
            <div className="p-3 rounded-lg bg-slate-50 border border-slate-200 text-xs space-y-1.5">
              <p className="font-semibold text-slate-700">Buffer Items Added on {reportDate}:</p>
              <div className="flex flex-wrap gap-2">
                {dailyReport.bufferItems.map((b, idx) => (
                  <span key={idx} className="px-2.5 py-1 rounded bg-white border border-slate-200 text-slate-700">
                    <strong>{b.name}</strong>: {formatWeight(b.quantity)} <span className="text-slate-400">({b.reference})</span>
                  </span>
                ))}
              </div>
            </div>
          )}
        </div>
      </Card>

      {/* Stock summary cards */}
      {summary.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Boxes size={40} />}
            title="No stock data yet"
            description="Stock will appear here once transactions are completed or internal scrap is added"
            action={canCreateStock ? (
              <Button onClick={openInternalModal}><Plus size={16} /> Add Internal Scrap</Button>
            ) : undefined}
          />
        </Card>
      ) : (
        <>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4 gap-4">
            {summary.map((item) => {
              const stock = Number(item.current_stock);
              const isActive = selectedItem === item.scrap_item_id;
              return (
                <div
                  key={item.scrap_item_id}
                  onClick={() => setSelectedItem(isActive ? null : item.scrap_item_id)}
                  className={`bg-white rounded-xl border shadow-sm p-5 cursor-pointer transition-all hover:shadow-md ${
                    isActive ? 'border-blue-400 ring-2 ring-blue-100' : 'border-slate-200'
                  }`}
                >
                  <div className="flex items-center gap-3 mb-3">
                    <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center">
                      <Package size={18} className="text-slate-500" />
                    </div>
                    <span className="font-semibold text-slate-900 text-sm">{item.scrap_item_name}</span>
                  </div>
                  <div className="space-y-1.5">
                    <div className="flex justify-between text-sm">
                      <span className="text-slate-500">Current Available</span>
                      <span className={`font-black ${stock > 0 ? 'text-slate-900 text-base' : 'text-slate-400'}`}>
                        {formatWeight(stock)}
                      </span>
                    </div>
                    <div className="flex justify-between text-xs pt-1 border-t border-slate-100">
                      <span className="text-emerald-700 font-medium">Total In: {formatWeight(Number(item.total_inward))}</span>
                      <span className="text-red-600 font-medium">Total Out: {formatWeight(Number(item.total_outward))}</span>
                    </div>
                    <div className="flex justify-between text-xs text-amber-700 font-medium">
                      <span>Buffer stock (unconfirmed)</span>
                      <span>{formatWeight(Number(item.buffer_stock) || 0)}</span>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>

          {selectedItem && (
            <Card
              title={`Completed Loads: ${summary.find((item) => item.scrap_item_id === selectedItem)?.scrap_item_name ?? 'Selected item'}`}
              subtitle="All completed load entries for this scrap item, including scale weights and costs."
            >
              {loadDetailsLoading ? (
                <div className="py-8 flex justify-center"><Spinner size={24} /></div>
              ) : loadDetailsError ? (
                <p className="py-6 text-center text-sm text-red-600">{loadDetailsError}</p>
              ) : selectedLoadItems.length === 0 ? (
                <p className="py-6 text-center text-sm text-slate-400">No completed loads contain this item.</p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-600">
                        <th className="px-3 py-2">Load / Date</th>
                        <th className="px-3 py-2">Supplier</th>
                        <th className="px-3 py-2 text-right">Stated (kg)</th>
                        <th className="px-3 py-2 text-right">Final (kg)</th>
                        <th className="px-3 py-2 text-right">Dust (kg)</th>
                        <th className="px-3 py-2 text-right">Short (kg)</th>
                        <th className="px-3 py-2 text-right">Return (kg)</th>
                        <th className="px-3 py-2 text-right">Stocked (kg)</th>
                        <th className="px-3 py-2 text-right">Cost incl. hire</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {selectedLoadItems.map(({ transaction, item }, index) => (
                        <tr key={`${transaction.id}-${item.id || index}`} className="hover:bg-slate-50">
                          <td className="px-3 py-2 font-semibold text-slate-900">
                            <button
                              type="button"
                              onClick={() => onOpenLoad?.(transaction.id)}
                              className="text-left font-semibold text-blue-700 hover:text-blue-900 hover:underline"
                              title="Open collection load details"
                            >
                              {transaction.transaction_number}
                            </button>
                            <span className="block font-normal text-slate-500">{formatDateTime(transaction.created_at)}</span>
                          </td>
                          <td className="px-3 py-2 text-slate-700">{transaction.suppliers?.name ?? '-'}</td>
                          <td className="px-3 py-2 text-right">{formatWeight(Number(item.supplier_weight) || 0)}</td>
                          <td className="px-3 py-2 text-right">{formatWeight(Number(item.final_weight) || 0)}</td>
                          <td className="px-3 py-2 text-right">{formatWeight(Number(item.dust_weight) || 0)}</td>
                          <td className="px-3 py-2 text-right">{formatWeight(Number(item.short_weight) || 0)}</td>
                          <td className="px-3 py-2 text-right">{formatWeight(Number(item.return_weight) || 0)}</td>
                          <td className="px-3 py-2 text-right font-bold text-emerald-700">{formatWeight(Number(item.payable_weight) || 0)}</td>
                          <td className="px-3 py-2 text-right font-medium">
                            {(Number(item.amount) + Number(item.hire_cost_share || 0)).toLocaleString('en-LK', {
                              style: 'currency',
                              currency: 'LKR',
                              maximumFractionDigits: 2,
                            })}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </Card>
          )}

          {/* Stock movements ledger */}
          <Card
            title="Stock Movement Ledger"
            subtitle={selectedItem ? `Filtered by ${summary.find((s) => s.scrap_item_id === selectedItem)?.scrap_item_name}` : 'Recent inward and outward movements'}
            action={selectedItem && (
              <button onClick={() => setSelectedItem(null)} className="text-sm text-blue-600 hover:text-blue-700 font-medium">
                Clear filter
              </button>
            )}
          >
            {deleteError && <p role="alert" className="mb-3 text-sm text-red-600">{deleteError}</p>}
            {filteredMovements.length === 0 ? (
              <div className="py-10 text-center">
                <p className="text-sm text-slate-400">No stock movements yet</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left bg-slate-50 text-slate-600 text-xs font-semibold">
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3">Item</th>
                      <th className="px-4 py-3">Type</th>
                      <th className="px-4 py-3 text-right">Quantity</th>
                      <th className="px-4 py-3">Source & Reference</th>
                      {canDeleteStock && <th className="px-4 py-3 text-right">Actions</th>}
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMovements.map((m) => {
                      const isInternal = (m.reference || '').startsWith('Internal:');
                      const isBuffer = (m.reference || '').startsWith('Buffer Stock:');

                      return (
                        <tr key={m.id} className="border-b border-slate-50 hover:bg-slate-50/50 transition-colors">
                          <td className="px-4 py-3 text-slate-600 text-xs">{formatDateTime(m.created_at)}</td>
                          <td className="px-4 py-3 font-semibold text-slate-900">{m.scrap_items?.name ?? '-'}</td>
                          <td className="px-4 py-3">
                            {m.type === 'inward' ? (
                              isBuffer ? (
                                <span className="inline-flex items-center text-[11px] font-semibold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                                  <Package size={11} className="mr-1" /> Buffer Stock
                                </span>
                              ) : isInternal ? (
                                <span className="inline-flex items-center text-[11px] font-semibold px-2 py-0.5 rounded-full bg-purple-100 text-purple-800 border border-purple-200">
                                  <Sparkles size={11} className="mr-1" /> Internal Inward
                                </span>
                              ) : (
                                <Badge className="bg-emerald-100 text-emerald-800 border-emerald-200">
                                  <ArrowDownCircle size={12} className="mr-1" /> Purchased Inward
                                </Badge>
                              )
                            ) : (
                              <Badge className="bg-red-100 text-red-800 border-red-200">
                                <ArrowUpCircle size={12} className="mr-1" /> Production Outward
                              </Badge>
                            )}
                          </td>
                          <td className="px-4 py-3 text-right font-bold text-slate-900">
                            <span className={m.type === 'inward' ? 'text-emerald-700' : 'text-red-600'}>
                              {m.type === 'inward' ? '+' : '-'}{formatWeight(Number(m.quantity))}
                            </span>
                          </td>
                          <td className="px-4 py-3 text-slate-600 text-xs">
                            {m.reference ?? (m.transactions ? `Load #${m.transactions.transaction_number}` : '-')}
                          </td>
                          {canDeleteStock && (
                            <td className="px-4 py-3 text-right">
                              <button
                                type="button"
                                onClick={() => {
                                  setDeleteError(null);
                                  setDeleteMovementId(m.id);
                                }}
                                title="Delete stock movement"
                                aria-label={`Delete ${m.scrap_items?.name ?? ''} stock movement`}
                                className="p-1.5 rounded text-slate-400 hover:text-red-600 hover:bg-red-50"
                              >
                                <Trash2 size={16} />
                              </button>
                            </td>
                          )}
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </>
      )}

      {/* Internal Scrap Inward Modal */}
      <Modal
        open={internalModalOpen}
        onClose={() => setInternalModalOpen(false)}
        title="Add Internal Scrap (No Purchase)"
        subtitle="Record scrap generated internally in-house (foundry returns, runners/risers, rejections, machining cutpieces) directly into inventory without supplier purchase."
        footer={
          <>
            <Button variant="outline" onClick={() => setInternalModalOpen(false)}>Cancel</Button>
            {canCreateStock && <Button onClick={handleSaveInternalScrap} disabled={saving || !internalForm.quantity}>
              {saving ? <Spinner size={18} /> : 'Add Stock Inward'}
            </Button>}
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Scrap Item">
            <Select
              value={internalForm.scrap_item_id}
              onChange={(e) => setInternalForm({ ...internalForm, scrap_item_id: e.target.value })}
            >
              <option value="">Select item</option>
              {scrapItems.map((si) => <option key={si.id} value={si.id}>{si.name}</option>)}
            </Select>
          </Field>

          <Field label="Weight to Inward (kg)">
            <Input
              type="number"
              step="0.001"
              placeholder="e.g. 450.000"
              value={internalForm.quantity}
              onChange={(e) => setInternalForm({ ...internalForm, quantity: e.target.value })}
            />
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Internal Generation Source">
              <Select
                value={internalForm.source_type}
                onChange={(e) => setInternalForm({ ...internalForm, source_type: e.target.value })}
              >
                <option value="Foundry Return">Foundry Return (Runners & Risers)</option>
                <option value="Machine Cutpieces">Machine Shop Cutpieces</option>
                <option value="Casting Rejection">Casting Quality Rejection</option>
                <option value="Melting Skull">Furnace / Melting Skull</option>
                <option value="Plant Maintenance">Plant Maintenance Trim</option>
                <option value="In-house Generation">Other In-house Scrap</option>
              </Select>
            </Field>

            <Field label="Internal Batch / Voucher Ref">
              <Input
                type="text"
                placeholder="e.g. INT-20261104-01"
                value={internalForm.reference}
                onChange={(e) => setInternalForm({ ...internalForm, reference: e.target.value })}
              />
            </Field>
          </div>

          <Field label="Notes (optional)">
            <Textarea
              value={internalForm.notes}
              onChange={(e) => setInternalForm({ ...internalForm, notes: e.target.value })}
              placeholder="e.g. Re-meltable runners from casting batch #4"
              rows={2}
            />
          </Field>

          {error && <p className="text-xs text-red-600 font-medium">{error}</p>}
        </div>
      </Modal>
      <ConfirmDialog
        open={canDeleteStock && !!deleteMovementId}
        title="Delete stock movement?"
        message="This will remove the selected ledger entry and recalculate available stock. This action cannot be undone."
        onConfirm={handleDeleteStockMovement}
        onCancel={() => {
          setDeleteMovementId(null);
          setDeleteError(null);
        }}
        confirmLabel={deletingMovement ? 'Deleting...' : 'Delete Stock Movement'}
      />
    </div>
  );
}
