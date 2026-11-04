import { useEffect, useState } from 'react';
import { Boxes, ArrowDownCircle, ArrowUpCircle, Package, Plus, Sparkles, Factory } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { StockSummary, StockMovementWithRelations, ScrapItem } from '@/lib/types';
import { useAuth } from '@/context/AuthContext';
import { Card } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Badge, EmptyState, Spinner } from '@/components/ui/Common';
import { formatWeight, formatDateTime } from '@/lib/utils';

export function StockPage() {
  const { user } = useAuth();
  const [summary, setSummary] = useState<StockSummary[]>([]);
  const [movements, setMovements] = useState<StockMovementWithRelations[]>([]);
  const [scrapItems, setScrapItems] = useState<ScrapItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [selectedItem, setSelectedItem] = useState<string | null>(null);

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

  const filteredMovements = selectedItem
    ? movements.filter((m) => m.scrap_item_id === selectedItem)
    : movements;

  function openInternalModal() {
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

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  return (
    <div className="space-y-5 animate-fade-in">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Stock Inventory & Movements</h2>
          <p className="text-sm text-slate-500">
            Current scrap warehouse inventory with inward purchases, internal generation, and production consumption.
          </p>
        </div>

        <Button onClick={openInternalModal} className="bg-purple-600 hover:bg-purple-700 text-white">
          <Sparkles size={16} /> Add Internal Scrap (No Purchase)
        </Button>
      </div>

      {/* Stock summary cards */}
      {summary.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Boxes size={40} />}
            title="No stock data yet"
            description="Stock will appear here once transactions are completed or internal scrap is added"
            action={
              <Button onClick={openInternalModal}><Plus size={16} /> Add Internal Scrap</Button>
            }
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
                  </div>
                </div>
              );
            })}
          </div>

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
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {filteredMovements.map((m) => {
                      const isInternal = (m.reference || '').startsWith('Internal:');

                      return (
                        <tr key={m.id} className="border-b border-slate-50 hover:bg-slate-50/50 transition-colors">
                          <td className="px-4 py-3 text-slate-600 text-xs">{formatDateTime(m.created_at)}</td>
                          <td className="px-4 py-3 font-semibold text-slate-900">{m.scrap_items?.name ?? '-'}</td>
                          <td className="px-4 py-3">
                            {m.type === 'inward' ? (
                              isInternal ? (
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
            <Button onClick={handleSaveInternalScrap} disabled={saving || !internalForm.quantity}>
              {saving ? <Spinner size={18} /> : 'Add Stock Inward'}
            </Button>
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
    </div>
  );
}
