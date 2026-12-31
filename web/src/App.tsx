import { useEffect } from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { Shell } from './components/Shell';
import { Toast } from './components/Toast';
import { RequireScreen } from './components/RequireScreen';
import { Login } from './screens/Login';
import { Register } from './screens/Register';
import { PlatformLogin } from './screens/PlatformLogin';
import { Platform } from './screens/Platform';
import { Dashboard } from './lib/features/dashboard/Dashboard';
import { Pos } from './lib/features/pos/Pos';
import { Receipt } from './lib/features/pos/Receipt';
import { Invoices } from './lib/features/pos/Invoices';
import { Quotations, QuotationPage } from './lib/features/pos/Quotations';
import { Audit } from './lib/features/people/Audit';
import { Products } from './lib/features/stock/Products';
import { Inventory } from './lib/features/stock/Inventory';
import { Purchases } from './lib/features/stock/Purchases';
import { Serials } from './lib/features/stock/Serials';
import { Promotions } from './lib/features/stock/Promotions';
import { Customers } from './lib/features/people/Customers';
import { Suppliers } from './lib/features/people/Suppliers';
import { Employees } from './lib/features/people/Employees';
import { Branches } from './lib/features/people/Branches';
import { Settings } from './lib/features/people/Settings';
import { Subscription } from './lib/features/people/Subscription';
import { Payments } from './lib/features/finance/Payments';
import { Cash } from './lib/features/finance/Cash';
import { Expenses } from './lib/features/finance/Expenses';
import { Gst } from './lib/features/finance/Gst';
import { Commissions } from './lib/features/finance/Commissions';
import { Reports } from './lib/features/finance/Reports';
import { Finance } from './lib/features/finance/Finance';
import { Orders } from './lib/features/service/Orders';
import { Tables } from './lib/features/service/Tables';
import { Appointments } from './lib/features/service/Appointments';
import { Patients, PatientRecord, Prescriptions } from './lib/features/service/Patients';
import { Jobs } from './lib/features/service/Jobs';
import { Rooms } from './lib/features/service/Rooms';
import { Reservations } from './lib/features/service/Reservations';
import { api } from './lib/api';
import { useSessionStore } from './store/session';

const queryClient = new QueryClient({
  defaultOptions: { queries: { refetchOnWindowFocus: false, retry: false } },
});

function Boot() {
  const signedIn = useSessionStore((s) => s.signedIn);
  const markBooted = useSessionStore((s) => s.markBooted);
  const kind = useSessionStore((s) => s.kind);
  useEffect(() => {
    // One-shot: find out whether the server still has a session for this browser.
    // Equivalent of js/start.js boot() — but we trust BrowserRouter to route
    // from here, so no hash-based bootstrapping.
    api<{ kind: 'business' | 'platform' | null }>('GET', '/auth/me').then(
      (me) => { if (me.kind) signedIn(me.kind); else markBooted(); },
      () => markBooted(),
    );
  }, [signedIn, markBooted]);

  // Hide the boot loader the first time React renders anything.
  useEffect(() => {
    const el = document.getElementById('boot-loader');
    if (el) el.remove();
  }, []);

  void kind;
  return null;
}

export default function App() {
  return (
    <QueryClientProvider client={queryClient}>
      <BrowserRouter>
        <Boot />
        <Routes>
          <Route path="/login" element={<Login />} />
          <Route path="/register" element={<Register />} />
          <Route path="/saas-admin-login" element={<PlatformLogin />} />
          <Route path="/saas-admin" element={<Platform />} />
          <Route element={<Shell />}>
            <Route element={<RequireScreen name="dashboard" />}>
              <Route path="/dashboard" element={<Dashboard />} />
            </Route>
            <Route element={<RequireScreen name="pos" />}>
              <Route path="/pos" element={<Pos />} />
            </Route>
            <Route element={<RequireScreen name="invoices" />}>
              <Route path="/invoices" element={<Invoices />} />
            </Route>
            <Route element={<RequireScreen name="quotations" />}>
              <Route path="/quotations" element={<Quotations />} />
              <Route path="/quotations/:id" element={<QuotationPage />} />
            </Route>
            <Route element={<RequireScreen name="audit" />}>
              <Route path="/audit" element={<Audit />} />
            </Route>
            <Route element={<RequireScreen name="receipt" />}>
              <Route path="/invoices/:id" element={<Receipt />} />
            </Route>
            <Route element={<RequireScreen name="products" />}>
              <Route path="/products" element={<Products />} />
              <Route path="/menu" element={<Products />} />
            </Route>
            <Route element={<RequireScreen name="inventory" />}>
              <Route path="/inventory" element={<Inventory />} />
            </Route>
            <Route element={<RequireScreen name="purchases" />}>
              <Route path="/purchases" element={<Purchases />} />
            </Route>
            <Route element={<RequireScreen name="serials" />}>
              <Route path="/serials" element={<Serials />} />
            </Route>
            <Route element={<RequireScreen name="promotions" />}>
              <Route path="/promotions" element={<Promotions />} />
            </Route>
            <Route element={<RequireScreen name="customers" />}>
              <Route path="/customers" element={<Customers />} />
            </Route>
            <Route element={<RequireScreen name="suppliers" />}>
              <Route path="/suppliers" element={<Suppliers />} />
            </Route>
            <Route element={<RequireScreen name="users" />}>
              <Route path="/users" element={<Employees />} />
            </Route>
            <Route element={<RequireScreen name="branches" />}>
              <Route path="/branches" element={<Branches />} />
            </Route>
            <Route element={<RequireScreen name="settings" />}>
              <Route path="/settings" element={<Settings />} />
            </Route>
            <Route element={<RequireScreen name="subscription" />}>
              <Route path="/subscription" element={<Subscription />} />
              <Route path="/renew" element={<Subscription />} />
            </Route>
            <Route element={<RequireScreen name="payments" />}>
              <Route path="/payments" element={<Payments />} />
            </Route>
            <Route element={<RequireScreen name="cash" />}>
              <Route path="/cash" element={<Cash />} />
            </Route>
            <Route element={<RequireScreen name="expenses" />}>
              <Route path="/expenses" element={<Expenses />} />
            </Route>
            <Route element={<RequireScreen name="gst" />}>
              <Route path="/gst" element={<Gst />} />
            </Route>
            <Route element={<RequireScreen name="commissions" />}>
              <Route path="/commissions" element={<Commissions />} />
            </Route>
            <Route element={<RequireScreen name="reports" />}>
              <Route path="/reports" element={<Reports />} />
            </Route>
            <Route element={<RequireScreen name="finance" />}>
              <Route path="/finance" element={<Finance />} />
            </Route>
            <Route element={<RequireScreen name="orders" />}>
              <Route path="/orders" element={<Orders />} />
            </Route>
            <Route element={<RequireScreen name="tables" />}>
              <Route path="/tables" element={<Tables />} />
            </Route>
            <Route element={<RequireScreen name="appointments" />}>
              <Route path="/appointments" element={<Appointments />} />
            </Route>
            <Route element={<RequireScreen name="patients" />}>
              <Route path="/patients" element={<Patients />} />
              <Route path="/patients/:pid" element={<PatientRecord />} />
            </Route>
            <Route element={<RequireScreen name="prescriptions" />}>
              <Route path="/prescriptions" element={<Prescriptions />} />
            </Route>
            <Route element={<RequireScreen name="jobs" />}>
              <Route path="/jobs" element={<Jobs />} />
            </Route>
            <Route element={<RequireScreen name="rooms" />}>
              <Route path="/rooms" element={<Rooms />} />
            </Route>
            <Route element={<RequireScreen name="reservations" />}>
              <Route path="/reservations" element={<Reservations />} />
            </Route>
            {/* Future screens hang here, each wrapped in its own <RequireScreen>. */}
            <Route path="/" element={<Navigate to="/dashboard" replace />} />
          </Route>
          <Route path="*" element={<Navigate to="/login" replace />} />
        </Routes>
        <Toast />
      </BrowserRouter>
    </QueryClientProvider>
  );
}
