// Narrow views of the bootstrap payload for the dashboard. Fields match the
// server's camelCase output (see js/api.js adapt() and the /bootstrap response).
export interface DashSaleItem { name: string; qty: number; returnedQty: number }
export interface DashSale {
  id: string;
  invoiceNo: string;
  date: string;
  time: string;
  customerId: string | null;
  status: string;
  total: number;
  refunded: number;
  items: DashSaleItem[];
}
export interface DashProduct {
  id: string;
  name: string;
  category?: string;
  sellPrice: number;
  parentId: string | null;
  kind: string;
  tracking: string;
  minStock: number;
  stock: number;
  unit?: string;
  image?: string;
  active: boolean;
  hasVariants: boolean;
  packProductId: string | null;
  recipe?: unknown[];
  expiryDate?: string | null;
  avgCost?: number;
  untracked?: boolean;
}
export interface DashPayment {
  date: string;
  direction: 'in' | 'out';
  status: string;
  method: string;
  amount: number;
}
export interface DashCustomer { id: string; name: string; active?: boolean }
export interface DashOrder { status: string; tableId: string | null; billed: boolean }
export interface DashTable { id: string; active: boolean }
