import { useEffect, useState, useMemo } from 'react';
import {
  CreditCard, Plus, ArrowUpRight, ArrowDownLeft, Truck, Users,
  Filter, Search, CheckCircle2, Clock, AlertTriangle, FileText,
  DollarSign, Scale, Layers, ChevronRight, BarChart3, Printer, Eye,
} from 'lucide-react';
import { supabase } from '@/lib/supabase';
import {
  Payment, Supplier, Vehicle, Transaction, ScrapItem,
  PaymentEntityType, PaymentType, PaymentMode,
} from '@/lib/types';
import { useAuth } from '@/context/AuthContext';
import { hasPermission } from '@/lib/permissions';
import { formatCurrency, formatWeight, formatDate } from '@/lib/utils';
import { Card, StatCard } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Field, Input, Select, Textarea } from '@/components/ui/Form';
import { Badge, Spinner, EmptyState } from '@/components/ui/Common';

const LOCAL_STORAGE_PAYMENTS_KEY = 'scrap_payments_ledger_v1';

function referenceId(reference: any): string | null {
  if (typeof reference === 'string') return reference;
  return reference?.id || reference?._id?.toString() || null;
}

interface PaymentsPageProps {
  onOpenLoad?: (transactionId: string) => void;
}

export function PaymentsPage({ onOpenLoad }: PaymentsPageProps = {}) {
  const { user, profile } = useAuth();
  const canCreate = hasPermission(profile, 'payments', 'create');
  const [activeTab, setActiveTab] = useState<'vouchers' | 'supplier' | 'lorry' | 'load_analysis'>('vouchers');
  const [payments, setPayments] = useState<Payment[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [scrapItems, setScrapItems] = useState<ScrapItem[]>([]);
  const [loading, setLoading] = useState(true);

  // Selected Voucher for Full ERP Voucher Display Modal
  const [selectedVoucher, setSelectedVoucher] = useState<Payment | null>(null);

  // Record Payment Modal
  const [recordModalOpen, setRecordModalOpen] = useState(false);
  const [saving, setSaving] = useState(false);

  // Filter states
  const [selectedSupplierFilter, setSelectedSupplierFilter] = useState<string>('all');
  const [selectedVehicleFilter, setSelectedVehicleFilter] = useState<string>('all');
  const [selectedTransactionFilter, setSelectedTransactionFilter] = useState<string>('all');
  const [selectedPaymentTypeFilter, setSelectedPaymentTypeFilter] = useState<string>('all');
  const [dateFromFilter, setDateFromFilter] = useState<string>('');
  const [dateToFilter, setDateToFilter] = useState<string>('');

  // Payment form state
  const [paymentForm, setPaymentForm] = useState({
    voucher_no: '',
    payment_date: new Date().toISOString().slice(0, 10),
    entity_type: 'supplier' as PaymentEntityType,
    supplier_id: '',
    vehicle_id: '',
    transaction_id: '',
    payment_type: 'part' as PaymentType,
    amount: '',
    payment_mode: 'bank_transfer' as PaymentMode,
    reference: '',
    short_narration: '',
    long_narration: '',
  });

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

    const { data: dbPayments, error: pError } = await supabase
      .from('payments')
      .select('*, suppliers(name), vehicles(vehicle_number), transactions(transaction_number, total_amount, hire_cost)')
      .order('payment_date', { ascending: false });

    if (!pError && dbPayments) {
      setPayments(dbPayments as unknown as Payment[]);
    } else {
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

  useEffect(() => { loadData(); }, []);

  function persistPayments(newPayments: Payment[]) {
    setPayments(newPayments);
    try {
      localStorage.setItem(LOCAL_STORAGE_PAYMENTS_KEY, JSON.stringify(newPayments));
    } catch (e) {
      // ignore
    }
  }

  const loadPaymentSummary = useMemo(() => {
    const map: Record<string, {
      totalPaidSupplier: number;
      totalPaidLorry: number;
      advanceSupplier: number;
      advanceLorry: number;
    }> = {};
    payments.forEach((p) => {
      const transactionId = referenceId(p.transaction_id);
      if (transactionId) {
        if (!map[transactionId]) {
          map[transactionId] = { totalPaidSupplier: 0, totalPaidLorry: 0, advanceSupplier: 0, advanceLorry: 0 };
        }
        if (p.entity_type === 'supplier') {
          map[transactionId].totalPaidSupplier += Number(p.amount) || 0;
          if (p.payment_type === 'advance') map[transactionId].advanceSupplier += Number(p.amount) || 0;
        } else {
          map[transactionId].totalPaidLorry += Number(p.amount) || 0;
          if (p.payment_type === 'advance') map[transactionId].advanceLorry += Number(p.amount) || 0;
        }
      }
    });
    return map;
  }, [payments]);

  const filteredPayments = useMemo(() => {
    return payments
      .filter((p) => selectedSupplierFilter === 'all' || referenceId(p.supplier_id) === selectedSupplierFilter)
      .filter((p) => selectedVehicleFilter === 'all' || referenceId(p.vehicle_id) === selectedVehicleFilter)
      .filter((p) => selectedTransactionFilter === 'all' || referenceId(p.transaction_id) === selectedTransactionFilter)
      .filter((p) => selectedPaymentTypeFilter === 'all' || p.payment_type === selectedPaymentTypeFilter)
      .filter((p) => !dateFromFilter || p.payment_date >= dateFromFilter)
      .filter((p) => !dateToFilter || p.payment_date <= dateToFilter);
  }, [payments, selectedSupplierFilter, selectedVehicleFilter, selectedTransactionFilter, selectedPaymentTypeFilter, dateFromFilter, dateToFilter]);

  const settlementRows = useMemo(() => transactions
    .filter((transaction) => transaction.status === 'finalizing' || transaction.status === 'completed')
    .filter((transaction) => selectedSupplierFilter === 'all' || referenceId(transaction.supplier_id) === selectedSupplierFilter)
    .filter((transaction) => selectedVehicleFilter === 'all' || referenceId(transaction.vehicle_id) === selectedVehicleFilter)
    .filter((transaction) => selectedTransactionFilter === 'all' || transaction.id === selectedTransactionFilter)
    .filter((transaction) => !dateFromFilter || transaction.request_date.slice(0, 10) >= dateFromFilter)
    .filter((transaction) => !dateToFilter || transaction.request_date.slice(0, 10) <= dateToFilter)
    .map((transaction) => {
      const summary = loadPaymentSummary[transaction.id] || { totalPaidSupplier: 0, totalPaidLorry: 0, advanceSupplier: 0, advanceLorry: 0 };
      const supplierPayable = Math.max(0, Number(transaction.total_amount) - Number(transaction.hire_cost || 0));
      const freightPayable = Number(transaction.hire_cost) || 0;
      return {
        transaction,
        supplierPayable,
        supplierPaid: summary.totalPaidSupplier,
        supplierDue: Math.max(0, supplierPayable - summary.totalPaidSupplier),
        supplierAdvance: summary.advanceSupplier,
        freightPayable,
        freightPaid: summary.totalPaidLorry,
        freightDue: Math.max(0, freightPayable - summary.totalPaidLorry),
        freightAdvance: summary.advanceLorry,
      };
    }), [transactions, loadPaymentSummary, selectedSupplierFilter, selectedVehicleFilter, selectedTransactionFilter, dateFromFilter, dateToFilter]);

  const settlementTotals = settlementRows.reduce((totals, row) => ({
    supplierPayable: totals.supplierPayable + row.supplierPayable,
    supplierPaid: totals.supplierPaid + row.supplierPaid,
    supplierDue: totals.supplierDue + row.supplierDue,
    freightPayable: totals.freightPayable + row.freightPayable,
    freightPaid: totals.freightPaid + row.freightPaid,
    freightDue: totals.freightDue + row.freightDue,
  }), { supplierPayable: 0, supplierPaid: 0, supplierDue: 0, freightPayable: 0, freightPaid: 0, freightDue: 0 });

  const supplierLedgerRows = suppliers.map((supplier) => {
    const loads = settlementRows.filter((row) => referenceId(row.transaction.supplier_id) === supplier.id);
    const payable = loads.reduce((sum, row) => sum + row.supplierPayable, 0);
    const paid = filteredPayments
      .filter((payment) => payment.entity_type === 'supplier' && referenceId(payment.supplier_id) === supplier.id && referenceId(payment.transaction_id))
      .reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
    const unlinkedAdvance = filteredPayments
      .filter((payment) => payment.entity_type === 'supplier' && referenceId(payment.supplier_id) === supplier.id && payment.payment_type === 'advance' && !referenceId(payment.transaction_id))
      .reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
    return { supplier, payable, paid, due: Math.max(0, payable - paid), unlinkedAdvance };
  }).filter((row) => row.payable > 0 || row.paid > 0 || row.unlinkedAdvance > 0);

  const lorryLedgerRows = vehicles.filter((vehicle) => vehicle.type === 'hired').map((vehicle) => {
    const loads = settlementRows.filter((row) => referenceId(row.transaction.vehicle_id) === vehicle.id);
    const payable = loads.reduce((sum, row) => sum + row.freightPayable, 0);
    const paid = filteredPayments
      .filter((payment) => payment.entity_type === 'hire_lorry' && referenceId(payment.vehicle_id) === vehicle.id && referenceId(payment.transaction_id))
      .reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
    const unlinkedAdvance = filteredPayments
      .filter((payment) => payment.entity_type === 'hire_lorry' && referenceId(payment.vehicle_id) === vehicle.id && payment.payment_type === 'advance' && !referenceId(payment.transaction_id))
      .reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);
    return { vehicle, payable, paid, due: Math.max(0, payable - paid), unlinkedAdvance };
  }).filter((row) => row.payable > 0 || row.paid > 0 || row.unlinkedAdvance > 0);

  const unallocatedAdvance = filteredPayments
    .filter((payment) => payment.payment_type === 'advance' && !referenceId(payment.transaction_id))
    .reduce((sum, payment) => sum + (Number(payment.amount) || 0), 0);

  function openRecordPayment(type: PaymentEntityType, prefillTxnId?: string, prefillEntityId?: string) {
    if (!canCreate) return;
    const initialTxn = prefillTxnId ? transactions.find((t) => t.id === prefillTxnId) : null;
    let amount = '';
    const dateStr = new Date().toISOString().slice(0, 10).replace(/-/g, '');
    const vocNo = `VOC-${dateStr}-${Math.floor(100 + Math.random() * 900)}`;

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
      voucher_no: vocNo,
      payment_date: new Date().toISOString().slice(0, 10),
      entity_type: type,
      supplier_id: type === 'supplier' ? (prefillEntityId || referenceId(initialTxn?.supplier_id) || '') : '',
      vehicle_id: type === 'hire_lorry' ? (prefillEntityId || referenceId(initialTxn?.vehicle_id) || '') : '',
      transaction_id: prefillTxnId || '',
      payment_type: 'part',
      amount,
      payment_mode: 'bank_transfer',
      reference: initialTxn ? `Bill #${initialTxn.transaction_number}` : '',
      short_narration: type === 'supplier' ? 'Being payment for scrap supply' : 'Being freight hire charges payment',
      long_narration: '',
    });
    setRecordModalOpen(true);
  }

  async function handleSavePayment() {
    if (!canCreate) return;
    const payAmt = parseFloat(paymentForm.amount) || 0;
    if (payAmt <= 0) return;

    setSaving(true);
    const dateStr = paymentForm.payment_date.replace(/-/g, '');
    const vocNo = paymentForm.voucher_no || `VOC-${dateStr}-${Math.floor(100 + Math.random() * 900)}`;

    const sup = suppliers.find((s) => s.id === paymentForm.supplier_id);
    const veh = vehicles.find((v) => v.id === paymentForm.vehicle_id);
    const txn = transactions.find((t) => t.id === paymentForm.transaction_id);

    const defaultLongNarration = paymentForm.long_narration ||
      `Being ${paymentForm.payment_type === 'full' ? 'complete settlement' : paymentForm.payment_type === 'part' ? 'part payment' : 'advance payment'} of LKR ${payAmt.toLocaleString('en-LK')} paid to ${paymentForm.entity_type === 'supplier' ? (sup?.name || 'Supplier') : (veh?.vehicle_number || 'Transporter')} towards ${txn ? `Load #${txn.transaction_number}` : 'scrap operations'} via ${paymentForm.payment_mode.replace('_', ' ').toUpperCase()} (Ref: ${paymentForm.reference || 'N/A'}). Authorized by Scrap Controller.`;

    const newPayment: Payment = {
      id: `pay-${Date.now()}`,
      payment_number: vocNo,
      payment_date: paymentForm.payment_date,
      entity_type: paymentForm.entity_type,
      supplier_id: paymentForm.entity_type === 'supplier' ? paymentForm.supplier_id || null : null,
      vehicle_id: paymentForm.entity_type === 'hire_lorry' ? paymentForm.vehicle_id || null : null,
      transaction_id: paymentForm.transaction_id || null,
      payment_type: paymentForm.payment_type,
      amount: payAmt,
      payment_mode: paymentForm.payment_mode,
      reference: paymentForm.reference || null,
      notes: `${paymentForm.short_narration} || ${defaultLongNarration}`,
      created_by: user?.id || null,
      created_at: new Date().toISOString(),
      suppliers: sup || null,
      vehicles: veh || null,
      transactions: txn || null,
    };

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
      window.alert(`Could not save payment voucher: ${error.message}`);
      setSaving(false);
      return;
    }

    setSaving(false);
    setRecordModalOpen(false);
    await loadData();
  }

  // Parse short & long narration from notes
  function parseNarration(notes: string | null) {
    if (!notes) return { short: 'Payment disbursed', long: 'Being payment towards scrap operations.' };
    if (notes.includes('||')) {
      const parts = notes.split('||');
      return { short: parts[0].trim(), long: parts[1]?.trim() || '' };
    }
    return { short: notes, long: notes };
  }

  if (loading) return <div className="py-20"><Spinner size={32} /></div>;

  return (
    <div className="space-y-6 animate-fade-in">
      {/* Top Header */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 bg-white p-5 rounded-2xl border border-slate-200">
        <div>
          <h2 className="text-xl font-bold text-slate-900">Payment Ledger & Accounting Vouchers</h2>
          <p className="text-sm text-slate-500">
            Standard accounting format (Voc No, Date, D/C Table, Bill Reference, and Long Narration) for supplier and transport freight payments.
          </p>
        </div>

        {canCreate && <div className="flex items-center gap-2">
          <Button
            variant="outline"
            onClick={() => openRecordPayment('hire_lorry')}
            className="text-amber-800 border-amber-300 hover:bg-amber-50"
          >
            <Truck size={16} /> Pay Hired Lorry / Advance
          </Button>
          <Button onClick={() => openRecordPayment('supplier')}>
            <Plus size={16} /> Record Supplier Voucher
          </Button>
        </div>}
      </div>

      {/* Navigation Tabs */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-2">
        <button
          onClick={() => setActiveTab('vouchers')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-bold transition-all ${
            activeTab === 'vouchers'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <FileText size={16} />
          <span>Standard Accounting Vouchers</span>
          <span className="ml-1 text-xs px-2 py-0.5 rounded-full bg-slate-700 text-slate-200">
            {filteredPayments.length}
          </span>
        </button>

        <button
          onClick={() => setActiveTab('supplier')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
            activeTab === 'supplier'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Users size={16} />
          <span>Supplier General Ledger</span>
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
        </button>

        <button
          onClick={() => setActiveTab('load_analysis')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-semibold transition-all ${
            activeTab === 'load_analysis'
              ? 'bg-slate-900 text-white shadow-sm'
              : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
          }`}
        >
          <Scale size={16} />
          <span>Load Payables</span>
        </button>
      </div>

      {/* Filter Bar */}
      <div className="p-3 bg-white border border-slate-200 rounded-xl flex flex-wrap items-center gap-3 text-xs">
        <span className="font-semibold text-slate-600 flex items-center gap-1">
          <Filter size={14} /> Filter:
        </span>

        <div className="w-48">
          <Select
            value={selectedSupplierFilter}
            onChange={(e) => setSelectedSupplierFilter(e.target.value)}
            className="h-8 text-xs"
          >
            <option value="all">All Suppliers</option>
            {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </Select>
        </div>

        <div className="w-48">
          <Select
            value={selectedVehicleFilter}
            onChange={(e) => setSelectedVehicleFilter(e.target.value)}
            className="h-8 text-xs"
          >
            <option value="all">All Vehicles / Lorries</option>
            {vehicles.map((v) => <option key={v.id} value={v.id}>{v.vehicle_number} ({v.type})</option>)}
          </Select>
        </div>

        <div className="w-56">
          <Select value={selectedTransactionFilter} onChange={(e) => setSelectedTransactionFilter(e.target.value)} className="h-8 text-xs">
            <option value="all">All Loads</option>
            {transactions.map((transaction) => (
              <option key={transaction.id} value={transaction.id}>Load #{transaction.transaction_number}</option>
            ))}
          </Select>
        </div>

        <div className="w-40">
          <Select value={selectedPaymentTypeFilter} onChange={(e) => setSelectedPaymentTypeFilter(e.target.value)} className="h-8 text-xs">
            <option value="all">All Voucher Types</option>
            <option value="advance">Advances</option>
            <option value="part">Part Payments</option>
            <option value="full">Full Settlements</option>
          </Select>
        </div>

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
      </div>

      {/* TAB 1: STANDARD ACCOUNTING VOUCHERS FORMAT (Exact match with user's specification!) */}
      {activeTab === 'vouchers' && (
        <div className="space-y-6">
          {filteredPayments.length === 0 ? (
            <Card>
              <EmptyState
                icon={<FileText size={40} />}
                title="No accounting vouchers recorded"
                description="Create payment vouchers for scrap supplies or hired lorry freight"
                action={canCreate ? <Button onClick={() => openRecordPayment('supplier')}><Plus size={16} /> Create Voucher</Button> : undefined}
              />
            </Card>
          ) : (
            filteredPayments.map((p) => {
              const sup = suppliers.find((s) => s.id === referenceId(p.supplier_id));
              const veh = vehicles.find((v) => v.id === referenceId(p.vehicle_id));
              const txn = transactions.find((t) => t.id === referenceId(p.transaction_id));
              const { short, long } = parseNarration(p.notes);

              const partyAccount = p.entity_type === 'supplier'
                ? `M/s. ${sup?.name || 'Scrap Supplier'} (Creditor)`
                : `Transport Freight - ${veh?.vehicle_number || 'Hired Lorry'} (Expenses)`;

              const bankAccount = `Bank Account (${p.payment_mode.replace('_', ' ').toUpperCase()})`;
              const amountVal = Number(p.amount) || 0;

              return (
                <div key={p.id} className="bg-white border-2 border-slate-300 rounded-2xl shadow-sm overflow-hidden">
                  {/* First Row: VOC NO, DATE, TYPE, REF */}
                  <div className="bg-slate-900 text-white px-5 py-3.5 flex flex-wrap items-center justify-between gap-3 text-xs">
                    <div className="flex items-center gap-4">
                      <div>
                        <span className="text-slate-400 font-medium">VOC NO:</span>{' '}
                        <strong className="text-white text-sm tracking-wide">{p.payment_number}</strong>
                      </div>
                      <div className="border-l border-slate-700 pl-4">
                        <span className="text-slate-400 font-medium">DATE:</span>{' '}
                        <strong className="text-white text-sm">{formatDate(p.payment_date)}</strong>
                      </div>
                    </div>

                    <div className="flex items-center gap-3">
                      <span className="px-2.5 py-0.5 rounded-full bg-slate-800 text-slate-300 font-semibold border border-slate-700">
                        {p.payment_type === 'full' ? 'Full Settlement' : p.payment_type === 'part' ? 'Part Payment' : 'Advance'}
                      </span>
                      <button
                        onClick={() => setSelectedVoucher(p)}
                        className="p-1 rounded text-slate-300 hover:text-white hover:bg-slate-800"
                        title="Print / Full View"
                      >
                        <Eye size={16} />
                      </button>
                    </div>
                  </div>

                  {/* Bill Reference Header Sub-bar */}
                  <div className="bg-slate-50 px-5 py-2 border-b border-slate-200 text-xs flex justify-between items-center text-slate-700">
                    <div>
                      <span className="font-bold text-slate-800">Bill / Load Reference:</span>{' '}
                      {txn ? (
                        <button type="button" onClick={() => onOpenLoad?.(txn.id)} className="font-bold text-blue-700 hover:text-blue-900 hover:underline">
                          Load #{txn.transaction_number} (Req Date: {formatDate(txn.request_date)})
                        </button>
                      ) : (
                        <span className="text-slate-500 italic">Direct Advance Disbursement (No Load Linked)</span>
                      )}
                    </div>
                    {p.reference && (
                      <div>
                        <span className="font-semibold text-slate-600">Instrument / UTR Ref:</span>{' '}
                        <span className="font-mono font-bold text-slate-800">{p.reference}</span>
                      </div>
                    )}
                  </div>

                  {/* Next: Table [SN, D/C, Account, Debit, Credit, Narration, Reference] */}
                  <div className="overflow-x-auto">
                    <table className="w-full text-xs">
                      <thead>
                        <tr className="border-b border-slate-200 bg-slate-100/70 text-slate-700 font-bold uppercase tracking-wider text-[11px]">
                          <th className="px-4 py-2.5 text-center w-12">SN</th>
                          <th className="px-3 py-2.5 text-center w-14">D/C</th>
                          <th className="px-4 py-2.5 text-left">Account Head</th>
                          <th className="px-4 py-2.5 text-right w-36">Debit (LKR)</th>
                          <th className="px-4 py-2.5 text-right w-36">Credit (LKR)</th>
                          <th className="px-4 py-2.5 text-left">Narration</th>
                          <th className="px-4 py-2.5 text-left">Reference for Bill</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y divide-slate-100 font-medium">
                        {/* Row 1: Debit Party */}
                        <tr className="hover:bg-slate-50/50">
                          <td className="px-4 py-2.5 text-center text-slate-500 font-bold">1</td>
                          <td className="px-3 py-2.5 text-center font-black text-blue-700">Dr</td>
                          <td className="px-4 py-2.5 font-bold text-slate-900">{partyAccount}</td>
                          <td className="px-4 py-2.5 text-right font-black text-slate-900">{formatCurrency(amountVal)}</td>
                          <td className="px-4 py-2.5 text-right text-slate-400">-</td>
                          <td className="px-4 py-2.5 text-slate-700">{short}</td>
                          <td className="px-4 py-2.5 text-slate-600">{txn ? `Load #${txn.transaction_number}` : (p.reference || 'Advance')}</td>
                        </tr>

                        {/* Row 2: Credit Bank / Cash */}
                        <tr className="hover:bg-slate-50/50">
                          <td className="px-4 py-2.5 text-center text-slate-500 font-bold">2</td>
                          <td className="px-3 py-2.5 text-center font-black text-emerald-700">Cr</td>
                          <td className="px-4 py-2.5 font-bold text-slate-900">{bankAccount}</td>
                          <td className="px-4 py-2.5 text-right text-slate-400">-</td>
                          <td className="px-4 py-2.5 text-right font-black text-slate-900">{formatCurrency(amountVal)}</td>
                          <td className="px-4 py-2.5 text-slate-700">Disbursed via {p.payment_mode.replace('_', ' ').toUpperCase()}</td>
                          <td className="px-4 py-2.5 text-slate-600 font-mono">{p.reference || 'Cash/Cheque'}</td>
                        </tr>
                      </tbody>
                      <tfoot>
                        <tr className="border-t-2 border-slate-300 bg-slate-50 font-bold text-xs">
                          <td colSpan={3} className="px-4 py-2 text-right uppercase text-slate-600 font-black">
                            Voucher Total:
                          </td>
                          <td className="px-4 py-2 text-right font-black text-slate-900 text-sm">
                            {formatCurrency(amountVal)}
                          </td>
                          <td className="px-4 py-2 text-right font-black text-slate-900 text-sm">
                            {formatCurrency(amountVal)}
                          </td>
                          <td colSpan={2}></td>
                        </tr>
                      </tfoot>
                    </table>
                  </div>

                  {/* Next Line: Long Narration */}
                  <div className="bg-amber-50/60 p-4 border-t border-slate-200 text-xs text-slate-800 space-y-1">
                    <span className="font-bold text-amber-950 uppercase tracking-wider text-[11px] block">
                      Long Narration:
                    </span>
                    <p className="text-slate-800 italic leading-relaxed">
                      "{long || 'Being payment towards scrap supply/freight services.'}"
                    </p>
                  </div>
                </div>
              );
            })
          )}
        </div>
      )}

      {activeTab === 'load_analysis' && (
        <div className="space-y-5">
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
            <StatCard label="Supplier Payable" value={formatCurrency(settlementTotals.supplierPayable)} icon={<Users size={18} />} />
            <StatCard label="Supplier Paid / Due" value={`${formatCurrency(settlementTotals.supplierPaid)} / ${formatCurrency(settlementTotals.supplierDue)}`} icon={<DollarSign size={18} />} color="text-emerald-700" />
            <StatCard label="Hire Payable" value={formatCurrency(settlementTotals.freightPayable)} icon={<Truck size={18} />} color="text-amber-700" />
            <StatCard label="Hire Paid / Due" value={`${formatCurrency(settlementTotals.freightPaid)} / ${formatCurrency(settlementTotals.freightDue)}`} icon={<CreditCard size={18} />} color="text-amber-700" />
          </div>

          <Card title="Load Settlement Analysis" subtitle="Balances include finalizing and completed loads. Only payments linked to a load reduce that load’s balance.">
            {settlementRows.length === 0 ? (
              <EmptyState icon={<Scale size={36} />} title="No finalized loads match these filters" description="Try another date range, supplier, vehicle, or load filter." />
            ) : (
              <div className="overflow-x-auto">
                <table className="w-full text-xs">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-left text-slate-600">
                      <th className="px-3 py-2.5">Load / Supplier</th>
                      <th className="px-3 py-2.5 text-right">Supplier Payable</th>
                      <th className="px-3 py-2.5 text-right">Supplier Paid</th>
                      <th className="px-3 py-2.5 text-right">Supplier Advance</th>
                      <th className="px-3 py-2.5 text-right">Supplier Due</th>
                      <th className="px-3 py-2.5 text-right">Hire Payable</th>
                      <th className="px-3 py-2.5 text-right">Hire Paid</th>
                      <th className="px-3 py-2.5 text-right">Hire Advance</th>
                      <th className="px-3 py-2.5 text-right">Hire Due</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {settlementRows.map((row) => {
                      const supplier = suppliers.find((item) => item.id === referenceId(row.transaction.supplier_id));
                      return (
                        <tr key={row.transaction.id} className="hover:bg-slate-50">
                          <td className="px-3 py-2.5 font-semibold text-slate-900">
                            <button type="button" onClick={() => onOpenLoad?.(row.transaction.id)} className="font-semibold text-blue-700 hover:text-blue-900 hover:underline">
                              {row.transaction.transaction_number}
                            </button>
                            <span className="block font-normal text-slate-500">{supplier?.name || 'Supplier'} • {formatDate(row.transaction.request_date)}</span>
                          </td>
                          <td className="px-3 py-2.5 text-right">{formatCurrency(row.supplierPayable)}</td>
                          <td className="px-3 py-2.5 text-right text-emerald-700">{formatCurrency(row.supplierPaid)}</td>
                          <td className="px-3 py-2.5 text-right">{formatCurrency(row.supplierAdvance)}</td>
                          <td className="px-3 py-2.5 text-right font-bold text-red-700">{formatCurrency(row.supplierDue)}</td>
                          <td className="px-3 py-2.5 text-right">{formatCurrency(row.freightPayable)}</td>
                          <td className="px-3 py-2.5 text-right text-emerald-700">{formatCurrency(row.freightPaid)}</td>
                          <td className="px-3 py-2.5 text-right">{formatCurrency(row.freightAdvance)}</td>
                          <td className="px-3 py-2.5 text-right font-bold text-red-700">{formatCurrency(row.freightDue)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
          </Card>

          <Card title="Unallocated Advances" subtitle="Advance vouchers without a linked load are listed here and are not deducted from any load balance.">
            <div className="flex items-center justify-between text-sm">
              <span className="text-slate-600">Unlinked advance payments in the current voucher filters</span>
              <strong className="text-slate-900">{formatCurrency(unallocatedAdvance)}</strong>
            </div>
          </Card>
        </div>
      )}

      {activeTab === 'supplier' && (
        <Card title="Supplier General Ledger" subtitle="Supplier bills, linked payments, unallocated advances, and outstanding balances.">
          {supplierLedgerRows.length === 0 ? (
            <EmptyState icon={<Users size={36} />} title="No supplier balances match these filters" description="Supplier balances appear when a load reaches costing finalization or a voucher is recorded." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b bg-slate-50 text-left text-xs text-slate-600"><th className="px-4 py-3">Supplier</th><th className="px-4 py-3 text-right">Payable</th><th className="px-4 py-3 text-right">Linked Paid</th><th className="px-4 py-3 text-right">Unallocated Advance</th><th className="px-4 py-3 text-right">Balance Due</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{supplierLedgerRows.map((row) => <tr key={row.supplier.id}><td className="px-4 py-3 font-semibold">{row.supplier.name}</td><td className="px-4 py-3 text-right">{formatCurrency(row.payable)}</td><td className="px-4 py-3 text-right text-emerald-700">{formatCurrency(row.paid)}</td><td className="px-4 py-3 text-right">{formatCurrency(row.unlinkedAdvance)}</td><td className="px-4 py-3 text-right font-bold text-red-700">{formatCurrency(row.due)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {activeTab === 'lorry' && (
        <Card title="Hire Lorry Transport Ledger" subtitle="Freight payable per hired vehicle, linked payments, unallocated advances, and outstanding balances.">
          {lorryLedgerRows.length === 0 ? (
            <EmptyState icon={<Truck size={36} />} title="No hire balances match these filters" description="Hire balances appear when finalized loads use a hired vehicle or a hire voucher is recorded." />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="border-b bg-slate-50 text-left text-xs text-slate-600"><th className="px-4 py-3">Vehicle / Lorry</th><th className="px-4 py-3 text-right">Freight Payable</th><th className="px-4 py-3 text-right">Linked Paid</th><th className="px-4 py-3 text-right">Unallocated Advance</th><th className="px-4 py-3 text-right">Balance Due</th></tr></thead>
                <tbody className="divide-y divide-slate-100">{lorryLedgerRows.map((row) => <tr key={row.vehicle.id}><td className="px-4 py-3 font-semibold">{row.vehicle.vehicle_number}</td><td className="px-4 py-3 text-right">{formatCurrency(row.payable)}</td><td className="px-4 py-3 text-right text-emerald-700">{formatCurrency(row.paid)}</td><td className="px-4 py-3 text-right">{formatCurrency(row.unlinkedAdvance)}</td><td className="px-4 py-3 text-right font-bold text-red-700">{formatCurrency(row.due)}</td></tr>)}</tbody>
              </table>
            </div>
          )}
        </Card>
      )}

      {/* Record Payment / Voucher Modal */}
      <Modal
        open={recordModalOpen}
        onClose={() => setRecordModalOpen(false)}
        title={paymentForm.entity_type === 'supplier' ? 'Create Supplier Payment Voucher' : 'Create Hire Lorry Transport Voucher'}
        subtitle="Standard accounting voucher with Debit/Credit heads, bill reference and long narration"
        size="lg"
        footer={
          <>
            <Button variant="outline" onClick={() => setRecordModalOpen(false)}>Cancel</Button>
            {canCreate && <Button onClick={handleSavePayment} disabled={saving || !paymentForm.amount}>
              {saving ? <Spinner size={18} /> : 'Save & Post Voucher'}
            </Button>}
          </>
        }
      >
        <div className="space-y-4">
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <Field label="Voucher No">
              <Input
                value={paymentForm.voucher_no}
                onChange={(e) => setPaymentForm({ ...paymentForm, voucher_no: e.target.value })}
                placeholder="VOC-..."
              />
            </Field>

            <Field label="Voucher Date">
              <Input
                type="date"
                value={paymentForm.payment_date}
                onChange={(e) => setPaymentForm({ ...paymentForm, payment_date: e.target.value })}
              />
            </Field>
          </div>

          <Field label="Payment For">
            <Select
              value={paymentForm.entity_type}
              onChange={(e) => {
                const et = e.target.value as PaymentEntityType;
                setPaymentForm({ ...paymentForm, entity_type: et, transaction_id: '', amount: '' });
              }}
            >
              <option value="supplier">Scrap Supplier (Material Account)</option>
              <option value="hire_lorry">Hire Lorry Transporter (Freight Account)</option>
            </Select>
          </Field>

          {paymentForm.entity_type === 'supplier' ? (
            <Field label="Supplier Account (Debit Head)">
              <Select
                value={paymentForm.supplier_id}
                onChange={(e) => setPaymentForm({ ...paymentForm, supplier_id: e.target.value, transaction_id: '' })}
              >
                <option value="">Select supplier</option>
                {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
              </Select>
            </Field>
          ) : (
            <Field label="Hire Vehicle Account (Debit Head)">
              <Select
                value={paymentForm.vehicle_id}
                onChange={(e) => setPaymentForm({ ...paymentForm, vehicle_id: e.target.value, transaction_id: '' })}
              >
                <option value="">Select hired vehicle</option>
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
            label="Linked Collection Load / Bill Reference"
            hint="Leave unlinked if advance paid prior to load finalization"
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
                setPaymentForm({
                  ...paymentForm,
                  transaction_id: txId,
                  amount: due || paymentForm.amount,
                  reference: txn ? `Bill #${txn.transaction_number}` : paymentForm.reference,
                });
              }}
            >
              <option value="">No Load Linked (Advance / Pre-weighing Disbursement)</option>
              {transactions
                .filter((tx) => {
                  if (paymentForm.entity_type === 'supplier') {
                    return !paymentForm.supplier_id || referenceId(tx.supplier_id) === paymentForm.supplier_id;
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

            <Field label="Amount (Debit / Credit) in LKR">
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
            <Field label="Disbursing Account (Credit Head)">
              <Select
                value={paymentForm.payment_mode}
                onChange={(e) => setPaymentForm({ ...paymentForm, payment_mode: e.target.value as PaymentMode })}
              >
                <option value="bank_transfer">Bank Account (NEFT / RTGS)</option>
                <option value="cash">Cash Account</option>
                <option value="cheque">Cheque</option>
                <option value="upi">UPI Account</option>
              </Select>
            </Field>

            <Field label="Reference for Bill / Cheque # / UTR">
              <Input
                type="text"
                placeholder="e.g. UTR12345678 or Cheque 00213"
                value={paymentForm.reference}
                onChange={(e) => setPaymentForm({ ...paymentForm, reference: e.target.value })}
              />
            </Field>
          </div>

          <Field label="Short Narration (Table row note)">
            <Input
              type="text"
              value={paymentForm.short_narration}
              onChange={(e) => setPaymentForm({ ...paymentForm, short_narration: e.target.value })}
              placeholder="e.g. Being payment for Profile scrap supply"
            />
          </Field>

          <Field label="Long Narration (Full accounting explanation)">
            <Textarea
              value={paymentForm.long_narration}
              onChange={(e) => setPaymentForm({ ...paymentForm, long_narration: e.target.value })}
              placeholder="e.g. Being part payment disbursed to ABC Metals towards Load SCR-20261115-01 via RTGS. Checked and authorized by Scrap Controller."
              rows={3}
            />
          </Field>
        </div>
      </Modal>
    </div>
  );
}
