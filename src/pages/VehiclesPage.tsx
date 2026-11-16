import { useEffect, useState } from 'react';
import { Plus, Truck, Pencil, Trash2 } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { Vehicle, VehicleType } from '@/lib/types';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { Field, Input, Select } from '@/components/ui/Form';
import { Badge, EmptyState, Spinner, ConfirmDialog } from '@/components/ui/Common';
import { VEHICLE_TYPE_LABELS, formatCurrency } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import { hasPermission } from '@/lib/permissions';

export function VehiclesPage() {
  const { profile } = useAuth();
  const canCreate = hasPermission(profile, 'vehicles', 'create');
  const canEdit = hasPermission(profile, 'vehicles', 'edit');
  const canDelete = hasPermission(profile, 'vehicles', 'delete');
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [loading, setLoading] = useState(true);
  const [modalOpen, setModalOpen] = useState(false);
  const [editing, setEditing] = useState<Vehicle | null>(null);
  const [deleteId, setDeleteId] = useState<string | null>(null);
  const [form, setForm] = useState({ vehicle_number: '', driver_name: '', driver_phone: '', type: 'owned' as VehicleType, hire_cost: '' });
  const [saving, setSaving] = useState(false);

  async function load() {
    setLoading(true);
    const { data } = await supabase.from('vehicles').select('*').order('created_at', { ascending: false });
    setVehicles((data ?? []) as Vehicle[]);
    setLoading(false);
  }

  useEffect(() => { load(); }, []);

  function openAdd() {
    if (!canCreate) return;
    setEditing(null);
    setForm({ vehicle_number: '', driver_name: '', driver_phone: '', type: 'owned', hire_cost: '' });
    setModalOpen(true);
  }

  function openEdit(v: Vehicle) {
    if (!canEdit) return;
    setEditing(v);
    setForm({
      vehicle_number: v.vehicle_number,
      driver_name: v.driver_name ?? '',
      driver_phone: v.driver_phone ?? '',
      type: v.type,
      hire_cost: v.hire_cost ? String(v.hire_cost) : '',
    });
    setModalOpen(true);
  }

  async function handleSave() {
    if (editing ? !canEdit : !canCreate) return;
    setSaving(true);
    const payload = {
      vehicle_number: form.vehicle_number,
      driver_name: form.driver_name || null,
      driver_phone: form.driver_phone || null,
      type: form.type,
      hire_cost: form.type === 'hired' ? (parseFloat(form.hire_cost) || 0) : null,
    };
    if (editing) {
      await supabase.from('vehicles').update(payload).eq('id', editing.id);
    } else {
      await supabase.from('vehicles').insert(payload);
    }
    setSaving(false);
    setModalOpen(false);
    load();
  }

  async function handleDelete() {
    if (!deleteId || !canDelete) return;
    await supabase.from('vehicles').delete().eq('id', deleteId);
    setDeleteId(null);
    load();
  }

  const typeBadgeColors: Record<VehicleType, string> = {
    owned: 'bg-emerald-100 text-emerald-800 border-emerald-200',
    hired: 'bg-amber-100 text-amber-800 border-amber-200',
    supplier: 'bg-blue-100 text-blue-800 border-blue-200',
  };

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <p className="text-sm text-slate-500">{vehicles.length} vehicles</p>
        {canCreate && <Button onClick={openAdd}><Plus size={18} /> Add Vehicle</Button>}
      </div>

      {vehicles.length === 0 ? (
        <Card>
          <EmptyState
            icon={<Truck size={40} />}
            title="No vehicles yet"
            description="Add owned, hired, or supplier vehicles used for scrap collection"
            action={canCreate ? <Button onClick={openAdd}><Plus size={18} /> Add Vehicle</Button> : undefined}
          />
        </Card>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-4">
          {vehicles.map((v) => (
            <Card key={v.id} className="hover:shadow-md transition-shadow">
              <div className="p-5">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center">
                      <Truck size={18} className="text-slate-500" />
                    </div>
                    <div>
                      <h3 className="text-base font-semibold text-slate-900">{v.vehicle_number}</h3>
                      <Badge className={`mt-1 ${typeBadgeColors[v.type]}`}>{VEHICLE_TYPE_LABELS[v.type]}</Badge>
                    </div>
                  </div>
                  {(canEdit || canDelete) && (
                    <div className="flex gap-1">
                      {canEdit && <button onClick={() => openEdit(v)} className="p-1.5 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-slate-700 transition-colors"><Pencil size={16} /></button>}
                      {canDelete && <button onClick={() => setDeleteId(v.id)} className="p-1.5 rounded-lg text-slate-400 hover:bg-red-50 hover:text-red-600 transition-colors"><Trash2 size={16} /></button>}
                    </div>
                  )}
                </div>
                <div className="mt-4 space-y-1.5 text-sm">
                  {v.driver_name && <p className="text-slate-600">Driver: <span className="text-slate-900 font-medium">{v.driver_name}</span></p>}
                  {v.driver_phone && <p className="text-slate-600">Phone: <span className="text-slate-900 font-medium">{v.driver_phone}</span></p>}
                  {v.type === 'hired' && v.hire_cost != null && (
                    <div className="pt-2 border-t border-slate-100">
                      <p className="text-slate-600">
                        Unique Hire Rate:{' '}
                        <span className="text-amber-700 font-semibold">{formatCurrency(Number(v.hire_cost))}</span>
                      </p>
                      <p className="text-xs text-slate-400 mt-0.5">
                        Applied when load weight ≥ 5,500 kg (Loads &lt; 5,500 kg charged at LKR 15/kg)
                      </p>
                    </div>
                  )}
                </div>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={modalOpen}
        onClose={() => setModalOpen(false)}
        title={editing ? 'Edit Vehicle' : 'Add Vehicle'}
        footer={
          <>
            <Button variant="outline" onClick={() => setModalOpen(false)}>Cancel</Button>
            {(editing ? canEdit : canCreate) && <Button onClick={handleSave} disabled={saving}>{saving ? <Spinner size={18} /> : 'Save'}</Button>}
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Vehicle Number">
            <Input value={form.vehicle_number} onChange={(e) => setForm({ ...form, vehicle_number: e.target.value })} placeholder="e.g. KA01AB1234" />
          </Field>
          <Field label="Vehicle Type">
            <Select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as VehicleType })}>
              <option value="owned">Owned</option>
              <option value="hired">Hired</option>
              <option value="supplier">Supplier</option>
            </Select>
          </Field>
          <Field label="Driver Name">
            <Input value={form.driver_name} onChange={(e) => setForm({ ...form, driver_name: e.target.value })} placeholder="Driver name" />
          </Field>
          <Field label="Driver Phone">
            <Input value={form.driver_phone} onChange={(e) => setForm({ ...form, driver_phone: e.target.value })} placeholder="Phone number" />
          </Field>
          {form.type === 'hired' && (
            <Field
              label="Unique Hire Rate (LKR)"
              hint="Fixed unique rate applied when net load weight is 5,500 kg or greater (Loads < 5,500 kg auto-calculate at LKR 15 per kg)"
            >
              <Input type="number" step="0.01" value={form.hire_cost} onChange={(e) => setForm({ ...form, hire_cost: e.target.value })} placeholder="e.g. 85000.00" />
            </Field>
          )}
        </div>
      </Modal>

      <ConfirmDialog
        open={canDelete && !!deleteId}
        title="Delete Vehicle"
        message="Are you sure you want to delete this vehicle?"
        onConfirm={handleDelete}
        onCancel={() => setDeleteId(null)}
        confirmLabel="Delete"
      />
    </div>
  );
}
