// Screen labels + nav structure, ported verbatim from js/ui.js:79-82.
import type { BootstrapPayload } from './tenant';

export const NAV_GROUPS: Array<[string, string[]]> = [
  ['', ['dashboard']],
  ['Sell', ['pos', 'quotations', 'tables', 'orders', 'appointments', 'reservations', 'rooms', 'jobs', 'prescriptions', 'cash', 'invoices', 'customers', 'patients']],
  ['Stock', ['products', 'recipes', 'promotions', 'purchases', 'inventory', 'serials', 'suppliers']],
  ['Finance', ['payments', 'expenses', 'finance', 'gst', 'reports', 'commissions']],
  ['Manage', ['users', 'branches', 'audit', 'subscription', 'settings']],
];

const LABELS: Record<string, string> = {
  dashboard: 'Dashboard', pos: 'Point of Sale', quotations: 'Quotations', tables: 'Tables', orders: 'Kitchen Orders',
  recipes: 'Add-ons & Recipes', appointments: 'Appointments', patients: 'Patients',
  prescriptions: 'Prescriptions', jobs: 'Repair Jobs', reservations: 'Reservations',
  rooms: 'Rooms', cash: 'Cash Closing', invoices: 'Sales History', payments: 'Payments',
  customers: 'Customers', promotions: 'Promotions', purchases: 'Purchases', inventory: 'Inventory',
  serials: 'Serials & Warranty', suppliers: 'Suppliers', expenses: 'Expenses',
  finance: 'Profit & Cash Flow', gst: 'GST / Tax', reports: 'Reports', commissions: 'Commissions',
  users: 'Employees', branches: 'Branches', audit: 'Audit Log', subscription: 'Subscription',
  settings: 'Settings', receipt: 'Receipt',
};

const PRODUCTS_LABEL: Record<string, string> = {
  Restaurant: 'Menu', Salon: 'Services & products', Clinic: 'Services & medicines',
  Pharmacy: 'Medicines', Repair: 'Parts & products', Hotel: 'Extras & services',
};

// Icon of each business type, shown when registering and beside the business name.
export const TYPE_ICONS: Record<string, string> = {
  Grocery: 'purchases', Restaurant: 'menu', Clothing: 'promotions', Electronics: 'phone', Pharmacy: 'prescriptions',
  Salon: 'appointments', Clinic: 'patients', Repair: 'jobs', Hotel: 'reservations', Hardware: 'hardware',
};

export const isHardware = (tenant: BootstrapPayload | null | undefined): boolean => tenant?.business.type === 'Hardware';

export function productsLabel(type: string | undefined): string {
  return (type && PRODUCTS_LABEL[type]) || 'Products';
}

export function labelOf(screen: string, tenant: BootstrapPayload | null | undefined): string {
  if (screen === 'products' || screen === 'menu') return productsLabel(tenant?.business.type);
  if (screen === 'customers' && tenant?.modules.includes('reservations')) return 'Guests & Customers';
  return LABELS[screen] || '';
}
