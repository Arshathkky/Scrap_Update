import { useState } from 'react';
import { AuthProvider, useAuth } from '@/context/AuthContext';
import { AuthPage } from '@/pages/AuthPage';
import { Layout, PageKey } from '@/components/Layout';
import { DashboardPage } from '@/pages/DashboardPage';
import { TransactionsPage } from '@/pages/TransactionsPage';
import { PaymentsPage } from '@/pages/PaymentsPage';
import { SuppliersPage } from '@/pages/SuppliersPage';
import { ScrapItemsPage } from '@/pages/ScrapItemsPage';
import { VehiclesPage } from '@/pages/VehiclesPage';
import { StockPage } from '@/pages/StockPage';
import { ProductionPage } from '@/pages/ProductionPage';
import { TargetsPage } from '@/pages/TargetsPage';
import { Spinner } from '@/components/ui/Common';

function AppContent() {
  const { user, profile, loading } = useAuth();
  const [page, setPage] = useState<PageKey>('dashboard');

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
    transactions: <TransactionsPage />,
    payments: <PaymentsPage />,
    suppliers: <SuppliersPage />,
    'scrap-items': <ScrapItemsPage />,
    vehicles: <VehiclesPage />,
    stock: <StockPage />,
    production: <ProductionPage />,
    targets: <TargetsPage />,
  };

  return (
    <Layout currentPage={page} onNavigate={setPage}>
      {pages[page]}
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
