// Exchange-rate table + utilities. The live fetch from open.er-api.com (12-hour
// stale cache, offline badge) lands in Phase 3 wrapped in a TanStack Query
// under the ['fx'] key, as the brief §4 lays out. For now the fallback table
// is the sole source — enough to render the <CurrencyPicker> correctly.
// Ported from script.js:14-26.

export const FX_FALLBACK: Record<string, number> = {
  USD: 1, BTN: 83.5, INR: 83.5, EUR: 0.92, GBP: 0.79, JPY: 150, CNY: 7.2, AUD: 1.52,
  CAD: 1.37, CHF: 0.88, SGD: 1.34, HKD: 7.8, NZD: 1.66, KRW: 1350, THB: 35.5, MYR: 4.7,
  IDR: 15700, PHP: 56, VND: 25000, LKR: 300, NPR: 133, BDT: 110, PKR: 278, MVR: 15.4,
  AED: 3.67, SAR: 3.75, QAR: 3.64, KWD: 0.31, TRY: 32, RUB: 92, ZAR: 18.5, NGN: 1500,
  KES: 130, EGP: 48, BRL: 5.1, MXN: 17, ARS: 900, SEK: 10.6, NOK: 10.7, DKK: 6.9,
};

export const fxRates = (): Record<string, number> => FX_FALLBACK;

export const currencyCodes = (): string[] =>
  Object.keys(fxRates()).filter((c) => /^[A-Z]{3}$/.test(c)).sort();

export const currencyName = (c: string): string => {
  try { return new Intl.DisplayNames(['en'], { type: 'currency' }).of(c) || c; } catch { return c; }
};

const symCache: Record<string, string> = {};
export const currencySymbol = (c: string): string => {
  if (symCache[c]) return symCache[c];
  let sym = c;
  try {
    const part = new Intl.NumberFormat('en', { style: 'currency', currency: c, currencyDisplay: 'narrowSymbol' })
      .formatToParts(0).find((x) => x.type === 'currency');
    if (part) sym = part.value;
  } catch { /* ignore */ }
  if (c === 'BTN') sym = 'Nu.';
  symCache[c] = sym;
  return sym;
};

export const fxRate = (from: string, to: string): number => {
  const r = fxRates();
  return r[from] && r[to] ? r[to] / r[from] : 1;
};
