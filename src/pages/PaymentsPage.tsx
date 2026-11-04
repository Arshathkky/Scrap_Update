import { useEffect, useState, useMemo } from 'react';
import {
  CreditCard, Plus, ArrowUpRight, ArrowDownLeft, Truck, Users,
  Filter, Search, CheckCircle2, Clock, AlertTriangle, FileText,
  DollarSign, Scale, Layers, ChevronRight, BarChart3,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  Payment, Supplier, Vehicle, Transaction, ScrapItem,
  PaymentEntityType, PaymentType, PaymentMode,
} from '@/lib/types';
import { useAuth } from '@/context/AuthContext';
import { formatCurrency, formatWeight, formatDate } from '@/lib/utils';
import { Card, StatCard } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Badge, Spinner, EmptyState } from '@/components/ui/Common';

const LOCAL_STORAGE_PAYMENTS_KEY = 'scrap_payments_ledger_v1';

export function PaymentsPage() {
  const { user } = useAuth();
  const [activeTab, setActiveTab] = useState<'supplier' | 'lorry' | 'load_analysis'>('supplier');
  const [payments, setPayments] = useState<Payment[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [scrapItems, setScrapItems] = useState<ScrapItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Modals
  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Filter states
  const [selectedSupplierFilter, setSelectedSupplierFilter] = useState<string>('all');
  const [selectedVehicleFilter, setSelectedVehicleFilter] = useState<string>('all');
  const [selectedItemFilter, setSelectedItemFilter] = useState<string>('all');
  const [dateFromFilter, setDateFromFilter] = useState<string>('');
  const [dateToFilter, setDateToFilter] = useState<string>('');

  // Payment form state
  const [paymentForm, setPaymentForm] = useState({
    entity_type: 'supplier' as PaymentEntityType,
    supplier_id: '',
    vehicle_id: '',
    transaction_id: '',
    payment_type: 'part' as PaymentType,
    amount: '',
    payment_mode: 'bank_transfer' as PaymentMode,
    reference: '',
    notes: '',
  });

  // Load data
  async function loadData() {
    setLoading(true);

    const [sRes, vRes, txRes, siRes] = await Promise.all([
      supabase.from('suppliers').select('*').order('name'),
      supabase.from('vehicles').select('*').order('vehicle_number'),
      supabase.from('transactions').select('*').order('created_at', { ascending: false }),
      supabase.from('scrap_items').select('*').order('name'),
    ]);

    setSuppliers((sRes.data ?? []) as Supplier[]);
    setVehicles((vRes.data ?? []) as Vehicle[]);
    setTransactions((txRes.data ?? []) as Transaction[]);
    setScrapItems((siRes.data ?? []) as ScrapItem[]);

    // Load payments from DB or fallback to localStorage
    const { data: dbPayments, error: pError } = await supabase
      .from('payments')
      .select('*, suppliers(name), vehicles(vehicle_number), transactions(transaction_number, total_amount, hire_cost)')
      .order('payment_date', { ascending: false });

    if (!pError && dbPayments) {
      setPayments(dbPayments as unknown as Payment[]);
    } else {
      // Fallback to localStorage
      try {
        const stored = localStorage.getItem(LOCAL_STORAGE_PAYMENTS_KEY);
        if (stored) {
          setPayments(JSON.parse(stored));
        } else {
          setPayments([]);
        }
      } catch (e) {
        setPayments([]);
      }
    }

    setLoading(false);
  }

  useEffect(() => {
    loadData();
  }, []);

  // Sync payments to localStorage as backup
  function persistPayments(newPayments: Payment[]) {
    setPayments(newPayments);
    try {
      localStorage.setItem(LOCAL_STORAGE_PAYMENTS_KEY, JSON.stringify(newPayments));
    } catch (e) {
      // ignore
    }
  }

  // Calculate totals per load
  const loadPaymentSummary = useMemo(() => {
    const map: Record<string, { totalPaidSupplier: number; totalPaidLorry: number }> = {};
    payments.forEach((p) => {
      if (p.transaction_id) {
        if (!map[p.transaction_id]) {
          map[p.transaction_id] = { totalPaidSupplier: 0, totalPaidLorry: 0 };
        }
        if (p.entity_type === 'supplier') {
          map[p.transaction_id].totalPaidSupplier += Number(p.amount) || 0;
        } else {
          map[p.transaction_id].totalPaidLorry += Number(p.amount) || 0;
        }
      }
    });
    return map;
  }, [payments]);

  // Filtered payments for Supplier Ledger
  const supplierLedger = useMemo(() => {
    return payments
      .filter((p) => p.entity_type === 'supplier')
      .filter((p) => selectedSupplierFilter === 'all' || p.supplier_id === selectedSupplierFilter)
      .filter((p) => !dateFromFilter || p.payment_date >= dateFromFilter)
      .filter((p) => !dateToFilter || p.payment_date <= dateToFilter);
  }, [payments, selectedSupplierFilter, dateFromFilter, dateToFilter]);

  // Filtered payments for Lorry Ledger
  const lorryLedger = useMemo(() => {
    return payments
      .filter((p) => p.entity_type === 'hire_lorry')
      .filter((p) => selectedVehicleFilter === 'all' || p.vehicle_id === selectedVehicleFilter)
      .filter((p) => !dateFromFilter || p.payment_date >= dateFromFilter)
      .filter((p) => !dateToFilter || p.payment_date <= dateToFilter);
  }, [payments, selectedVehicleFilter, dateFromFilter, dateToFilter]);

  // Load-Based Analysis Calculation
  const loadAnalysisData = useMemo(() => {
    return transactions
      .filter((tx) => tx.status !== 'cancelled')
      .filter((tx) => selectedSupplierFilter === 'all' || tx.supplier_id === selectedSupplierFilter)
      .filter((tx) => selectedVehicleFilter === 'all' || tx.vehicle_id === selectedVehicleFilter)
      .filter((tx) => !dateFromFilter || (tx.request_date && tx.request_date >= dateFromFilter))
      .filter((tx) => !dateToFilter || (tx.request_date && tx.request_date <= dateToFilter))
      .map((tx) => {
        const supplier = suppliers.find((s) => s.id === tx.supplier_id);
        const vehicle = vehicles.find((v) => v.id === tx.vehicle_id);

        const supplierWeight = Number(tx.final_weight || 0) + Number(tx.total_short || 0) + Number(tx.total_return || 0) + Number(tx.total_dust || 0);
        const finalWeight = Number(tx.final_weight || 0);
        const shortWeight = Number(tx.total_short || 0);
        const dustWeight = Number(tx.total_dust || 0);
        const returnWeight = Number(tx.total_return || 0);
        const hireCost = Number(tx.hire_cost || 0);
        const totalAmount = Number(tx.total_amount || 0);

        const shortagePct = supplierWeight > 0 ? (shortWeight / supplierWeight) * 100 : 0;
        const paidInfo = loadPaymentSummary[tx.id] || { totalPaidSupplier: 0, totalPaidLorry: 0 };
        const supplierBalance = Math.max(0, totalAmount - hireCost - paidInfo.totalPaidSupplier);
        const lorryBalance = Math.max(0, hireCost - paidInfo.totalPaidLorry);

        return {
          id: tx.id,
          loadNumber: tx.transaction_number,
          date: tx.request_date,
          supplierName: supplier?.name || 'Unknown',
          vehicleNumber: vehicle?.vehicle_number || (tx.vehicle_source === 'hired' ? 'Hired Lorry' : '-'),
          vehicleSource: tx.vehicle_source,
          supplierWeight,
          finalWeight,
          shortWeight,
          dustWeight,
          returnWeight,
          shortagePct,
          hireCost,
          totalAmount,
          supplierPaid: paidInfo.totalPaidSupplier,
          supplierBalance,
          lorryPaid: paidInfo.totalPaidLorry,
          lorryBalance,
          status: tx.status,
        };
      });
  }, [transactions, suppliers, vehicles, selectedSupplierFilter, selectedVehicleFilter, dateFromFilter, dateToFilter, loadPaymentSummary]);

  // Load Analysis Totals
  const loadAnalysisTotals = useMemo(() => {
    let totSupplierWeight = 0;
    let totFinalWeight = 0;
    let totShort = 0;
    let totDust = 0;
    let totReturn = 0;
    let totHire = 0;
    let totAmount = 0;
    let totSupplierPaid = 0;
    let totLorryPaid = 0;

    loadAnalysisData.forEach((l) => {
      totSupplierWeight += l.supplierWeight;
      totFinalWeight += l.finalWeight;
      totShort += l.shortWeight;
      totDust += l.dustWeight;
      totReturn += l.returnWeight;
      totHire += l.hireCost;
      totAmount += l.totalAmount;
      totSupplierPaid += l.supplierPaid;
      totLorryPaid += l.lorryPaid;
    });

    const avgShortagePct = totSupplierWeight > 0 ? (totShort / totSupplierWeight) * 100 : 0;

    return {
      count: loadAnalysisData.length,
      totSupplierWeight,
      totFinalWeight,
      totShort,
      totDust,
      totReturn,
      totHire,
      totAmount,
      totSupplierPaid,
      totLorryPaid,
      totSupplierBalance: Math.max(0, (totAmount - totHire) - totSupplierPaid),
      totLorryBalance: Math.max(0, totHire - totLorryPaid),
      avgShortagePct,
    };
  }, [loadAnalysisData]);

  // Open record payment modal
  function openRecordPayment(type: PaymentEntityType, prefillTxnId?: string, prefillEntityId?: string) {
    let initialTxn = prefillTxnId ? transactions.find((t) => t.id === prefillTxnId) : null;
    let amount = '';

    if (initialTxn) {
      if (type === 'supplier') {
        const paid = loadPaymentSummary[initialTxn.id]?.totalPaidSupplier || 0;
        const due = Math.max(0, (Number(initialTxn.total_amount) - Number(initialTxn.hire_cost || 0)) - paid);
        amount = due > 0 ? String(due) : '';
      } else {
        const paid = loadPaymentSummary[initialTxn.id]?.totalPaidLorry || 0;
        const due = Math.max(0, Number(initialTxn.hire_cost || 0) - paid);
        amount = due > 0 ? String(due) : '';
      }
    }

    setPaymentForm({
      entity_type: type,
      supplier_id: type === 'supplier' ? (prefillEntityId || initialTxn?.supplier_id || '') : '',
      vehicle_id: type === 'hire_lorry' ? (prefillEntityId || initialTxn?.vehicle_id || '') : '',
      transaction_id: prefillTxnId || '',
      payment_type: 'part',
      amount,
      payment_mode: 'bank_transfer',
      reference: '',
      notes: '',
    });
    setRecordModalOpen(true);
  }

  // Handle save payment
  async function handleSavePayment() {
    const payAmt = parseFloat(paymentForm.amount) || 0;
    if (payAmt <= 0) return;

    setSaving(true);
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const paymentNum = `PAY-${dateStr}-${Math.floor(100 + Math.random() * 900)}`;

    const newPayment: Payment = {
      id: `pay-${Date.now()}`,
      payment_number: paymentNum,
      payment_date: new Date().toISOString().slice(0, 10),
      entity_type: paymentForm.entity_type,
      supplier_id: paymentForm.entity_type === 'supplier' ? paymentForm.supplier_id || null : null,
      vehicle_id: paymentForm.entity_type === 'hire_lorry' ? paymentForm.vehicle_id || null : null,
      transaction_id: paymentForm.transaction_id || null,
      payment_type: paymentForm.payment_type,
      amount: payAmt,
      payment_mode: paymentForm.payment_mode,
      reference: paymentForm.reference || null,
      notes: paymentForm.notes || null,
      created_by: user?.id || null,
      created_at: new Date().toISOString(),
    };

    // Attempt DB insert
    const { error } = await supabase.from('payments').insert({
      payment_number: newPayment.payment_number,
      payment_date: newPayment.payment_date,
      entity_type: newPayment.entity_type,
      supplier_id: newPayment.supplier_id,
      vehicle_id: newPayment.vehicle_id,
      transaction_id: newPayment.transaction_id,
      payment_type: newPayment.payment_type,
      amount: newPayment.amount,
      payment_mode: newPayment.payment_mode,
      reference: newPayment.reference,
      notes: newPayment.notes,
      created_by: newPayment.created_by,
    });

    if (error) {
      console.warn('Payment table not yet active in DB, stored in local state:', error.message);
    }

    // Always update client state & localStorage
    persistPayments([newPayment, ...payments]);
    setSaving(false);
    setRecordModalOpen(false);
  }

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Payments, Ledger & Load Analytics</h2>
          <p className="text-sm text-slate-500">
            Journal format ledgers for supplier payments (part/complete), advance hire lorry payments, and load-based scrap analysis.
          </p>
        </div>

        <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => openRecordPayment('hire_lorry')}
            className="text-amber-800 border-amber-300 hover:bg-amber-50"
          >
            <Truck size={16} /> Pay Hired Lorry / Advance
          </Button>
          <Button onClick={() => openRecordPayment('supplier')}>
            <Plus size={16} /> Record Supplier Payment
          </Button>
        </div>
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setActiveTab('supplier')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
            activeTab === 'supplier'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Users size={16} />
          <span>Supplier Ledger (Journal Format)</span>
          <span className="ml-1 text-xs px-2 py-0.5 rounded-full bg-slate-700 text-slate-200">
            {supplierLedger.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('lorry')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
            activeTab === 'lorry'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Truck size={16} />
          <span>Hire Lorry Transport Ledger</span>
          <span className="ml-1 text-xs px-2 py-0.5 rounded-full bg-amber-500 text-white">
            {lorryLedger.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('load_analysis')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
            activeTab === 'load_analysis'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <BarChart3 size={16} />
          <span>Load-Based Scrap Analysis</span>
          <span className="ml-1 text-xs px-2 py-0.5 rounded-full bg-blue-600 text-white">
            {loadAnalysisData.length}
          </span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="p-3 bg-white border border-slate-200 rounded-xl flex flex-wrap items-center gap-3 text-xs">
        <span className="font-semibold text-slate-600 flex items-center gap-1">
          <Filter size={14} /> Filter By:
        </span>

        {activeTab !== 'lorry' && (
          <div className="w-44">
            <Select
              value={selectedSupplierFilter}
              onChange={(e) => setSelectedSupplierFilter(e.target.value)}
              className="h-8 text-xs"
            >
              <option value="all">All Suppliers</option>
              {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </Select>
          </div>
        )}

        {activeTab !== 'supplier' && (
          <div className="w-44">
            <Select
              value={selectedVehicleFilter}
              onChange={(e) => setSelectedVehicleFilter(e.target.value)}
              className="h-8 text-xs"
            >
              <option value="all">All Vehicles / Lorries</option>
              {vehicles.map((v) => <option key={v.id} value={v.id}>{v.vehicle_number} ({v.type})</option>)}
            </Select>
          </div>
        )}

        <div className="flex items-center gap-1.5">
          <span className="text-slate-500">From:</span>
          <Input
            type="date"
            value={dateFromFilter}
            onChange={(e) => setDateFromFilter(e.target.value)}
            className="h-8 text-xs w-32"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <span className="text-slate-500">To:</span>
          <Input
            type="date"
            value={dateToFilter}
            onChange={(e) => setDateToFilter(e.target.value)}
            className="h-8 text-xs w-32"
          />
        </div>

        {(selectedSupplierFilter !== 'all' || selectedVehicleFilter !== 'all' || dateFromFilter || dateToFilter) && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => {
              setSelectedSupplierFilter('all');
              setSelectedVehicleFilter('all');
              setDateFromFilter('');
              setDateToFilter('');
            }}
            className="h-8 text-xs"
          >
            Clear Filters
          </Button>
        )}
      </div>

      {/* TAB 1: SUPPLIER LEDGER */}
      {activeTab === 'supplier' && (
        <div className="space-y-4">
          {/* Quick Summary Cards */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard
              label="Total Supplier Payable"
              value={formatCurrency(loadAnalysisTotals.totAmount - loadAnalysisTotals.totHire)}
              icon={<DollarSign size={20} />}
            />
            <StatCard
              label="Total Paid to Suppliers"
              value={formatCurrency(loadAnalysisTotals.totSupplierPaid)}
              icon={<CheckCircle2 size={20} />}
              color="text-emerald-600"
            />
            <StatCard
              label="Outstanding Supplier Balance"
              value={formatCurrency(loadAnalysisTotals.totSupplierBalance)}
              icon={<AlertTriangle size={20} />}
              color="text-amber-600"
            />
          </div>

          {/* Supplier Journal Table */}
          <Card
            title="Supplier Payments Journal"
            subtitle="Full journal history of part payments, complete settlements, and advances"
          >
            {supplierLedger.length === 0 ? (
              <EmptyState
                icon={<CreditCard size={36} />}
                title="No supplier payments recorded"
                description="Record payments made for collection loads (part or full) or advances"
                action={<Button onClick={() => openRecordPayment('supplier')}><Plus size={16} /> Record Payment</Button>}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left bg-slate-50 text-slate-600 text-xs font-semibold">
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Voucher #</th>
                      <th className="px-3 py-2.5">Supplier</th>
                      <th className="px-3 py-2.5">Linked Load #</th>
                      <th className="px-3 py-2.5">Payment Type</th>
                      <th className="px-3 py-2.5">Mode & Ref</th>
                      <th className="px-3 py-2.5 text-right">Amount Paid</th>
                      <th className="px-3 py-2.5">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {supplierLedger.map((p) => {
                      const sup = suppliers.find((s) => s.id === p.supplier_id);
                      const txn = transactions.find((t) => t.id === p.transaction_id);

                      return (
                        <tr key={p.id} className="hover:bg-slate-50/50">
                          <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{formatDate(p.payment_date)}</td>
                          <td className="px-3 py-2.5 font-bold text-slate-900">{p.payment_number}</td>
                          <td className="px-3 py-2.5 font-medium text-slate-800">{sup?.name || 'Supplier'}</td>
                          <td className="px-3 py-2.5">
                            {txn ? (
                              <span className="font-semibold text-blue-600">
                                Load #{txn.transaction_number}
                              </span>
                            ) : (
                              <span className="text-slate-400 italic">Advance / Unlinked</span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className={`inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                              p.payment_type === 'full'
                                ? 'bg-emerald-100 text-emerald-800'
                                : p.payment_type === 'part'
                                ? 'bg-blue-100 text-blue-800'
                                : 'bg-purple-100 text-purple-800'
                            }`}>
                              {p.payment_type === 'full' ? 'Full Settlement' : p.payment_type === 'part' ? 'Part Payment' : 'Advance'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-600 text-xs">
                            <span className="capitalize">{p.payment_mode.replace('_', ' ')}</span>
                            {p.reference && <span className="text-slate-400 ml-1">({p.reference})</span>}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-emerald-700 text-base">
                            {formatCurrency(Number(p.amount))}
                          </td>
                          <td className="px-3 py-2.5 text-slate-500 text-xs max-w-xs truncate">{p.notes || '-'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 2: HIRE LORRY TRANSPORT LEDGER */}
      {activeTab === 'lorry' && (
        <div className="space-y-4">
          {/* Information Notice */}
          <div className="p-3.5 bg-amber-50 border border-amber-200 rounded-xl text-xs text-amber-900 flex items-start gap-2.5">
            <Truck size={18} className="text-amber-700 flex-shrink-0 mt-0.5" />
            <div>
              <p className="font-bold">Hire Lorry General Ledger & Advance Tracker</p>
              <p className="text-amber-800 mt-0.5">
                Because lorry hire charges are often paid as an advance or part payment to the driver before the load is finalized at the weighbridge,
                this ledger tracks all transport advances, partial payments, and final settlements.
              </p>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
            <StatCard
              label="Total Hire Charges Accrued"
              value={formatCurrency(loadAnalysisTotals.totHire)}
              icon={<Truck size={20} />}
            />
            <StatCard
              label="Total Paid to Lorries"
              value={formatCurrency(loadAnalysisTotals.totLorryPaid)}
              icon={<CheckCircle2 size={20} />}
              color="text-emerald-600"
            />
            <StatCard
              label="Outstanding Lorry Balance"
              value={formatCurrency(loadAnalysisTotals.totLorryBalance)}
              icon={<AlertTriangle size={20} />}
              color="text-amber-600"
            />
          </div>

          {/* Hire Lorry Journal Table */}
          <Card
            title="Hire Lorry Payment Journal"
            subtitle="Track transport advances paid before load finalization and settlement balances"
          >
            {lorryLedger.length === 0 ? (
              <EmptyState
                icon={<Truck size={36} />}
                title="No hire lorry payments recorded yet"
                description="Record transport advance payments to drivers or settle final hire transport charges"
                action={<Button onClick={() => openRecordPayment('hire_lorry')}><Plus size={16} /> Record Lorry Payment</Button>}
              />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-left bg-slate-50 text-slate-600 text-xs font-semibold">
                      <th className="px-3 py-2.5">Date</th>
                      <th className="px-3 py-2.5">Voucher #</th>
                      <th className="px-3 py-2.5">Vehicle / Lorry</th>
                      <th className="px-3 py-2.5">Linked Load #</th>
                      <th className="px-3 py-2.5">Payment Type</th>
                      <th className="px-3 py-2.5">Mode & Ref</th>
                      <th className="px-3 py-2.5 text-right">Amount Paid</th>
                      <th className="px-3 py-2.5">Notes</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {lorryLedger.map((p) => {
                      const veh = vehicles.find((v) => v.id === p.vehicle_id);
                      const txn = transactions.find((t) => t.id === p.transaction_id);

                      return (
                        <tr key={p.id} className="hover:bg-slate-50/50">
                          <td className="px-3 py-2.5 text-slate-700 whitespace-nowrap">{formatDate(p.payment_date)}</td>
                          <td className="px-3 py-2.5 font-bold text-slate-900">{p.payment_number}</td>
                          <td className="px-3 py-2.5 font-semibold text-slate-900">
                            {veh ? `${veh.vehicle_number} (${veh.driver_name || 'Driver'})` : 'Hired Lorry'}
                          </td>
                          <td className="px-3 py-2.5">
                            {txn ? (
                              <span className="font-semibold text-blue-600">
                                Load #{txn.transaction_number}
                              </span>
                            ) : (
                              <span className="text-amber-700 font-medium text-xs bg-amber-50 px-2 py-0.5 rounded">
                                Advance Before Final Load
                              </span>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            <span className={`inline-flex text-[11px] font-semibold px-2 py-0.5 rounded-full ${
                              p.payment_type === 'advance'
                                ? 'bg-amber-100 text-amber-800'
                                : p.payment_type === 'full'
                                ? 'bg-emerald-100 text-emerald-800'
                                : 'bg-blue-100 text-blue-800'
                            }`}>
                              {p.payment_type === 'advance' ? 'Advance Before Load' : p.payment_type === 'full' ? 'Full Settlement' : 'Part Payment'}
                            </span>
                          </td>
                          <td className="px-3 py-2.5 text-slate-600 text-xs">
                            <span className="capitalize">{p.payment_mode.replace('_', ' ')}</span>
                            {p.reference && <span className="text-slate-400 ml-1">({p.reference})</span>}
                          </td>
                          <td className="px-3 py-2.5 text-right font-bold text-amber-700 text-base">
                            {formatCurrency(Number(p.amount))}
                          </td>
                          <td className="px-3 py-2.5 text-slate-500 text-xs max-w-xs truncate">{p.notes || '-'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}

      {/* TAB 3: LOAD-BASED SCRAP ANALYSIS */}
      {activeTab === 'load_analysis' && (
        <div className="space-y-5">
          {/* Analysis Stats Grid */}
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
            <StatCard
              label="Total Scrap Collected"
              value={formatWeight(loadAnalysisTotals.totFinalWeight)}
              icon={<Scale size={22} />}
              color="text-blue-600"
              trend={`${loadAnalysisTotals.count} Loads analyzed`}
            />
            <StatCard
              label="Total Short Weight"
              value={formatWeight(loadAnalysisTotals.totShort)}
              icon={<AlertTriangle size={22} />}
              color="text-amber-600"
              trend={`Avg Shortage: ${loadAnalysisTotals.avgShortagePct.toFixed(2)}%`}
            />
            <StatCard
              label="Dust & Return Weights"
              value={`${formatWeight(loadAnalysisTotals.totDust)} / ${formatWeight(loadAnalysisTotals.totReturn)}`}
              icon={<Layers size={22} />}
              trend="Dust (paid) / Return (unpaid)"
            />
            <StatCard
              label="Total Payable Load Value"
              value={formatCurrency(loadAnalysisTotals.totAmount)}
              icon={<DollarSign size={22} />}
              color="text-emerald-600"
              trend={`Hire lorry: ${formatCurrency(loadAnalysisTotals.totHire)}`}
            />
          </div>

          {/* Load Analysis Master Table */}
          <Card
            title="Load-by-Load Scrap Performance Analysis"
            subtitle="Comparing claimed supplier weight, collected final weight, short weight, and payment balances per load"
          >
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left bg-slate-50 text-slate-600 text-xs font-semibold">
                    <th className="px-3 py-2.5">Load #</th>
                    <th className="px-3 py-2.5">Date</th>
                    <th className="px-3 py-2.5">Supplier</th>
                    <th className="px-3 py-2.5">Vehicle</th>
                    <th className="px-3 py-2.5 text-right">Supplier Wt</th>
                    <th className="px-3 py-2.5 text-right">Collected Wt</th>
                    <th className="px-3 py-2.5 text-right text-amber-700">Short (kg & %)</th>
                    <th className="px-3 py-2.5 text-right">Dust / Return</th>
                    <th className="px-3 py-2.5 text-right">Scrap Cost</th>
                    <th className="px-3 py-2.5 text-right">Hire Lorry</th>
                    <th className="px-3 py-2.5 text-right text-emerald-800">Total Load ₹</th>
                    <th className="px-3 py-2.5 text-right">Supplier Bal.</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {loadAnalysisData.map((l) => (
                    <tr key={l.id} className="hover:bg-slate-50/50">
                      <td className="px-3 py-2.5 font-bold text-slate-900">{l.loadNumber}</td>
                      <td className="px-3 py-2.5 text-slate-600 text-xs">{formatDate(l.date)}</td>
                      <td className="px-3 py-2.5 font-medium text-slate-800">{l.supplierName}</td>
                      <td className="px-3 py-2.5 text-slate-600 text-xs">{l.vehicleNumber}</td>
                      <td className="px-3 py-2.5 text-right text-slate-600">{Number(l.supplierWeight).toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right font-bold text-slate-900">{Number(l.finalWeight).toFixed(2)}</td>
                      <td className="px-3 py-2.5 text-right text-amber-700 font-semibold">
                        {Number(l.shortWeight).toFixed(2)}
                        <span className="text-[10px] ml-1 text-slate-400">({l.shortagePct.toFixed(1)}%)</span>
                      </td>
                      <td className="px-3 py-2.5 text-right text-xs text-slate-600">
                        {Number(l.dustWeight).toFixed(1)} / {Number(l.returnWeight).toFixed(1)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-medium text-slate-800">
                        {formatCurrency(l.totalAmount - l.hireCost)}
                      </td>
                      <td className="px-3 py-2.5 text-right text-amber-700 font-medium">
                        {l.hireCost > 0 ? formatCurrency(l.hireCost) : '-'}
                      </td>
                      <td className="px-3 py-2.5 text-right font-bold text-slate-900">
                        {formatCurrency(l.totalAmount)}
                      </td>
                      <td className="px-3 py-2.5 text-right font-semibold">
                        {l.supplierBalance <= 0 ? (
                          <span className="text-emerald-600 text-xs">Fully Settled</span>
                        ) : (
                          <span className="text-amber-700">{formatCurrency(l.supplierBalance)}</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold text-xs">
                    <td className="px-3 py-3 text-slate-900">Total ({loadAnalysisTotals.count} Loads)</td>
                    <td className="px-3 py-3"></td>
                    <td className="px-3 py-3"></td>
                    <td className="px-3 py-3"></td>
                    <td className="px-3 py-3 text-right">{loadAnalysisTotals.totSupplierWeight.toFixed(2)} kg</td>
                    <td className="px-3 py-3 text-right text-slate-900">{loadAnalysisTotals.totFinalWeight.toFixed(2)} kg</td>
                    <td className="px-3 py-3 text-right text-amber-700">
                      {loadAnalysisTotals.totShort.toFixed(2)} kg ({loadAnalysisTotals.avgShortagePct.toFixed(1)}%)
                    </td>
                    <td className="px-3 py-3 text-right">
                      {loadAnalysisTotals.totDust.toFixed(1)} / {loadAnalysisTotals.totReturn.toFixed(1)}
                    </td>
                    <td className="px-3 py-3 text-right">
                      {formatCurrency(loadAnalysisTotals.totAmount - loadAnalysisTotals.totHire)}
                    </td>
                    <td className="px-3 py-3 text-right text-amber-700">
                      {formatCurrency(loadAnalysisTotals.totHire)}
                    </td>
                    <td className="px-3 py-3 text-right text-emerald-800 text-sm">
                      {formatCurrency(loadAnalysisTotals.totAmount)}
                    </td>
                    <td className="px-3 py-3 text-right text-amber-700 text-sm">
                      {formatCurrency(loadAnalysisTotals.totSupplierBalance)}
                    </td>
                  </tr>
                </tfoot>
              </table>
            </div>
          </Card>
        </div>
      )}

      {/* Record Payment Modal */}
      <Modal
        open={recordModalOpen}
        onClose={() => setRecordModalOpen(false)}
        title={paymentForm.entity_type === 'supplier' ? 'Record Supplier Payment' : 'Record Hire Lorry Payment / Advance'}
        subtitle={
          paymentForm.entity_type === 'supplier'
            ? 'Record partial or complete load payment to scrap supplier'
            : 'Record advance transport payments or final hire lorry settlements'
        }
        footer={
          <>
            <Button variant="outline" onClick={() => setRecordModalOpen(false)}>Cancel</Button>
            <Button onClick={handleSavePayment} disabled={saving || !paymentForm.amount}>
              {saving ? <Spinner size={18} /> : 'Save Payment Entry'}
            </Button>
          </>
        }
      >
        <div className="space-y-4">
          <Field label="Payment For">
            <Select
              value={paymentForm.entity_type}
              onChange={(e) => {
                const et = e.target.value as PaymentEntityType;
                setPaymentForm({ ...paymentForm, entity_type: et, transaction_id: '', amount: '' });
              }}
            >
              <option value="supplier">Scrap Supplier (Load Settlement / Part Payment)</option>
              <option value="hire_lorry">Hire Lorry / Transporter (Advance / Settlement)</option>
            </Select>
          </Field>

          {paymentForm.entity_type === 'supplier' ? (
            <Field label="Supplier">
              <Select
                value={paymentForm.supplier_id}
                onChange={(e) => setPaymentForm({ ...paymentForm, supplier_id: e.target.value, transaction_id: '' })}
              >
                <option value="">Select supplier</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
          ) : (
            <Field label="Hired Vehicle / Transporter">
              <Select
                value={paymentForm.vehicle_id}
                onChange={(e) => setPaymentForm({ ...paymentForm, vehicle_id: e.target.value, transaction_id: '' })}
              >
                <option value="">Select vehicle / lorry</option>
                {vehicles
                  .filter((v) => v.type === 'hired')
                  .map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.vehicle_number} - {v.driver_name || 'Driver'} {v.hire_cost ? `(Unique Rate: ${formatCurrency(Number(v.hire_cost))})` : ''}
                    </option>
                  ))}
              </Select>
            </Field>
          )}

          <Field
            label="Linked Collection Load (optional)"
            hint={
              paymentForm.entity_type === 'hire_lorry'
                ? 'Leave empty if this is an Advance paid to driver BEFORE the load is finalized'
                : 'Select load to credit this payment against'
            }
          >
            <Select
              value={paymentForm.transaction_id}
              onChange={(e) => {
                const txId = e.target.value;
                const txn = transactions.find((t) => t.id === txId);
                let due = '';
                if (txn) {
                  if (paymentForm.entity_type === 'supplier') {
                    const paid = loadPaymentSummary[txn.id]?.totalPaidSupplier || 0;
                    const bal = Math.max(0, (Number(txn.total_amount) - Number(txn.hire_cost || 0)) - paid);
                    due = bal > 0 ? String(bal) : '';
                  } else {
                    const paid = loadPaymentSummary[txn.id]?.totalPaidLorry || 0;
                    const bal = Math.max(0, Number(txn.hire_cost || 0) - paid);
                    due = bal > 0 ? String(bal) : '';
                  }
                }
                setPaymentForm({ ...paymentForm, transaction_id: txId, amount: due || paymentForm.amount });
              }}
            >
              <option value="">
                {paymentForm.entity_type === 'hire_lorry' ? 'No Load Linked (Advance Payment Before Load)' : 'General Advance (No Load)'}
              </option>
              {transactions
                .filter((tx) => {
                  if (paymentForm.entity_type === 'supplier') {
                    return !paymentForm.supplier_id || tx.supplier_id === paymentForm.supplier_id;
                  } else {
                    return tx.vehicle_source === 'hired';
                  }
                })
                .map((tx) => (
                  <option key={tx.id} value={tx.id}>
                    Load #{tx.transaction_number} • Total: {formatCurrency(Number(tx.total_amount))} {tx.hire_cost ? `(Hire: ${formatCurrency(Number(tx.hire_cost))})` : ''}
                  </option>
                ))}
            </Select>
          </Field>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Payment Type">
              <Select
                value={paymentForm.payment_type}
                onChange={(e) => setPaymentForm({ ...paymentForm, payment_type: e.target.value as PaymentType })}
              >
                <option value="part">Part Payment (Partial)</option>
                <option value="full">Full Settlement (Complete)</option>
                <option value="advance">Advance Payment</option>
              </Select>
            </Field>

            <Field label="Amount to Pay (INR)">
              <Input
                type="number"
                step="0.01"
                placeholder="0.00"
                value={paymentForm.amount}
                onChange={(e) => setPaymentForm({ ...paymentForm, amount: e.target.value })}
              />
            </Field>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Payment Mode">
              <Select
                value={paymentForm.payment_mode}
                onChange={(e) => setPaymentForm({ ...paymentForm, payment_mode: e.target.value as PaymentMode })}
              >
                <option value="bank_transfer">Bank Transfer (NEFT/RTGS/IMPS)</option>
                <option value="cash">Cash</option>
                <option value="cheque">Cheque</option>
                <option value="upi">UPI</option>
              </Select>
            </Field>

            <Field label="Reference / Cheque # / UTR">
              <Input
                type="text"
                placeholder="e.g. UTR12345678 or Cheque 00213"
                value={paymentForm.reference}
                onChange={(e) => setPaymentForm({ ...paymentForm, reference: e.target.value })}
              />
            </Field>
          </div>

          <Field label="Notes (optional)">
            <Textarea
              value={paymentForm.notes}
              onChange={(e) => setPaymentForm({ ...paymentForm, notes: e.target.value })}
              placeholder="e.g. Driver advance paid before dispatching to site"
              rows={2}
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}

