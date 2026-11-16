import { useEffect, useState } from 'react';
import { Plus, Package, Pencil, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { ScrapItem } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { Field, Input, Select } from '@/components/ui/Form';
import { Badge, EmptyState, Spinner, ConfirmDialog } from '@/components/ui/Common';
import { formatCurrency } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { hasPermission } from '@/lib/permissions';

export function ScrapItemsPage() {
  const { profile } = useAuth();
  const canCreate = hasPermission(profile, 'scrap-items', 'create');
  const canEdit = hasPermission(profile, 'scrap-items', 'edit');
  const canDelete = hasPermission(profile, 'scrap-items', 'delete');
  const [items, setItems] = useState<ScrapItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<ScrapItem | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', price_per_kg: '0', is_active: true });
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    const { data } = await supabase.from('scrap_items').select('*').order('name', { ascending: true });
    setItems((data ?? []) as ScrapItem[]);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  function openAdd() {
    if (!canCreate) return;
    setEditing(null);
    setForm({ name: '', price_per_kg: '0', is_active: true });
    setModalOpen(true);
  }

  function openEdit(item: ScrapItem) {
    if (!canEdit) return;
    setEditing(item);
    setForm({ name: item.name, price_per_kg: String(item.price_per_kg), is_active: item.is_active });
    setModalOpen(true);
  }

  async function handleSave() {
    if (editing ? !canEdit : !canCreate) return;
    setSaving(true);
    const payload = { name: form.name, price_per_kg: parseFloat(form.price_per_kg) || 0, is_active: form.is_active };
    if (editing) {
      await supabase.from('scrap_items').update(payload).eq('id', editing.id);
    } else {
      await supabase.from('scrap_items').insert(payload);
    }
    setSaving(false);
    setModalOpen(false);
    load();
  }

  async function handleDelete() {
    if (!deleteId || !canDelete) return;
    await supabase.from('scrap_items').delete().eq('id', deleteId);
    setDeleteId(null);
    load();
  }

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">{items.length} scrap items</p>
        {canCreate && <Button onClick={openAdd}><Plus size={18} /> Add Scrap Item</Button>}
      </div>

      {items.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Package size={40} />}
            title="No scrap items yet"
            description="Add scrap types like Profile, Sheet, Concrete Cube, Bus Plate, Cable, etc."
            action={canCreate ? <Button onClick={openAdd}><Plus size={18} /> Add Scrap Item</Button> : undefined}
          />
        </Card>
      ) : (
        <Card>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-slate-100 text-left">
                  <th className="px-4 py-3 font-medium text-slate-500">Item Name</th>
                  <th className="px-4 py-3 font-medium text-slate-500">Price per kg</th>
                  <th className="px-4 py-3 font-medium text-slate-500">Status</th>
                  <th className="px-4 py-3 font-medium text-slate-500 text-right">Actions</th>
                </tr>
              </thead>
              <tbody>
                {items.map((item) => (
                  <tr key={item.id} className="border-b border-slate-50 hover:bg-slate-50/50 transition-colors">
                    <td className="px-4 py-3">
                      <div className="flex items-center gap-3">
                        <div className="w-9 h-9 rounded-lg bg-slate-100 flex items-center justify-center">
                          <Package size={16} className="text-slate-500" />
                        </div>
                        <span className="font-medium text-slate-900">{item.name}</span>
                      </div>
                    </td>
                    <td className="px-4 py-3 text-slate-700">{formatCurrency(Number(item.price_per_kg))}</td>
                    <td className="px-4 py-3">
                      <Badge className={item.is_active ? 'bg-emerald-100 text-emerald-800 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}>
                        {item.is_active ? 'Active' : 'Inactive'}
                      </Badge>
                    </td>
                    <td className="px-4 py-3">
                      <div className="flex justify-end gap-1">
                        {canEdit && <button onClick={() => openEdit(item)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"><Pencil size={16} /></button>}
                        {canDelete && <button onClick={() => setDeleteId(item.id)} className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors"><Trash2 size={16} /></button>}
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Scrap Item' : 'Add Scrap Item'}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            {(editing ? canEdit : canCreate) && <Button onClick={handleSave} disabled={saving}>{saving ? <Spinner size={18} /> : 'Save'}</Button>}
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Item Name" hint="e.g. Profile, Sheet, Concrete Cube, Bus Plate, Cable">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Scrap item name" />
          </Field>
          <Field label="Price per kg (INR)">
            <Input type="number" step="0.01" value={form.price_per_kg} onChange={(e) => setForm({ ...form, price_per_kg: e.target.value })} placeholder="0.00" />
          </Field>
          <Field label="Status">
            <Select value={form.is_active ? 'true' : 'false'} onChange={(e) => setForm({ ...form, is_active: e.target.value === 'true' })}>
              <option value="true">Active</option>
              <option value="false">Inactive</option>
            </Select>
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={canDelete && !!deleteId}
        title="Delete Scrap Item"
        message="Are you sure you want to delete this scrap item?"
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
        confirmLabel="Delete"
      />
    </div>
  );
}
