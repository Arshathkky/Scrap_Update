import { useEffect, useState } from 'react';
import { Plus, Users, Pencil, Trash2, Phone, MapPin, FileText } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Supplier } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { Field, Input, Textarea } from '@/components/ui/Form';
import { EmptyState, Spinner, ConfirmDialog } from '@/components/ui/Common';
import { formatDate } from '@/lib/utils';

export function SuppliersPage() {
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Supplier | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [form, setForm] = useState({ name: '', phone: '', address: '', gst_number: '', notes: '' });
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    const { data } = await supabase.from('suppliers').select('*').order('created_at', { ascending: false });
    setSuppliers((data ?? []) as Supplier[]);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  function openAdd() {
    setEditing(null);
    setForm({ name: '', phone: '', address: '', gst_number: '', notes: '' });
    setModalOpen(true);
  }

  function openEdit(s: Supplier) {
    setEditing(s);
    setForm({
      name: s.name,
      phone: s.phone ?? '',
      address: s.address ?? '',
      gst_number: s.gst_number ?? '',
      notes: s.notes ?? '',
    });
    setModalOpen(true);
  }

  async function handleSave() {
    setSaving(true);
    if (editing) {
      await supabase.from('suppliers').update(form).eq('id', editing.id);
    } else {
      await supabase.from('suppliers').insert(form);
    }
    setSaving(false);
    setModalOpen(false);
    load();
  }

  async function handleDelete() {
    if (!deleteId) return;
    await supabase.from('suppliers').delete().eq('id', deleteId);
    setDeleteId(null);
    load();
  }

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">{suppliers.length} suppliers registered</p>
        <Button onClick={openAdd}>
          <Plus size={18} /> Add Supplier
        </Button>
      </div>

      {suppliers.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Users size={40} />}
            title="No suppliers yet"
            description="Add suppliers who provide scrap to start tracking transactions"
            action={<Button onClick={openAdd}><Plus size={18} /> Add Supplier</Button>}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {suppliers.map((s) => (
            <Card key={s.id} className="hover:shadow-md transition-shadow">
              <div className="p-5">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center">
                      <Users size={18} className="text-slate-500" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">{s.name}</h3>
                      <p className="text-xs text-slate-400">Added {formatDate(s.created_at)}</p>
                    </div>
                  </div>
                  <div className="flex gap-1">
                    <button onClick={() => openEdit(s)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors">
                      <Pencil size={16} />
                    </button>
                    <button onClick={() => setDeleteId(s.id)} className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors">
                      <Trash2 size={16} />
                    </button>
                  </div>
                </div>
                <div className="mt-4 space-y-2">
                  {s.phone && (
                    <div className="flex items-center gap-2 text-sm text-slate-600">
                      <Phone size={15} className="text-slate-400" />
                      <span>{s.phone}</span>
                    </div>
                  )}
                  {s.address && (
                    <div className="flex items-center gap-2 text-sm text-slate-600">
                      <MapPin size={15} className="text-slate-400" />
                      <span className="line-clamp-1">{s.address}</span>
                    </div>
                  )}
                  {s.gst_number && (
                    <div className="flex items-center gap-2 text-sm text-slate-600">
                      <FileText size={15} className="text-slate-400" />
                      <span>{s.gst_number}</span>
                    </div>
                  )}
                </div>
                {s.notes && (
                  <p className="text-sm text-slate-500 mt-3 pt-3 border-t border-slate-100">{s.notes}</p>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Supplier' : 'Add Supplier'}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            <Button onClick={handleSave} disabled={saving}>{saving ? <Spinner size={18} /> : 'Save'}</Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Name">
            <Input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Supplier name" />
          </Field>
          <Field label="Phone">
            <Input value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} placeholder="Phone number" />
          </Field>
          <Field label="Address">
            <Textarea value={form.address} onChange={(e) => setForm({ ...form, address: e.target.value })} placeholder="Address" rows={2} />
          </Field>
          <Field label="GST Number">
            <Input value={form.gst_number} onChange={(e) => setForm({ ...form, gst_number: e.target.value })} placeholder="GST number" />
          </Field>
          <Field label="Notes">
            <Textarea value={form.notes} onChange={(e) => setForm({ ...form, notes: e.target.value })} placeholder="Additional notes" rows={2} />
          </Field>
        </div>
      </Modal>

      <ConfirmDialog
        open={!!deleteId}
        title="Delete Supplier"
        message="Are you sure you want to delete this supplier? This cannot be undone."
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
        confirmLabel="Delete"
      />
    </div>
  );
}
