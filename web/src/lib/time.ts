// Bhutan time (UTC+6) regardless of the device clock. Ported byte-equivalent
// from js/api.js:10-11. Do not reach for Intl.DateTimeFormat here — the vanilla
// app uses raw UTC arithmetic and so must the port, or sales would drift across
// the midnight boundary for Bhutan users on devices set to another timezone.

export const bt = (ms: number = Date.now()): string =>
  new Date(ms + 6 * 3600e3).toISOString();

export const todayISO = (): string => bt().slice(0, 10);

export const nowTime = (): string => bt().slice(11, 16);

export const dayFrom = (iso: string, n: number): string =>
  new Date(Date.parse(iso + 'T00:00:00Z') + n * 864e5).toISOString().slice(0, 10);
