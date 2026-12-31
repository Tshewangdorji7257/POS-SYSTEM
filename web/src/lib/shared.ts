// The ONLY place that may read window.Pricing / window.Catalog. Every other file
// in src/ imports from here. The `<script src="/shared/*">` tags in index.html
// load the UMD modules before React boots, so these globals are always set.
// Per CLAUDE.md rule 4 and MIGRATION_PROMPT §2.

export interface PricingBillLine {
  price: number; qty: number; discount?: number; taxRate: number; inclusive: boolean;
  taxable: number; tax: number; total: number;
}
export interface PricingBill {
  lines: PricingBillLine[]; subtotal: number; discount: number; taxable: number;
  tax: number; charges: number; total: number;
  adjust: { base: number; tierPct: number; tierAmt: number; manualType: string; manualValue: number; manualAmt: number; extra: number };
}
export interface PricingPromotion { id: string; name: string; percent: number; scope: 'all' | 'category' | 'product'; target: string; starts: string; ends: string; active: boolean | 0 | 1 }
export interface PricingTaxRate { id: string; rate: number; mode: 'inclusive' | 'exclusive'; active: boolean | 0 | 1; isDefault?: boolean | 0 | 1; effectiveDate?: string }

export interface PricingUnit { factor: number; sellPrice?: number | null; wholesalePrice?: number | null }

export interface PricingApi {
  unitPrice(p: { sellPrice: number; wholesalePrice?: number | null }, unit: PricingUnit | null, level: 'retail' | 'wholesale'): number;
  round2(n: number): number;
  lineTax(price: number, qty: number, discount: number, rate: number, inclusive: boolean): { taxable: number; tax: number; total: number };
  computeBill(lines: Array<{ price: number; qty: number; discount?: number; taxRate: number; inclusive: boolean }>, opts?: { tierPct?: number; billDiscount?: { type: 'percent' | 'value'; value: number } | null; charges?: number }): PricingBill;
  promotionFor(promos: PricingPromotion[] | null | undefined, product: { id: string; parentId?: string | null; category?: string }, date: string): PricingPromotion | null;
  lineDiscount(price: number, qty: number, manual: number, promo: PricingPromotion | null): number;
  taxFor(taxId: string | null | undefined, rates: PricingTaxRate[] | null | undefined, date: string, registered: boolean): { rate: number; inclusive: boolean };
}

export interface CatalogType { label: string; modules: string[] }
export interface CatalogRole { screens: string[]; actions: string[] }
export interface CatalogApi {
  UNITS: Record<string, [string, string, number?]>;
  HARDWARE_UNITS: string[];
  unitCode(x: string): string;
  unitName(u: string): string;
  isDecimalUnit(u: string): boolean;
  TYPES: Record<string, CatalogType>;
  MODULES: Record<string, [string, number?]>;
  OPTIONAL: string[];
  ACTIONS: Record<string, string>;
  ROLES: Record<string, CatalogRole | null>;
  PAYMENTS: { wallets: string[]; banks: string[]; methods: string[] };
  JOB_STATUSES: string[];
  ORDER_STATUSES: string[];
  full(role: string): boolean;
  modulesFor(type: string, settings: unknown, planModules?: string[] | null): string[];
  permsOf(user: { role: string; perms?: CatalogRole | null }): CatalogRole;
}

declare global {
  interface Window {
    Pricing: PricingApi;
    Catalog: CatalogApi;
    LOGO_DATA_URI?: string;
    QRCode?: unknown; // vendored qrcode.js
  }
}

if (typeof window === 'undefined' || !window.Pricing || !window.Catalog) {
  // Fast failure beats a mystery render later. The <script src="/shared/*"> tags
  // in index.html must load before src/main.tsx; if they didn't, the proxy or
  // the Express server is misconfigured.
  throw new Error('shared/pricing.js and shared/catalog.js must load before the React app. Check vite.config.ts proxy and the <script> tags in index.html.');
}

export const Pricing: PricingApi = window.Pricing;
export const Catalog: CatalogApi = window.Catalog;
export const brandLogo = (): string => window.LOGO_DATA_URI || '';
