import { useEffect, useState } from 'react';
import { Recycle, LogOut, Menu, X, LayoutDashboard, Truck, Package, Users, ClipboardList, Boxes, Factory, Target, CreditCard, UserCog, RotateCcw, Layers } from 'lucide-react';
import { useAuth } from '@/context/AuthContext';
import { ROLE_LABELS } from '@/lib/utils';
import { UserRole } from '@/lib/types';
import { hasPermission } from '@/lib/permissions';

export type PageKey =
  | 'dashboard'
  | 'transactions'
  | 'returns'
  | 'payments'
  | 'suppliers'
  | 'scrap-items'
  | 'vehicles'
  | 'stock'
  | 'production'
  | 'extrusion'
  | 'targets'
  | 'users';

interface NavItem {
  key: PageKey;
  label: string;
  icon: typeof LayoutDashboard;
  roles: UserRole[];
}

const NAV_ITEMS: NavItem[] = [
  { key: 'dashboard', label: 'Dashboard', icon: LayoutDashboard, roles: ['management', 'scrap_controller', 'production'] },
  { key: 'transactions', label: 'Collection Loads', icon: ClipboardList, roles: ['management', 'scrap_controller'] },
  { key: 'returns', label: 'Return Management', icon: RotateCcw, roles: ['management', 'scrap_controller'] },
  { key: 'payments', label: 'Payments & Ledger', icon: CreditCard, roles: ['management', 'scrap_controller'] },
  { key: 'suppliers', label: 'Suppliers', icon: Users, roles: ['management', 'scrap_controller'] },
  { key: 'scrap-items', label: 'Scrap Items', icon: Package, roles: ['management', 'scrap_controller'] },
  { key: 'vehicles', label: 'Vehicles', icon: Truck, roles: ['management', 'scrap_controller'] },
  { key: 'stock', label: 'Stock Overview', icon: Boxes, roles: ['management', 'scrap_controller', 'production'] },
  { key: 'production', label: 'Casting & Production', icon: Factory, roles: ['management', 'production'] },
  { key: 'extrusion', label: 'Extrusion Production', icon: Layers, roles: ['management', 'production'] },
  { key: 'targets', label: 'Supplier Targets', icon: Target, roles: ['management'] },
  { key: 'users', label: 'User Management', icon: UserCog, roles: ['management'] },
];

interface LayoutProps {
  currentPage: PageKey;
  onNavigate: (page: PageKey) => void;
  children: React.ReactNode;
}

export function Layout({ currentPage, onNavigate, children }: LayoutProps) {
  const { profile, signOut } = useAuth();
  const [sidebarOpen, setSidebarOpen] = useState(false);

  const visibleItems = NAV_ITEMS.filter((item) => {
    return hasPermission(profile, item.key, 'view');
  });

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (!event.altKey || event.ctrlKey || event.metaKey) return;
      const target = event.target as HTMLElement | null;
      if (target && ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName)) return;
      const num = event.key === '0' ? 10 : parseInt(event.key, 10);
      if (Number.isNaN(num) || num < 1 || num > visibleItems.length) return;
      event.preventDefault();
      onNavigate(visibleItems[num - 1].key);
      setSidebarOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [visibleItems, onNavigate]);

  const navContent = (
    <nav className="space-y-1">
      {visibleItems.map((item) => {
        const Icon = item.icon;
        const active = currentPage === item.key;
        return (
          <button
            key={item.key}
            onClick={() => {
              onNavigate(item.key);
              setSidebarOpen(false);
            }}
            className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-lg text-sm font-medium transition-all ${
              active
                ? 'bg-slate-900 text-white shadow-sm'
                : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
            }`}
          >
            <Icon size={18} className={active ? 'text-emerald-400' : ''} />
            <span className="flex-1 text-left">{item.label}</span>
          </button>
        );
      })}
    </nav>
  );

  const headerContent = (
    <div className="flex items-center justify-between px-4 lg:px-8 h-16 bg-white border-b border-slate-200">
      <div className="flex items-center gap-3">
        <button
          onClick={() => setSidebarOpen(true)}
          className="lg:hidden p-2 rounded-lg text-slate-500 hover:bg-slate-100"
        >
          <Menu size={20} />
        </button>
        <h1 className="text-lg font-semibold text-slate-900">
          {NAV_ITEMS.find((item) => item.key === currentPage)?.label ?? 'User Management'}
        </h1>
      </div>
      <div className="flex items-center gap-4">
        <div className="text-right hidden sm:block">
          <p className="text-sm font-medium text-slate-900">{profile?.full_name || 'User'}</p>
          <p className="text-xs text-slate-400">{profile ? ROLE_LABELS[profile.role] : ''}</p>
        </div>
        <div className="w-9 h-9 rounded-full bg-slate-900 text-white flex items-center justify-center text-sm font-medium">
          {(profile?.full_name || 'U').charAt(0).toUpperCase()}
        </div>
        <button
          onClick={signOut}
          className="p-2 rounded-lg text-slate-400 hover:bg-slate-100 hover:text-red-600 transition-colors"
          title="Sign out"
        >
          <LogOut size={18} />
        </button>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Desktop sidebar */}
      <aside className="hidden lg:flex flex-col w-64 bg-white border-r border-slate-200 fixed h-screen">
        <div className="flex items-center gap-3 px-5 h-16 border-b border-slate-100">
          <div className="p-2 bg-slate-900 rounded-lg">
            <Recycle className="text-emerald-400" size={20} />
          </div>
          <span className="text-lg font-bold text-slate-900">ScrapFlow</span>
        </div>
        <div className="flex-1 overflow-y-auto p-3 scrollbar-thin">{navContent}</div>
        <div className="p-3 border-t border-slate-100">
          <p className="text-xs text-slate-400 px-3.5">Scrap Management System</p>
        </div>
      </aside>

      {/* Mobile sidebar */}
      {sidebarOpen && (
        <div className="lg:hidden fixed inset-0 z-40">
          <div className="absolute inset-0 bg-slate-900/40 backdrop-blur-sm" onClick={() => setSidebarOpen(false)} />
          <aside className="absolute left-0 top-0 bottom-0 w-64 bg-white flex flex-col animate-fade-in">
            <div className="flex items-center justify-between px-5 h-16 border-b border-slate-100">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-slate-900 rounded-lg">
                  <Recycle className="text-emerald-400" size={20} />
                </div>
                <span className="text-lg font-bold text-slate-900">ScrapFlow</span>
              </div>
              <button onClick={() => setSidebarOpen(false)} className="p-2 rounded-lg text-slate-400 hover:bg-slate-100">
                <X size={20} />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto p-3 scrollbar-thin">{navContent}</div>
          </aside>
        </div>
      )}

      {/* Main content */}
      <div className="flex-1 lg:ml-64 flex flex-col min-h-screen">
        {headerContent}
        <main className="flex-1 p-4 lg:p-8 overflow-x-hidden">{children}</main>
      </div>
    </div>
  );
}
