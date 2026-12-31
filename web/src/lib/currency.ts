// Phase 1 scope: just enough to format money for sidebar/topbar. Full FX
// (open.er-api.com fetch, 12h cache, offline badge) lands in Phase 2 alongside
// the <CurrencyPicker> component.
import { nuFmt } from './format';

export const money = (n: number | string | null | undefined): string => `Nu. ${nuFmt(n)}`;
export const moneyNu = money; // alias to match the vanilla name
