import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { UserRole } from '@/lib/types';
import { PermissionAction, PERMISSION_ACTIONS } from '@/lib/permissions';
import { useAuth } from '@/context/AuthContext';
import { Button } from '@/components/ui/Button';
import { Card } from '@/components/ui/Card';
import { Modal } from '@/components/ui/Modal';
import { Field, Input, Select } from '@/components/ui/Form';
import { Spinner } from '@/components/ui/Common';
import { UserCog, Plus, Trash2, Shield, Eye, EyeOff, Pencil } from 'lucide-react';
import { ROLE_LABELS } from '@/lib/utils';
import { api } from '@/lib/api';

const ALL_PERMISSIONS = [
  { key: 'dashboard', label: 'Dashboard', actions: ['view'] as PermissionAction[] },
  { key: 'transactions', label: 'Collection Loads', actions: [...PERMISSION_ACTIONS] },
  { key: 'returns', label: 'Return Management', actions: [...PERMISSION_ACTIONS] },
  { key: 'payments', label: 'Payments & Ledger', actions: [...PERMISSION_ACTIONS] },
  { key: 'suppliers', label: 'Suppliers', actions: [...PERMISSION_ACTIONS] },
  { key: 'scrap-items', label: 'Scrap Items', actions: [...PERMISSION_ACTIONS] },
  { key: 'vehicles', label: 'Vehicles', actions: [...PERMISSION_ACTIONS] },
  { key: 'stock', label: 'Stock Overview', actions: [...PERMISSION_ACTIONS] },
  { key: 'production', label: 'Casting & Production', actions: [...PERMISSION_ACTIONS] },
  { key: 'extrusion', label: 'Extrusion Production', actions: [...PERMISSION_ACTIONS] },
  { key: 'targets', label: 'Supplier Targets', actions: [...PERMISSION_ACTIONS] },
];

interface UserRecord {
  id: string;
  email: string;
  full_name: string;
  role: UserRole;
  permissions: string[];
  permissions_configured?: boolean;
  created_at: string;
}

const ACTION_LABELS: Record<PermissionAction, string> = {
  view: 'View',
  create: 'Create',
  edit: 'Edit',
  delete: 'Delete',
};

const ROLE_COLOR: Record<UserRole, string> = {
  management: 'bg-purple-100 text-purple-700',
  scrap_controller: 'bg-blue-100 text-blue-700',
  production: 'bg-emerald-100 text-emerald-700',
};

export function UserManagementPage() {
  const { profile: currentProfile, user: currentUser } = useAuth();
  const [users, setUsers] = useState<UserRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [createOpen, setCreateOpen] = useState(false);
  const [editingUser, setEditingUser] = useState<UserRecord | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [showPassword, setShowPassword] = useState(false);

  const [form, setForm] = useState({
    email: '',
    full_name: '',
    password: '',
    role: 'scrap_controller' as UserRole,
    permissions: [] as string[],
  });

  async function loadUsers() {
    setLoading(true);
    const { data } = await supabase.from('users').select('*').order('created_at', { ascending: false });
    setUsers((data ?? []) as UserRecord[]);
    setLoading(false);
  }

  useEffect(() => { loadUsers(); }, []);

  function togglePermission(section: string, action: PermissionAction) {
    const key = `${section}:${action}`;
    setForm(f => ({
      ...f,
      permissions: (() => {
        const existing = f.permissions.includes(section)
          ? ALL_PERMISSIONS.flatMap((permission) => permission.actions.map((permissionAction) => `${permission.key}:${permissionAction}`))
          : f.permissions;
        return existing.includes(key)
          ? existing.filter(permission => permission !== key)
          : [...existing, key];
      })(),
    }));
  }

  function selectAll() {
    setForm(f => ({
      ...f,
      permissions: ALL_PERMISSIONS.flatMap((permission) => permission.actions.map((action) => `${permission.key}:${action}`)),
    }));
  }

  function clearAll() {
    setForm(f => ({ ...f, permissions: [] }));
  }

  function openCreate() {
    setEditingUser(null);
    setError(null);
    setForm({ email: '', full_name: '', password: '', role: 'scrap_controller', permissions: [] });
    setCreateOpen(true);
  }

  function openEdit(user: UserRecord) {
    const permissions = user.permissions.includes('*')
      ? []
      : user.permissions.flatMap((permission) => {
        if (permission.includes(':')) return [permission];
        const section = ALL_PERMISSIONS.find((candidate) => candidate.key === permission);
        return section ? section.actions.map((action) => `${section.key}:${action}`) : [];
      });
    setEditingUser(user);
    setError(null);
    setForm({
      email: user.email,
      full_name: user.full_name,
      password: '',
      role: user.role,
      permissions,
    });
    setCreateOpen(true);
  }

  async function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    setError(null);
    if (currentProfile?.role !== 'management') {
      setError('Only management can manage users');
      return;
    }

    if (editingUser) {
      setSaving(true);
      const { error: updateError } = await supabase.from('users').update({
        role: form.role,
        permissions: form.role === 'management' ? [] : form.permissions,
        permissions_configured: true,
      }).eq('id', editingUser.id);
      setSaving(false);
      if (updateError) {
        setError(`Could not update user permissions: ${updateError.message}`);
        return;
      }
      setCreateOpen(false);
      setEditingUser(null);
      loadUsers();
      return;
    }

    if (!form.email || !form.password || !form.full_name) {
      setError('Email, full name, and password are required');
      return;
    }
    if (form.password.length < 6) {
      setError('Password must be at least 6 characters');
      return;
    }
    setSaving(true);
    // Use the register endpoint via supabase.auth.signUp
    const { error: createError } = await api.auth.createUser({
      email: form.email,
      password: form.password,
      full_name: form.full_name,
      role: form.role,
      permissions: form.permissions,
      permissions_configured: true,
    });
    if (createError) {
      setError(createError.message || 'Could not create user');
      setSaving(false);
      return;
    }
    setSaving(false);
    setCreateOpen(false);
    setEditingUser(null);
    setForm({ email: '', full_name: '', password: '', role: 'scrap_controller', permissions: [] });
    loadUsers();
  }

  async function handleDelete(id: string, email: string) {
    if (currentProfile?.role !== 'management') return;
    if (!confirm(`Delete user ${email}? This cannot be undone.`)) return;
    const { error: deleteError } = await supabase.from('users').delete().eq('id', id);
    if (deleteError) {
      setError(`Could not delete user: ${deleteError.message}`);
      return;
    }
    loadUsers();
  }

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  return (
    <div className="space-y-5 animate-fade-in">
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-xl font-semibold text-slate-900">User Management</h2>
          <p className="text-sm text-slate-500 mt-0.5">Admin-only: create users and assign section permissions</p>
        </div>
        <Button onClick={openCreate}>
          <Plus size={16} /> Add User
        </Button>
      </div>

      <Card>
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b border-slate-100">
                <th className="text-left py-3 px-4 font-semibold text-slate-600">User</th>
                <th className="text-left py-3 px-4 font-semibold text-slate-600">Role</th>
                <th className="text-left py-3 px-4 font-semibold text-slate-600">Allowed Sections</th>
                <th className="text-left py-3 px-4 font-semibold text-slate-600">Created</th>
                <th className="py-3 px-4" />
              </tr>
            </thead>
            <tbody>
              {users.map(u => (
                <tr key={u.id} className="border-b border-slate-50 hover:bg-slate-50/50">
                  <td className="py-3 px-4">
                    <p className="font-medium text-slate-900">{u.full_name}</p>
                    <p className="text-xs text-slate-400">{u.email}</p>
                  </td>
                  <td className="py-3 px-4">
                    <span className={`px-2 py-0.5 rounded-full text-xs font-medium ${ROLE_COLOR[u.role] || 'bg-slate-100 text-slate-600'}`}>
                      {ROLE_LABELS[u.role] || u.role}
                    </span>
                  </td>
                  <td className="py-3 px-4">
                    {u.role === 'management' ? (
                      <span className="flex items-center gap-1 text-xs text-purple-600 font-medium">
                        <Shield size={12} /> Full Access
                      </span>
                    ) : (u.permissions?.length > 0) ? (
                      <div className="flex flex-wrap gap-1">
                        {ALL_PERMISSIONS.map((section) => {
                          const allowed = section.actions.filter((action) =>
                            u.permissions.includes(section.key) || u.permissions.includes(`${section.key}:${action}`)
                          );
                          return allowed.length > 0 ? (
                            <span key={section.key} className="px-1.5 py-0.5 bg-slate-100 text-slate-600 rounded text-xs">
                              {section.label}: {allowed.map((action) => ACTION_LABELS[action]).join(', ')}
                            </span>
                          ) : null;
                        })}
                      </div>
                    ) : (
                      <span className="text-xs text-slate-400">No sections assigned</span>
                    )}
                  </td>
                  <td className="py-3 px-4 text-xs text-slate-400">
                    {new Date(u.created_at).toLocaleDateString('en-LK')}
                  </td>
                  <td className="py-3 px-4 text-right">
                    {u.role !== 'management' && (
                      <button
                        onClick={() => openEdit(u)}
                        className="p-1.5 text-slate-400 hover:text-blue-600 hover:bg-blue-50 rounded transition-colors mr-1"
                        title="Edit permissions"
                      >
                        <Pencil size={15} />
                      </button>
                    )}
                    <button
                      onClick={() => handleDelete(u.id, u.email)}
                      disabled={u.id === currentUser?.id}
                      className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded transition-colors"
                      title={u.id === currentUser?.id ? 'You cannot delete your own account' : 'Delete user'}
                    >
                      <Trash2 size={15} />
                    </button>
                  </td>
                </tr>
              ))}
              {users.length === 0 && (
                <tr>
                  <td colSpan={5} className="py-10 text-center text-slate-400">No users found</td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </Card>

      <Modal
        open={createOpen}
        onClose={() => { setCreateOpen(false); setEditingUser(null); setError(null); }}
        title={editingUser ? `Edit Permissions: ${editingUser.full_name}` : 'Create New User'}
      >
        <form onSubmit={handleCreate} className="space-y-4">
          {error && <div className="p-3 bg-red-50 border border-red-200 rounded text-sm text-red-700">{error}</div>}
          {!editingUser && (
            <>
              <Field label="Full Name">
                <Input value={form.full_name} onChange={e => setForm(f => ({ ...f, full_name: e.target.value }))} placeholder="Employee full name" required />
              </Field>
              <Field label="Email">
                <Input type="email" value={form.email} onChange={e => setForm(f => ({ ...f, email: e.target.value }))} placeholder="user@company.com" required />
              </Field>
              <Field label="Password">
                <div className="relative">
                  <Input
                    type={showPassword ? 'text' : 'password'}
                    value={form.password}
                    onChange={e => setForm(f => ({ ...f, password: e.target.value }))}
                    placeholder="Min 6 characters"
                    required
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(s => !s)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600"
                  >
                    {showPassword ? <EyeOff size={16} /> : <Eye size={16} />}
                  </button>
                </div>
              </Field>
            </>
          )}
          <Field label="Role">
            <Select
              value={form.role}
              disabled={editingUser?.role === 'management'}
              onChange={e => setForm(f => ({ ...f, role: e.target.value as UserRole }))}
            >
              <option value="scrap_controller">Scrap Controller</option>
              <option value="production">Production</option>
              <option value="management">Management (Full Access)</option>
            </Select>
          </Field>

          {form.role !== 'management' && (
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium text-slate-700">Section Action Permissions</label>
                <div className="flex gap-2">
                  <button type="button" onClick={selectAll} className="text-xs text-emerald-600 hover:underline">All</button>
                  <span className="text-slate-300">|</span>
                  <button type="button" onClick={clearAll} className="text-xs text-red-500 hover:underline">None</button>
                </div>
              </div>
              <div className="overflow-x-auto border border-slate-200 rounded-lg">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="bg-slate-50 text-slate-600">
                      <th className="text-left px-3 py-2">Section</th>
                      {PERMISSION_ACTIONS.map((action) => <th key={action} className="px-2 py-2">{ACTION_LABELS[action]}</th>)}
                    </tr>
                  </thead>
                  <tbody>
                    {ALL_PERMISSIONS.map((section) => (
                      <tr key={section.key} className="border-t border-slate-100">
                        <td className="px-3 py-2 font-medium text-slate-700">{section.label}</td>
                        {PERMISSION_ACTIONS.map((action) => (
                          <td key={action} className="text-center px-2 py-2">
                            {section.actions.includes(action) && (
                              <input
                                type="checkbox"
                                checked={form.permissions.includes(section.key) || form.permissions.includes(`${section.key}:${action}`)}
                                onChange={() => togglePermission(section.key, action)}
                                className="w-4 h-4 rounded accent-emerald-600"
                                aria-label={`${ACTION_LABELS[action]} ${section.label}`}
                              />
                            )}
                          </td>
                        ))}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          <div className="flex gap-3 pt-2">
            <Button type="button" variant="outline" onClick={() => { setCreateOpen(false); setEditingUser(null); }} className="flex-1">Cancel</Button>
            <Button type="submit" className="flex-1" disabled={saving}>
              {saving ? <Spinner size={16} /> : <><UserCog size={16} /> {editingUser ? 'Save Permissions' : 'Create User'}</>}
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
