import { useState } from 'react';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { AuthPage } from '@/pages/AuthPage';
import { Layout, PageKey } from '@/components/Layout';
import { DashboardPage } from '@/pages/DashboardPage';
import { TransactionsPage } from '@/pages/TransactionsPage';
import { ReturnsPage } from '@/pages/ReturnsPage';
import { PaymentsPage } from '@/pages/PaymentsPage';
import { SuppliersPage } from '@/pages/SuppliersPage';
import { ScrapItemsPage } from '@/pages/ScrapItemsPage';
import { VehiclesPage } from '@/pages/VehiclesPage';
import { StockPage } from '@/pages/StockPage';
import { ProductionPage } from '@/pages/ProductionPage';
import { ExtrusionPage } from '@/pages/ExtrusionPage';
import { TargetsPage } from '@/pages/TargetsPage';
import { UserManagementPage } from '@/pages/UserManagementPage';
import { Spinner } from '@/components/ui/Common';
import { hasPermission } from '@/lib/permissions';

function AppContent() {
  const { user, profile, loading } = useAuth();
  const [page, setPage] = useState<PageKey>('dashboard');
  const [selectedLoadId, setSelectedLoadId] = useState<string | null>(null);

  function openLoad(transactionId: string) {
    setSelectedLoadId(transactionId);
    setPage('transactions');
  }

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-50">
        <Spinner size={36} />
      </div>
    );
  }

  if (!user || !profile) {
    return <AuthPage />;
  }

  const pages: Record<PageKey, React.ReactNode> = {
    dashboard: <DashboardPage onNavigate={setPage} />,
    transactions: <TransactionsPage initialTransactionId={selectedLoadId} onCloseLoad={() => setSelectedLoadId(null)} />,
    returns: <ReturnsPage />,
    payments: <PaymentsPage onOpenLoad={openLoad} />,
    suppliers: <SuppliersPage />,
    'scrap-items': <ScrapItemsPage />,
    vehicles: <VehiclesPage />,
    stock: <StockPage onOpenLoad={openLoad} />,
    production: <ProductionPage />,
    extrusion: <ExtrusionPage />,
    targets: <TargetsPage onOpenLoad={openLoad} />,
    users: <UserManagementPage />,
  };
  const pageContent = hasPermission(profile, page, 'view')
    ? pages[page]
    : <div className="p-8 text-center text-slate-500">You do not have permission to view this section.</div>;

  return (
    <Layout currentPage={page} onNavigate={setPage}>
      {pageContent}
    </Layout>
  );
}

function App() {
  return (
    <AuthProvider>
      <AppContent />
    </AuthProvider>
  );
}

export default App;
