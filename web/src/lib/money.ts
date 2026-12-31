// Display-currency aware money formatting. Ported from script.js:money().
// For Phase 3 the display currency defaults to the business's base currency
// (so fxFactor === 1 and nothing visibly converts); user-switchable display
// currency lands when the topbar's CurrencyPicker is wired to persist it.
import { nuFmt } from './format';
import { currencySymbol, fxRate } from './fx';
import type { BootstrapPayload } from './tenant';

export function baseCurrency(tenant: BootstrapPayload | null | undefined): string {
  return tenant?.business.baseCurrency || 'BTN';
}

export function displayCurrency(tenant: BootstrapPayload | null | undefined): string {
  return tenant?.business.displayCurrency || baseCurrency(tenant);
}

export function fxFactor(tenant: BootstrapPayload | null | undefined): number {
  return fxRate(baseCurrency(tenant), displayCurrency(tenant));
}

export function makeMoney(tenant: BootstrapPayload | null | undefined) {
  const sym = currencySymbol(displayCurrency(tenant));
  const f = fxFactor(tenant);
  return (n: number | string | null | undefined): string =>
    `${sym} ${nuFmt((Number(n) || 0) * f)}`;
}
