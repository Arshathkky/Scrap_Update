import { useEffect, useMemo, useState } from 'react';
import { Layers, Plus, CheckCircle2, Factory, Recycle, RefreshCw } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { CastingBatchRun, ScrapItem } from '@/lib/types';
import { useAuth } from '@/context/AuthContext';
import { hasPermission } from '@/lib/permissions';
import { formatDateTime, formatWeight } from '@/lib/utils';
import { Card, StatCard } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Badge, EmptyState, Spinner } from '@/components/ui/Common';

interface ExtrusionRun {
  id: string;
  run_number: string;
  casting_batch_id: string;
  casting_batch_number: string;
  billet_type: string;
  die_number: string;
  billet_input_kg: number;
  finished_output_kg: number;
  scrap_output_kg: number;
  scrap_item_id: string;
  scrap_item_name: string;
  quality_grade: string;
  notes: string;
  created_at: string;
}

const LOCAL_EXTRUSION_KEY = 'scrap_extrusion_runs_v1';
const LOCAL_CASTING_RUNS_KEY = 'scrap_casting_batch_runs_v1';

export function ExtrusionPage() {
  const { user, profile } = useAuth();
  const canCreate = hasPermission(profile, 'extrusion', 'create') || hasPermission(profile, 'production', 'create');
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [modalOpen, setModalOpen] = useState(false);
  const [castingRuns, setCastingRuns] = useState<CastingBatchRun[]>([]);
  const [scrapItems, setScrapItems] = useState<ScrapItem[]>([]);
  const [runs, setRuns] = useState<ExtrusionRun[]>(() => {
    try {
      const saved = localStorage.getItem(LOCAL_EXTRUSION_KEY);
      return saved ? JSON.parse(saved) : [];
    } catch {
      return [];
    }
  });

  const [form, setForm] = useState({
    casting_batch_id: '',
    billet_type: 'Cable',
    die_number: '',
    billet_input_kg: '',
    finished_output_kg: '',
    scrap_output_kg: '',
    scrap_item_id: '',
    quality_grade: 'Grade A (Prime)',
    notes: '',
  });

  async function loadData() {
    setLoading(true);
    const [runsRes, siRes] = await Promise.all([
      supabase.from('casting_batch_runs').select('*').order('created_at', { ascending: false }),
      supabase.from('scrap_items').select('*').eq('is_active', true).order('name'),
    ]);

    let loadedRuns = (runsRes.data ?? []) as CastingBatchRun[];
    if (loadedRuns.length === 0) {
      try {
        const local = localStorage.getItem(LOCAL_CASTING_RUNS_KEY);
        if (local) loadedRuns = JSON.parse(local);
      } catch {
        // ignore
      }
    }
    setCastingRuns(loadedRuns);
    setScrapItems((siRes.data ?? []) as ScrapItem[]);
    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  const extrusionReadyBillets = useMemo(
    () => castingRuns.filter((r) => r.status === 'moved_to_extrusion' || Number(r.billet_output_kg || 0) > 0),
    [castingRuns],
  );

  const summary = useMemo(() => {
    const totalInput = runs.reduce((s, r) => s + r.billet_input_kg, 0);
    const totalFinished = runs.reduce((s, r) => s + r.finished_output_kg, 0);
    const totalScrap = runs.reduce((s, r) => s + r.scrap_output_kg, 0);
    const avgYield = totalInput > 0 ? (totalFinished / totalInput) * 100 : 0;
    return { totalRuns: runs.length, totalInput, totalFinished, totalScrap, avgYield };
  }, [runs]);

  function openNewRun(batch?: CastingBatchRun) {
    const defaultScrapId = scrapItems.find((s) => s.name.toLowerCase().includes('but end') || s.name.toLowerCase().includes('profile'))?.id
      || scrapItems[0]?.id
      || '';
    setForm({
      casting_batch_id: batch?.id || '',
      billet_type: batch?.notes?.split('•')?.[1]?.trim() || 'Cable',
      die_number: '',
      billet_input_kg: batch?.billet_output_kg ? String(batch.billet_output_kg) : '',
      finished_output_kg: '',
      scrap_output_kg: '',
      scrap_item_id: defaultScrapId,
      quality_grade: 'Grade A (Prime)',
      notes: '',
    });
    setModalOpen(true);
  }

  async function handleSaveRun() {
    if (!canCreate) return;
    const inputKg = parseFloat(form.billet_input_kg) || 0;
    const finishedKg = parseFloat(form.finished_output_kg) || 0;
    const scrapKg = parseFloat(form.scrap_output_kg) || 0;
    if (inputKg <= 0 || finishedKg < 0) return;

    setSaving(true);
    const selectedBatch = castingRuns.find((r) => r.id === form.casting_batch_id);
    const selectedScrap = scrapItems.find((s) => s.id === form.scrap_item_id);
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');

    const newRun: ExtrusionRun = {
      id: `ext-${Date.now()}`,
      run_number: `EXT-${dateStr}-${Math.floor(100 + Math.random() * 900)}`,
      casting_batch_id: selectedBatch?.id || '',
      casting_batch_number: selectedBatch?.batch_number || 'Direct Billet',
      billet_type: form.billet_type,
      die_number: form.die_number.trim() || '-',
      billet_input_kg: inputKg,
      finished_output_kg: finishedKg,
      scrap_output_kg: scrapKg,
      scrap_item_id: form.scrap_item_id,
      scrap_item_name: selectedScrap?.name || 'Extrusion Scrap',
      quality_grade: form.quality_grade,
      notes: form.notes.trim(),
      created_at: new Date().toISOString(),
    };

    if (scrapKg > 0 && form.scrap_item_id) {
      await supabase.from('stock_movements').insert({
        scrap_item_id: form.scrap_item_id,
        type: 'inward',
        quantity: scrapKg,
        reference: `Extrusion Output: ${newRun.run_number} (${newRun.casting_batch_number})`,
        created_by: user?.id,
      });
    }

    const updated = [newRun, ...runs];
    setRuns(updated);
    try {
      localStorage.setItem(LOCAL_EXTRUSION_KEY, JSON.stringify(updated));
    } catch {
      // ignore
    }

    setSaving(false);
    setModalOpen(false);
  }

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Extrusion Production</h2>
          <p className="text-sm text-slate-500">
            Track billets moved from Casting, die/profile output, recovery yield, and extrusion scrap returned to stock.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button variant="outline" size="sm" onClick={loadData}>
            <RefreshCw size={15} /> Refresh
          </Button>
          {canCreate && (
            <Button onClick={() => openNewRun()}>
              <Plus size={16} /> Log Extrusion Run
            </Button>
          )}
        </div>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard label="Extrusion Runs" value={summary.totalRuns} icon={<Factory size={20} />} />
        <StatCard label="Total Billet Input" value={formatWeight(summary.totalInput)} icon={<Layers size={20} className="text-blue-600" />} color="text-blue-700" />
        <StatCard label="Finished Profile Output" value={formatWeight(summary.totalFinished)} trend={`Avg Yield: ${summary.avgYield.toFixed(1)}%`} icon={<CheckCircle2 size={20} className="text-emerald-600" />} color="text-emerald-700" />
        <StatCard label="Extrusion Scrap to Stock" value={formatWeight(summary.totalScrap)} icon={<Recycle size={20} className="text-amber-600" />} color="text-amber-700" />
      </div>

      {/* Billets from Casting */}
      <Card title="Billets Available from Casting" subtitle="Casting batches moved to extrusion or with unloaded billet output">
        {extrusionReadyBillets.length === 0 ? (
          <p className="text-sm text-slate-400 py-4 text-center">No casting billets moved to extrusion yet.</p>
        ) : (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-3">
            {extrusionReadyBillets.slice(0, 6).map((batch) => (
              <div key={batch.id} className="rounded-xl border border-slate-200 bg-slate-50 p-3 space-y-2 text-xs">
                <div className="flex items-center justify-between">
                  <span className="font-bold text-slate-900">{batch.batch_number}</span>
                  <Badge className={batch.status === 'moved_to_extrusion' ? 'bg-emerald-100 text-emerald-800' : 'bg-blue-100 text-blue-800'}>
                    {batch.status === 'moved_to_extrusion' ? 'Moved to Extrusion' : 'Unloaded'}
                  </Badge>
                </div>
                <p className="text-slate-600">
                  Billet Output: <strong className="text-slate-900">{formatWeight(Number(batch.billet_output_kg || batch.total_weight_kg))}</strong>
                </p>
                {canCreate && (
                  <Button size="sm" variant="outline" className="w-full h-7 text-xs" onClick={() => openNewRun(batch)}>
                    Extrude This Batch
                  </Button>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Extrusion Runs Table */}
      <Card title="Extrusion Production Logs">
        {runs.length === 0 ? (
          <EmptyState
            icon={<Layers size={40} />}
            title="No extrusion runs recorded yet"
            description="Click 'Log Extrusion Run' or select a casting batch above to record extrusion output."
          />
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-left text-xs font-semibold text-slate-600">
                  <th className="px-3 py-2.5">Date</th>
                  <th className="px-3 py-2.5">Run #</th>
                  <th className="px-3 py-2.5">Source Batch</th>
                  <th className="px-3 py-2.5">Billet / Die</th>
                  <th className="px-3 py-2.5 text-right">Billet Input</th>
                  <th className="px-3 py-2.5 text-right">Finished Output</th>
                  <th className="px-3 py-2.5 text-right">Scrap Returned</th>
                  <th className="px-3 py-2.5 text-right">Yield %</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {runs.map((r) => {
                  const yPct = r.billet_input_kg > 0 ? (r.finished_output_kg / r.billet_input_kg) * 100 : 0;
                  return (
                    <tr key={r.id} className="hover:bg-slate-50/50">
                      <td className="px-3 py-2.5 text-xs text-slate-500">{formatDateTime(r.created_at)}</td>
                      <td className="px-3 py-2.5 font-bold text-slate-900">{r.run_number}</td>
                      <td className="px-3 py-2.5 text-xs text-slate-700">{r.casting_batch_number}</td>
                      <td className="px-3 py-2.5 text-xs">
                        <span className="font-semibold text-slate-800">{r.billet_type}</span>
                        <span className="block text-slate-400">Die: {r.die_number} • {r.quality_grade}</span>
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold">{formatWeight(r.billet_input_kg)}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-emerald-700">{formatWeight(r.finished_output_kg)}</td>
                      <td className="px-3 py-2.5 text-right text-amber-700">
                        {r.scrap_output_kg > 0 ? `${formatWeight(r.scrap_output_kg)} (${r.scrap_item_name})` : '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-blue-700">{yPct.toFixed(1)}%</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title="Log Extrusion Production Run"
        subtitle="Record finished profile output and return extrusion scrap back into warehouse stock"
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button onClick={handleSaveRun} disabled={saving || !(parseFloat(form.billet_input_kg) > 0)}>
              {saving ? <Spinner size={16} /> : 'Save Extrusion Run'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Source Casting Batch (Optional)">
              <Select
                value={form.casting_batch_id}
                onChange={(e) => {
                  const b = castingRuns.find((r) => r.id === e.target.value);
                  setForm({
                    ...form,
                    casting_batch_id: e.target.value,
                    ...(b?.billet_output_kg ? { billet_input_kg: String(b.billet_output_kg) } : {}),
                  });
                }}
              >
                <option value="">Direct / Unlinked Billet</option>
                {extrusionReadyBillets.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.batch_number} ({formatWeight(Number(b.billet_output_kg || b.total_weight_kg))})
                  </option>
                ))}
              </Select>
            </Field>
            <Field label="Billet Type">
              <Input
                value={form.billet_type}
                onChange={(e) => setForm({ ...form, billet_type: e.target.value })}
                placeholder="e.g. Cable, ULR, Ladder"
              />
            </Field>
            <Field label="Die Number / Profile">
              <Input
                value={form.die_number}
                onChange={(e) => setForm({ ...form, die_number: e.target.value })}
                placeholder="e.g. DIE-104 / 6mm"
              />
            </Field>
            <Field label="Quality Grade">
              <Select
                value={form.quality_grade}
                onChange={(e) => setForm({ ...form, quality_grade: e.target.value })}
              >
                <option value="Grade A (Prime)">Grade A (Prime)</option>
                <option value="Grade B (Commercial)">Grade B (Commercial)</option>
                <option value="Re-melt / Hold">Re-melt / Hold</option>
              </Select>
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <Field label="Billet Input (kg)">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.billet_input_kg}
                onChange={(e) => setForm({ ...form, billet_input_kg: e.target.value })}
                placeholder="0.00"
              />
            </Field>
            <Field label="Finished Output (kg)">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.finished_output_kg}
                onChange={(e) => setForm({ ...form, finished_output_kg: e.target.value })}
                placeholder="0.00"
              />
            </Field>
            <Field label="Extrusion Scrap (kg)">
              <Input
                type="number"
                min="0"
                step="0.01"
                value={form.scrap_output_kg}
                onChange={(e) => setForm({ ...form, scrap_output_kg: e.target.value })}
                placeholder="0.00"
              />
            </Field>
          </div>

          {parseFloat(form.scrap_output_kg) > 0 && (
            <Field label="Return Extrusion Scrap to Stock As">
              <Select
                value={form.scrap_item_id}
                onChange={(e) => setForm({ ...form, scrap_item_id: e.target.value })}
              >
                {scrapItems.map((si) => (
                  <option key={si.id} value={si.id}>{si.name}</option>
                ))}
              </Select>
            </Field>
          )}

          <Field label="Notes">
            <Textarea
              value={form.notes}
              onChange={(e) => setForm({ ...form, notes: e.target.value })}
              rows={2}
              placeholder="Press line, operator, remarks..."
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
