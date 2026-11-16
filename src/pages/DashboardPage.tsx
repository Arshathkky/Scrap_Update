import { useEffect, useState, useMemo } from 'react';
import {
  TrendingUp, Package, ClipboardList, AlertCircle, DollarSign, Scale,
  Calendar, Filter, ArrowUpRight, ArrowDownRight, Truck, CheckCircle2, Clock
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { StatCard } from '@/components/ui/Card';
import { Card } from '@/components/ui/Card';
import { Spinner } from '@/components/ui/Common';
import { Badge } from '@/components/ui/Common';
import { Input, Select } from '@/components/ui/Form';
import { Button } from '@/components/ui/Button';
import { Transaction, Supplier, StockSummary } from '@/lib/types';
import { formatCurrency, formatWeight, formatDate, STATUS_LABELS, STATUS_COLORS } from '@/lib/utils';
import { useAuth } from '@/context/AuthContext';
import type { PageKey } from '@/components/Layout';

type DatePreset = 'all' | 'today' | 'this_week' | 'this_month' | 'last_30_days' | 'custom';

export function DashboardPage({ onNavigate }: { onNavigate: (page: PageKey) => void }) {
  const { profile } = useAuth();
  const [allTransactions, setAllTransactions] = useState<(Transaction & { suppliers?: Supplier })[]>([]);
  const [totalSuppliers, setTotalSuppliers] = useState<number>(0);
  const [stockSummary, setStockSummary] = useState<StockSummary[]>([]);
  const [loading, setLoading] = useState(true);

  // Date Range State
  const [datePreset, setDatePreset] = useState<DatePreset>('all');
  const [fromDate, setFromDate] = useState<string>('');
  const [toDate, setToDate] = useState<string>('');

  useEffect(() => {
    async function load() {
      setLoading(true);
      const [txRes, supplierRes, stockRes] = await Promise.all([
        supabase.from('transactions').select('*, suppliers(name)').order('created_at', { ascending: false }),
        supabase.from('suppliers').select('id', { count: 'exact', head: true }),
        supabase.from('stock_summary').select('*'),
      ]);

      setAllTransactions((txRes.data ?? []) as (Transaction & { suppliers?: Supplier })[]);
      setTotalSuppliers(supplierRes.count ?? 0);
      setStockSummary((stockRes.data ?? []) as StockSummary[]);
      setLoading(false);
    }
    load();
  }, []);

  // Compute active date boundaries based on preset
  const activeDateRange = useMemo(() => {
    const now = new Date();
    const todayStr = now.toISOString().slice(0, 10);

    if (datePreset === 'today') {
      return { start: todayStr, end: todayStr };
    }
    if (datePreset === 'this_week') {
      const day = now.getDay();
      const diffToMonday = (day === 0 ? -6 : 1) - day;
      const monday = new Date(now);
      monday.setDate(now.getDate() + diffToMonday);
      return { start: monday.toISOString().slice(0, 10), end: todayStr };
    }
    if (datePreset === 'this_month') {
      const firstDay = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-01`;
      return { start: firstDay, end: todayStr };
    }
    if (datePreset === 'last_30_days') {
      const past30 = new Date(now);
      past30.setDate(now.getDate() - 30);
      return { start: past30.toISOString().slice(0, 10), end: todayStr };
    }
    if (datePreset === 'custom') {
      return { start: fromDate, end: toDate };
    }
    return { start: '', end: '' };
  }, [datePreset, fromDate, toDate]);

  // Filtered transactions based on date range
  const filteredTransactions = useMemo(() => {
    if (!activeDateRange.start && !activeDateRange.end) {
      return allTransactions;
    }
    return allTransactions.filter((tx) => {
      const txDate = tx.request_date || (tx.created_at ? tx.created_at.slice(0, 10) : '');
      if (activeDateRange.start && txDate < activeDateRange.start) return false;
      if (activeDateRange.end && txDate > activeDateRange.end) return false;
      return true;
    });
  }, [allTransactions, activeDateRange]);

  // Aggregate Metrics from Filtered Transactions
  const metrics = useMemo(() => {
    const completed = filteredTransactions.filter((t) => t.status === 'completed');
    const active = filteredTransactions.filter((t) => t.status !== 'completed' && t.status !== 'cancelled');
    const pending = filteredTransactions.filter((t) => t.status === 'request_received');
    const totalValue = completed.reduce((sum, t) => sum + Number(t.total_amount || 0), 0);
    const totalWeight = completed.reduce((sum, t) => sum + Number(t.final_weight || t.common_weight || 0), 0);
    const totalHireCost = completed.reduce((sum, t) => sum + Number(t.hire_cost || 0), 0);

    return {
      totalLoads: filteredTransactions.length,
      activeLoads: active.length,
      completedLoads: completed.length,
      pendingRequests: pending.length,
      totalScrapValue: totalValue,
      totalWeight,
      totalHireCost,
      recentLoads: filteredTransactions.slice(0, 6),
    };
  }, [filteredTransactions]);

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Header & Date Range Filter Bar */}
      <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-white p-5 rounded-2xl border border-slate-200 shadow-sm">
        <div>
          <div className="flex items-center gap-2">
            <h2 className="text-xl font-bold text-slate-900">
              Welcome back, {profile?.full_name || 'Controller'}
            </h2>
            <span className="text-xs px-2.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 font-semibold">
              {profile?.role === 'scrap_controller' ? 'Scrap Controller' : profile?.role === 'management' ? 'Management' : 'Production'}
            </span>
          </div>
          <p className="text-sm text-slate-500 mt-1">Real-time scrap collection loads, weighbridge analytics, and casting operations</p>
        </div>

        {/* Date Range Controls */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="flex items-center gap-1 bg-slate-100 p-1 rounded-xl text-xs font-medium">
            <button
              onClick={() => setDatePreset('all')}
              className={`px-3 py-1.5 rounded-lg transition-all ${datePreset === 'all' ? 'bg-white text-slate-900 shadow-sm font-bold' : 'text-slate-600 hover:text-slate-900'}`}
            >
              All Time
            </button>
            <button
              onClick={() => setDatePreset('today')}
              className={`px-3 py-1.5 rounded-lg transition-all ${datePreset === 'today' ? 'bg-white text-slate-900 shadow-sm font-bold' : 'text-slate-600 hover:text-slate-900'}`}
            >
              Today
            </button>
            <button
              onClick={() => setDatePreset('this_week')}
              className={`px-3 py-1.5 rounded-lg transition-all ${datePreset === 'this_week' ? 'bg-white text-slate-900 shadow-sm font-bold' : 'text-slate-600 hover:text-slate-900'}`}
            >
              This Week
            </button>
            <button
              onClick={() => setDatePreset('this_month')}
              className={`px-3 py-1.5 rounded-lg transition-all ${datePreset === 'this_month' ? 'bg-white text-slate-900 shadow-sm font-bold' : 'text-slate-600 hover:text-slate-900'}`}
            >
              This Month
            </button>
            <button
              onClick={() => setDatePreset('custom')}
              className={`px-3 py-1.5 rounded-lg transition-all ${datePreset === 'custom' ? 'bg-white text-slate-900 shadow-sm font-bold' : 'text-slate-600 hover:text-slate-900'}`}
            >
              Custom
            </button>
          </div>

          {datePreset === 'custom' && (
            <div className="flex items-center gap-1.5 bg-slate-50 border border-slate-200 p-1 rounded-xl text-xs">
              <input
                type="date"
                value={fromDate}
                onChange={(e) => setFromDate(e.target.value)}
                className="px-2 py-1 rounded bg-white border border-slate-200 text-xs"
                placeholder="From"
              />
              <span className="text-slate-400">to</span>
              <input
                type="date"
                value={toDate}
                onChange={(e) => setToDate(e.target.value)}
                className="px-2 py-1 rounded bg-white border border-slate-200 text-xs"
                placeholder="To"
              />
            </div>
          )}
        </div>
      </div>

      {/* Stats grid */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Collection Loads"
          value={metrics.totalLoads}
          icon={<ClipboardList size={22} />}
          trend={`${metrics.activeLoads} active in period`}
        />
        <StatCard
          label="Completed Loads"
          value={metrics.completedLoads}
          icon={<CheckCircle2 size={22} />}
          trend={`${metrics.pendingRequests} pending weighbridge`}
          color="text-emerald-600"
        />
        <StatCard
          label="Scrap Value in Period"
          value={formatCurrency(metrics.totalScrapValue)}
          icon={<DollarSign size={22} />}
          trend={`Freight: ${formatCurrency(metrics.totalHireCost)}`}
          color="text-blue-600"
        />
        <StatCard
          label="Total Weighed Weight"
          value={formatWeight(metrics.totalWeight)}
          icon={<Scale size={22} />}
          color="text-amber-600"
          trend="Final scale 1/2 weight"
        />
      </div>

      {/* Main Content Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Recent collection loads */}
        <div className="lg:col-span-2">
          <Card
            title="Recent Collection Loads"
            subtitle={datePreset !== 'all' ? `Filtered by ${datePreset.replace('_', ' ')}` : 'Latest scrap loads'}
            action={
              <button
                onClick={() => onNavigate('transactions')}
                className="text-sm text-blue-600 hover:text-blue-700 font-semibold flex items-center gap-1"
              >
                <span>View all loads</span>
                <ArrowUpRight size={15} />
              </button>
            }
          >
            {metrics.recentLoads.length === 0 ? (
              <div className="py-12 text-center text-slate-400">
                <ClipboardList className="mx-auto text-slate-300 mb-2" size={36} />
                <p className="text-sm font-medium">No loads found for this date range</p>
                <p className="text-xs text-slate-400 mt-1">Try selecting "All Time" or adjusting the date filters</p>
              </div>
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left bg-slate-50 text-slate-600 text-xs font-semibold">
                      <th className="px-4 py-3">Load Number</th>
                      <th className="px-4 py-3">Supplier</th>
                      <th className="px-4 py-3">Date</th>
                      <th className="px-4 py-3 text-right">Net Weight</th>
                      <th className="px-4 py-3 text-right">Total Amount</th>
                      <th className="px-4 py-3">Status</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {metrics.recentLoads.map((tx) => (
                      <tr
                        key={tx.id}
                        className="hover:bg-slate-50/60 transition-colors cursor-pointer"
                        onClick={() => onNavigate('transactions')}
                      >
                        <td className="px-4 py-3 font-bold text-slate-900 flex items-center gap-1.5">
                          <Truck size={14} className="text-slate-400" />
                          <span>{tx.transaction_number}</span>
                        </td>
                        <td className="px-4 py-3 text-slate-700 font-medium">{tx.suppliers?.name ?? '-'}</td>
                        <td className="px-4 py-3 text-slate-500 text-xs">{formatDate(tx.request_date)}</td>
                        <td className="px-4 py-3 text-right font-medium text-slate-900">
                          {tx.final_weight ? formatWeight(Number(tx.final_weight)) : (tx.common_weight ? formatWeight(Number(tx.common_weight)) : '-')}
                        </td>
                        <td className="px-4 py-3 text-right font-bold text-emerald-700">
                          {tx.total_amount ? formatCurrency(Number(tx.total_amount)) : '-'}
                        </td>
                        <td className="px-4 py-3">
                          <Badge className={STATUS_COLORS[tx.status]}>{STATUS_LABELS[tx.status]}</Badge>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>

        {/* Current Available Stock Quick Overview */}
        <div>
          <Card
            title="Available Stock Overview"
            subtitle="Current warehouse scrap levels"
            action={
              <button
                onClick={() => onNavigate('stock')}
                className="text-sm text-blue-600 hover:text-blue-700 font-semibold"
              >
                Stock ledger
              </button>
            }
          >
            <div className="space-y-3">
              {stockSummary.slice(0, 6).map((item) => {
                const stock = Number(item.current_stock);
                return (
                  <div key={item.scrap_item_id} className="flex items-center justify-between p-2.5 rounded-xl bg-slate-50 hover:bg-slate-100 transition-colors">
                    <div className="flex items-center gap-2.5">
                      <div className="w-8 h-8 rounded-lg bg-white border border-slate-200 flex items-center justify-center text-slate-500">
                        <Package size={16} />
                      </div>
                      <span className="font-semibold text-xs text-slate-800">{item.scrap_item_name}</span>
                    </div>
                    <span className={`text-xs font-bold ${stock > 0 ? 'text-slate-900' : 'text-slate-400'}`}>
                      {formatWeight(stock)}
                    </span>
                  </div>
                );
              })}
            </div>
          </Card>
        </div>
      </div>
    </div>
  );
}
