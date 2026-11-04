import { useEffect, useState } from 'react';
import { TrendingUp, Package, ClipboardList, AlertCircle, DollarSign, Scale } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { StatCard } from '@/components/ui/Card';
import { Card } from '@/components/ui/Card';
import { Spinner } from '@/components/ui/Common';
import { Badge } from '@/components/ui/Common';
import { Transaction, Supplier, StockSummary } from '@/lib/types';
import { formatCurrency, formatWeight, formatDate, STATUS_LABELS, STATUS_COLORS } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import type { PageKey } from '@/components/Layout';

interface DashboardData {
  totalTransactions: number;
  activeTransactions: number;
  completedTransactions: number;
  totalSuppliers: number;
  totalScrapValue: number;
  totalWeight: number;
  pendingRequests: number;
  recentTransactions: (Transaction & { suppliers?: Supplier })[];
  stockSummary: StockSummary[];
}

export function DashboardPage({ onNavigate }: { onNavigate: (page: PageKey) => void }) {
  const { profile } = useAuth();
  const [data, setData] = useState<DashboardData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    async function load() {
      const [txRes, supplierRes, stockRes] = await Promise.all([
        supabase.from('transactions').select('*, suppliers(name)').order('created_at', { ascending: false }).limit(10),
        supabase.from('suppliers').select('id', { count: 'exact', head: true }),
        supabase.from('stock_summary').select('*'),
      ]);

      const transactions = (txRes.data ?? []) as (Transaction & { suppliers?: Supplier })[];
      const completed = transactions.filter((t) => t.status === 'completed');
      const active = transactions.filter((t) => t.status !== 'completed' && t.status !== 'cancelled');
      const pending = transactions.filter((t) => t.status === 'request_received');
      const totalValue = completed.reduce((sum, t) => sum + Number(t.total_amount), 0);
      const totalWeight = completed.reduce((sum, t) => sum + Number(t.final_weight), 0);

      setData({
        totalTransactions: transactions.length,
        activeTransactions: active.length,
        completedTransactions: completed.length,
        totalSuppliers: supplierRes.count ?? 0,
        totalScrapValue: totalValue,
        totalWeight: totalWeight,
        pendingRequests: pending.length,
        recentTransactions: transactions.slice(0, 5),
        stockSummary: (stockRes.data ?? []) as StockSummary[],
      });
      setLoading(false);
    }
    load();
  }, []);

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  if (!data) return null;

  return (
    <div className="space-y-6 animate-fade-in">
      <div>
        <h2 className="text-xl font-bold text-slate-900">
          Welcome back, {profile?.full_name || 'User'}
        </h2>
        <p className="text-sm text-slate-500 mt-1">Here's what's happening with your scrap operations today</p>
      </div>

      {/* Stats grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Total Collection Loads"
          value={data.totalTransactions}
          icon={<ClipboardList size={22} />}
          trend={`${data.activeTransactions} active loads`}
        />
        <StatCard
          label="Completed Loads"
          value={data.completedTransactions}
          icon={<TrendingUp size={22} />}
          trend={`${data.pendingRequests} pending requests`}
          color="text-emerald-600"
        />
        <StatCard
          label="Total Scrap Value"
          value={formatCurrency(data.totalScrapValue)}
          icon={<DollarSign size={22} />}
          color="text-blue-600"
        />
        <StatCard
          label="Total Weight Processed"
          value={formatWeight(data.totalWeight)}
          icon={<Scale size={22} />}
          color="text-amber-600"
        />
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent transactions */}
        <div className="lg:col-span-2">
          <Card
            title="Recent Collection Loads"
            action={
              <button
                onClick={() => onNavigate('transactions')}
                className="text-sm text-blue-600 hover:text-blue-700 font-medium"
              >
                View all loads
              </button>
            }
          >
            {data.recentTransactions.length === 0 ? (
              <div className="py-10 text-center">
                <ClipboardList className="mx-auto text-slate-300" size={32} />
                <p className="text-sm text-slate-400 mt-2">No transactions yet</p>
              </div>
            ) : (
              <div className="space-y-2">
                {data.recentTransactions.map((tx) => (
                  <div
                    key={tx.id}
                    className="flex items-center justify-between p-3 rounded-lg hover:bg-slate-50 transition-colors cursor-pointer"
                    onClick={() => onNavigate('transactions')}
                  >
                    <div className="flex items-center gap-3">
                      <div className="w-10 h-10 rounded-lg bg-slate-100 flex items-center justify-center">
                        <Package size={18} className="text-slate-500" />
                      </div>
                      <div>
                        <p className="text-sm font-medium text-slate-900">{tx.transaction_number}</p>
                        <p className="text-xs text-slate-500">
                          {tx.suppliers?.name ?? 'Unknown'} - {formatDate(tx.request_date)}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="text-sm font-medium text-slate-700">
                        {tx.status === 'completed' ? formatCurrency(Number(tx.total_amount)) : '-'}
                      </span>
                      <Badge className={STATUS_COLORS[tx.status]}>
                        {STATUS_LABELS[tx.status]}
                      </Badge>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        {/* Stock summary */}
        <div>
          <Card
            title="Current Stock"
            action={
              <button
                onClick={() => onNavigate('stock')}
                className="text-sm text-blue-600 hover:text-blue-700 font-medium"
              >
                Details
              </button>
            }
          >
            {data.stockSummary.length === 0 ? (
              <div className="py-10 text-center">
                <AlertCircle className="mx-auto text-slate-300" size={32} />
                <p className="text-sm text-slate-400 mt-2">No stock data</p>
              </div>
            ) : (
              <div className="space-y-3">
                {data.stockSummary.slice(0, 6).map((item) => (
                  <div key={item.scrap_item_id} className="flex items-center justify-between">
                    <span className="text-sm text-slate-700">{item.scrap_item_name}</span>
                    <span className={`text-sm font-medium ${Number(item.current_stock) > 0 ? 'text-slate-900' : 'text-slate-400'}`}>
                      {formatWeight(Number(item.current_stock))}
                    </span>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>
      </div>
    </div>
  );
}
