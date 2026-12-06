import { useEffect, useMemo, useRef, useState } from 'react';
import { RotateCcw, Package, Truck, CheckCircle2, Clock, RefreshCw, Download, Filter, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { ReturnStatus, TransactionWithRelations } from '@/lib/types';
import { useAuth } from '@/context/AuthContext';
import { hasPermission } from '@/lib/permissions';
import { formatDate, formatWeight } from '@/lib/utils';
import { exportHtmlElementToPdf } from '@/lib/pdfExport';
import { Card, StatCard } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input, Select } from '@/components/ui/Form';
import { Badge, EmptyState, Spinner } from '@/components/ui/Common';

const RETURN_STATUS_LABELS: Record<ReturnStatus, string> = {
  pending: 'Pending Return',
  loaded: 'Return Loaded',
  returned: 'Returned to Supplier',
};

const RETURN_STATUS_COLORS: Record<ReturnStatus, string> = {
  pending: 'bg-amber-100 text-amber-800',
  loaded: 'bg-blue-100 text-blue-800',
  returned: 'bg-emerald-100 text-emerald-800',
};

export function ReturnsPage() {
  const { profile } = useAuth();
  const canEdit = hasPermission(profile, 'returns', 'edit') || hasPermission(profile, 'transactions', 'edit');
  const [transactions, setTransactions] = useState<TransactionWithRelations[]>([]);
  const [loading, setLoading] = useState(true);
  const [savingId, setSavingId] = useState<string | null>(null);
  const [exportingPdf, setExportingPdf] = useState(false);

  // Advanced Filters
  const [supplierFilter, setSupplierFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'all' | ReturnStatus>('all');
  const [typeFilter, setTypeFilter] = useState<'all' | 'return' | 'bag'>('all');
  const [dateFrom, setDateFrom] = useState<string>('');
  const [dateTo, setDateTo] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [error, setError] = useState<string | null>(null);
  const reportRef = useRef<HTMLDivElement>(null);

  async function loadReturns() {
    setLoading(true);
    setError(null);
    const { data, error: fetchError } = await supabase
      .from('transactions')
      .select('*, suppliers(name, phone), vehicles(vehicle_number, type)')
      .order('request_date', { ascending: false });

    if (fetchError) {
      setError(fetchError.message || 'Could not load return items.');
      setTransactions([]);
      setLoading(false);
      return;
    }

    const all = (data ?? []) as TransactionWithRelations[];
    const withReturns = all.filter((tx) => {
      if (tx.status === 'cancelled') return false;
      const hasTotals = Number(tx.total_return || 0) > 0 || Number(tx.total_bag || 0) > 0;
      const hasItemReturns = (tx.transaction_items || []).some(
        (item) => Number(item.return_weight || 0) > 0 || Number(item.bag_weight || 0) > 0,
      );
      return hasTotals || hasItemReturns;
    });

    setTransactions(withReturns);
    setLoading(false);
  }

  useEffect(() => {
    loadReturns();
  }, []);

  const supplierOptions = useMemo(() => {
    const map = new Map<string, string>();
    transactions.forEach((tx) => {
      const id = tx.suppliers?.id || tx.supplier_id;
      const name = tx.suppliers?.name || 'Unknown Supplier';
      if (id) map.set(id, name);
    });
    return Array.from(map.entries())
      .map(([id, name]) => ({ id, name }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [transactions]);

  const filtered = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return transactions.filter((tx) => {
      const supId = tx.suppliers?.id || tx.supplier_id;
      if (supplierFilter !== 'all' && supId !== supplierFilter) return false;
      if (statusFilter !== 'all' && (tx.return_status || 'pending') !== statusFilter) return false;

      const returnItems = (tx.transaction_items || []).filter(
        (item) => Number(item.return_weight || 0) > 0 || Number(item.bag_weight || 0) > 0,
      );
      const totalReturnKg = returnItems.length > 0
        ? returnItems.reduce((s, it) => s + Number(it.return_weight || 0), 0)
        : Number(tx.total_return || 0);
      const totalBagKg = returnItems.length > 0
        ? returnItems.reduce((s, it) => s + Number(it.bag_weight || 0), 0)
        : Number(tx.total_bag || 0);

      if (typeFilter === 'return' && totalReturnKg <= 0) return false;
      if (typeFilter === 'bag' && totalBagKg <= 0) return false;

      const txDate = (tx.request_date || tx.created_at || '').slice(0, 10);
      if (dateFrom && txDate < dateFrom) return false;
      if (dateTo && txDate > dateTo) return false;

      if (q) {
        const hay = [
          tx.transaction_number,
          tx.suppliers?.name,
          tx.vehicles?.vehicle_number,
          ...returnItems.map((i) => i.scrap_items?.name),
        ]
          .filter(Boolean)
          .join(' ')
          .toLowerCase();
        if (!hay.includes(q)) return false;
      }

      return true;
    });
  }, [transactions, supplierFilter, statusFilter, typeFilter, dateFrom, dateTo, searchQuery]);

  const summary = useMemo(() => {
    let pending = 0;
    let loaded = 0;
    let returned = 0;
    let totalReturnKg = 0;
    let totalBagKg = 0;

    filtered.forEach((tx) => {
      const st = tx.return_status || 'pending';
      if (st === 'loaded') loaded += 1;
      else if (st === 'returned') returned += 1;
      else pending += 1;

      const returnItems = (tx.transaction_items || []).filter(
        (item) => Number(item.return_weight || 0) > 0 || Number(item.bag_weight || 0) > 0,
      );
      totalReturnKg += returnItems.length > 0
        ? returnItems.reduce((s, it) => s + Number(it.return_weight || 0), 0)
        : Number(tx.total_return || 0);
      totalBagKg += returnItems.length > 0
        ? returnItems.reduce((s, it) => s + Number(it.bag_weight || 0), 0)
        : Number(tx.total_bag || 0);
    });

    return { total: filtered.length, pending, loaded, returned, totalReturnKg, totalBagKg };
  }, [filtered]);

  const hasActiveFilters = supplierFilter !== 'all'
    || statusFilter !== 'all'
    || typeFilter !== 'all'
    || Boolean(dateFrom)
    || Boolean(dateTo)
    || Boolean(searchQuery.trim());

  function clearFilters() {
    setSupplierFilter('all');
    setStatusFilter('all');
    setTypeFilter('all');
    setDateFrom('');
    setDateTo('');
    setSearchQuery('');
  }

  async function updateReturnStatus(txId: string, nextStatus: ReturnStatus) {
    if (!canEdit) return;
    setSavingId(txId);
    setError(null);
    const updates: Record<string, unknown> = {
      return_status: nextStatus,
      return_loaded_at: nextStatus === 'loaded' || nextStatus === 'returned' ? new Date().toISOString() : null,
    };
    const { error: updateError } = await supabase
      .from('transactions')
      .update(updates)
      .eq('id', txId);

    if (updateError) {
      setError(updateError.message || 'Could not update return status.');
      setSavingId(null);
      return;
    }

    setTransactions((current) =>
      current.map((tx) =>
        tx.id === txId
          ? {
              ...tx,
              return_status: nextStatus,
              return_loaded_at: updates.return_loaded_at as string | null,
            }
          : tx,
      ),
    );
    setSavingId(null);
  }

  async function handleDownloadPdf() {
    if (!reportRef.current || filtered.length === 0) return;
    setExportingPdf(true);
    try {
      const supName = supplierFilter === 'all'
        ? 'all-suppliers'
        : (supplierOptions.find((s) => s.id === supplierFilter)?.name || 'supplier').replace(/[^a-z0-9]+/gi, '-').toLowerCase();
      await exportHtmlElementToPdf(reportRef.current, `return-report-${supName}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not export PDF report.');
    } finally {
      setExportingPdf(false);
    }
  }

  if (loading) {
    return (
      <div className="py-20">
        <Spinner size={32} />
      </div>
    );
  }

  const selectedSupplierLabel = supplierFilter === 'all'
    ? 'All Suppliers'
    : supplierOptions.find((s) => s.id === supplierFilter)?.name || 'Selected Supplier';

  return (
    <div className="space-y-6 animate-fade-in">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Return Management</h2>
          <p className="text-sm text-slate-500">
            Filter by supplier, date range, or status to see total returns &amp; bags and export a PDF report.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            size="sm"
            onClick={handleDownloadPdf}
            disabled={exportingPdf || filtered.length === 0}
          >
            {exportingPdf ? <Spinner size={15} /> : <Download size={15} />}
            {exportingPdf ? 'Generating PDF...' : 'Download PDF Report'}
          </Button>
          <Button variant="outline" size="sm" onClick={loadReturns}>
            <RefreshCw size={15} /> Refresh
          </Button>
        </div>
      </div>

      {/* Advanced Filters Bar */}
      <Card>
        <div className="space-y-3">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-2 text-xs font-semibold text-slate-700">
              <Filter size={14} className="text-slate-500" />
              <span>Advanced Filters</span>
            </div>
            {hasActiveFilters && (
              <button
                type="button"
                onClick={clearFilters}
                className="text-xs text-red-600 hover:underline flex items-center gap-1"
              >
                <X size={13} /> Clear filters
              </button>
            )}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-6 gap-3">
            <Select value={supplierFilter} onChange={(e) => setSupplierFilter(e.target.value)} aria-label="Filter by supplier">
              <option value="all">All Suppliers ({supplierOptions.length})</option>
              {supplierOptions.map((s) => (
                <option key={s.id} value={s.id}>{s.name}</option>
              ))}
            </Select>
            <Select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value as 'all' | ReturnStatus)} aria-label="Filter by return status">
              <option value="all">All Statuses</option>
              <option value="pending">Pending Return</option>
              <option value="loaded">Return Loaded</option>
              <option value="returned">Returned to Supplier</option>
            </Select>
            <Select value={typeFilter} onChange={(e) => setTypeFilter(e.target.value as 'all' | 'return' | 'bag')} aria-label="Filter by return type">
              <option value="all">Return &amp; Bags</option>
              <option value="return">Has Return Scrap</option>
              <option value="bag">Has Bags</option>
            </Select>
            <Input type="date" value={dateFrom} onChange={(e) => setDateFrom(e.target.value)} aria-label="From date" />
            <Input type="date" value={dateTo} onChange={(e) => setDateTo(e.target.value)} aria-label="To date" />
            <Input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search load, vehicle, item..."
              aria-label="Search returns"
            />
          </div>
        </div>
      </Card>

      {error && (
        <div className="rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700" role="alert">
          {error}
        </div>
      )}

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <StatCard
          label="Filtered Return Loads"
          value={summary.total}
          trend={`Pending ${summary.pending} • Loaded ${summary.loaded} • Returned ${summary.returned}`}
          icon={<Package size={20} />}
        />
        <StatCard
          label="Total Return Weight"
          value={formatWeight(summary.totalReturnKg)}
          trend={selectedSupplierLabel}
          icon={<RotateCcw size={20} className="text-red-600" />}
          color="text-red-700"
        />
        <StatCard
          label="Total Bag Weight"
          value={formatWeight(summary.totalBagKg)}
          trend={selectedSupplierLabel}
          icon={<Truck size={20} className="text-amber-600" />}
          color="text-amber-700"
        />
        <StatCard
          label="Completed Returns"
          value={summary.returned}
          trend={`${summary.loaded} loaded in vehicle`}
          icon={<CheckCircle2 size={20} className="text-emerald-600" />}
          color="text-emerald-700"
        />
      </div>

      {filtered.length === 0 ? (
        <EmptyState
          icon={<RotateCcw size={40} />}
          title="No return loads match your filters"
          description="Try clearing or adjusting the supplier, date range, or status filters."
        />
      ) : (
        <div className="space-y-4">
          {filtered.map((tx) => {
            const currentStatus: ReturnStatus = tx.return_status || 'pending';
            const returnItems = (tx.transaction_items || []).filter(
              (item) => Number(item.return_weight || 0) > 0 || Number(item.bag_weight || 0) > 0,
            );
            const totalReturnKg = returnItems.length > 0
              ? returnItems.reduce((s, it) => s + Number(it.return_weight || 0), 0)
              : Number(tx.total_return || 0);
            const totalBagKg = returnItems.length > 0
              ? returnItems.reduce((s, it) => s + Number(it.bag_weight || 0), 0)
              : Number(tx.total_bag || 0);

            return (
              <Card key={tx.id}>
                <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                  <div className="space-y-2 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-base font-bold text-slate-900">{tx.transaction_number}</span>
                      <Badge className={RETURN_STATUS_COLORS[currentStatus]}>
                        {RETURN_STATUS_LABELS[currentStatus]}
                      </Badge>
                      <span className="text-xs text-slate-500">
                        {formatDate(tx.request_date)} • {tx.suppliers?.name || 'Unknown Supplier'}
                        {tx.vehicles?.vehicle_number ? ` • Vehicle ${tx.vehicles.vehicle_number}` : ''}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-3 text-xs">
                      <span className="px-2.5 py-1 rounded-md bg-red-50 text-red-700 font-semibold">
                        Total Return: {formatWeight(totalReturnKg)}
                      </span>
                      <span className="px-2.5 py-1 rounded-md bg-amber-50 text-amber-800 font-semibold">
                        Total Bags: {formatWeight(totalBagKg)}
                      </span>
                      {tx.return_loaded_at && (
                        <span className="px-2.5 py-1 rounded-md bg-slate-100 text-slate-600">
                          Updated: {formatDate(tx.return_loaded_at)}
                        </span>
                      )}
                    </div>

                    {returnItems.length > 0 && (
                      <div className="pt-1 flex flex-wrap gap-2">
                        {returnItems.map((item) => (
                          <div
                            key={item.id}
                            className="text-xs px-2.5 py-1.5 rounded-lg border border-slate-200 bg-slate-50 text-slate-700"
                          >
                            <strong className="text-slate-900">{item.scrap_items?.name || 'Item'}</strong>
                            {Number(item.return_weight || 0) > 0 && (
                              <span className="ml-2 text-red-600">Return: {formatWeight(Number(item.return_weight))}</span>
                            )}
                            {Number(item.bag_weight || 0) > 0 && (
                              <span className="ml-2 text-amber-700">Bags: {formatWeight(Number(item.bag_weight))}</span>
                            )}
                          </div>
                        ))}
                      </div>
                    )}
                  </div>

                  {canEdit && (
                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      {currentStatus !== 'loaded' && (
                        <Button
                          size="sm"
                          variant="secondary"
                          disabled={savingId === tx.id}
                          onClick={() => updateReturnStatus(tx.id, 'loaded')}
                        >
                          <Truck size={14} /> Mark Return Loaded
                        </Button>
                      )}
                      {currentStatus !== 'returned' && (
                        <Button
                          size="sm"
                          disabled={savingId === tx.id}
                          onClick={() => updateReturnStatus(tx.id, 'returned')}
                        >
                          <CheckCircle2 size={14} /> Mark Returned
                        </Button>
                      )}
                      {currentStatus !== 'pending' && (
                        <Button
                          size="sm"
                          variant="outline"
                          disabled={savingId === tx.id}
                          onClick={() => updateReturnStatus(tx.id, 'pending')}
                        >
                          <Clock size={14} /> Reset Pending
                        </Button>
                      )}
                    </div>
                  )}
                </div>
              </Card>
            );
          })}
        </div>
      )}

      {/* Hidden Printable Report Container for PDF Export */}
      <div className="sr-only" aria-hidden="true">
        <div ref={reportRef} className="bg-white p-6 text-slate-900 space-y-4" style={{ width: '1040px' }}>
          <div className="border-b border-slate-300 pb-3 flex justify-between items-start">
            <div>
              <h1 className="text-xl font-bold text-slate-900">Return &amp; Bag Management Report</h1>
              <p className="text-xs text-slate-600 mt-1">
                Supplier: <strong>{selectedSupplierLabel}</strong>
                {statusFilter !== 'all' ? ` • Status: ${RETURN_STATUS_LABELS[statusFilter]}` : ''}
                {dateFrom || dateTo ? ` • Date: ${dateFrom || '...'} to ${dateTo || '...'}` : ''}
              </p>
            </div>
            <p className="text-xs text-slate-500">Generated: {new Date().toLocaleDateString('en-LK')}</p>
          </div>

          <div className="grid grid-cols-4 gap-3 text-xs">
            <div className="p-3 rounded border border-slate-200 bg-slate-50">
              <p className="text-slate-500">Total Loads</p>
              <p className="text-base font-bold">{summary.total}</p>
            </div>
            <div className="p-3 rounded border border-slate-200 bg-slate-50">
              <p className="text-slate-500">Total Return Weight</p>
              <p className="text-base font-bold text-red-700">{formatWeight(summary.totalReturnKg)}</p>
            </div>
            <div className="p-3 rounded border border-slate-200 bg-slate-50">
              <p className="text-slate-500">Total Bag Weight</p>
              <p className="text-base font-bold text-amber-700">{formatWeight(summary.totalBagKg)}</p>
            </div>
            <div className="p-3 rounded border border-slate-200 bg-slate-50">
              <p className="text-slate-500">Status Breakdown</p>
              <p className="text-xs font-semibold mt-1">P: {summary.pending} / L: {summary.loaded} / R: {summary.returned}</p>
            </div>
          </div>

          <table className="w-full text-xs border-collapse border border-slate-300">
            <thead>
              <tr className="bg-slate-100 text-left">
                <th className="border border-slate-300 px-2.5 py-2">Load #</th>
                <th className="border border-slate-300 px-2.5 py-2">Date</th>
                <th className="border border-slate-300 px-2.5 py-2">Supplier</th>
                <th className="border border-slate-300 px-2.5 py-2">Items Breakdown</th>
                <th className="border border-slate-300 px-2.5 py-2 text-right">Return (kg)</th>
                <th className="border border-slate-300 px-2.5 py-2 text-right">Bags (kg)</th>
                <th className="border border-slate-300 px-2.5 py-2">Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.map((tx) => {
                const returnItems = (tx.transaction_items || []).filter(
                  (item) => Number(item.return_weight || 0) > 0 || Number(item.bag_weight || 0) > 0,
                );
                const totalReturnKg = returnItems.length > 0
                  ? returnItems.reduce((s, it) => s + Number(it.return_weight || 0), 0)
                  : Number(tx.total_return || 0);
                const totalBagKg = returnItems.length > 0
                  ? returnItems.reduce((s, it) => s + Number(it.bag_weight || 0), 0)
                  : Number(tx.total_bag || 0);
                return (
                  <tr key={tx.id}>
                    <td className="border border-slate-300 px-2.5 py-2 font-semibold">{tx.transaction_number}</td>
                    <td className="border border-slate-300 px-2.5 py-2">{formatDate(tx.request_date)}</td>
                    <td className="border border-slate-300 px-2.5 py-2">{tx.suppliers?.name || '-'}</td>
                    <td className="border border-slate-300 px-2.5 py-2">
                      {returnItems.map((i) => `${i.scrap_items?.name || 'Item'} (Ret: ${Number(i.return_weight || 0).toFixed(2)}, Bag: ${Number(i.bag_weight || 0).toFixed(2)})`).join('; ') || '-'}
                    </td>
                    <td className="border border-slate-300 px-2.5 py-2 text-right font-semibold">{totalReturnKg.toFixed(2)}</td>
                    <td className="border border-slate-300 px-2.5 py-2 text-right font-semibold">{totalBagKg.toFixed(2)}</td>
                    <td className="border border-slate-300 px-2.5 py-2">{RETURN_STATUS_LABELS[tx.return_status || 'pending']}</td>
                  </tr>
                );
              })}
            </tbody>
            <tfoot>
              <tr className="bg-slate-100 font-bold">
                <td className="border border-slate-300 px-2.5 py-2" colSpan={4}>Total</td>
                <td className="border border-slate-300 px-2.5 py-2 text-right">{summary.totalReturnKg.toFixed(2)}</td>
                <td className="border border-slate-300 px-2.5 py-2 text-right">{summary.totalBagKg.toFixed(2)}</td>
                <td className="border border-slate-300 px-2.5 py-2"></td>
              </tr>
            </tfoot>
          </table>
        </div>
      </div>
    </div>
  );
}
