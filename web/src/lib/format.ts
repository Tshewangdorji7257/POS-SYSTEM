// Formatting helpers. React escapes text by default, so escapeHtml is intentionally
// absent here — never reintroduce it.

export const nuFmt = (n: number | string | null | undefined): string =>
  (Number(n) || 0).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 });

export const fmtDate = (iso: string): string => {
  if (!iso) return '';
  // yyyy-mm-dd → dd/mm/yyyy, matching script.js
  if (/^\d{4}-\d{2}-\d{2}/.test(iso)) return `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  return iso;
};

// Port of script.js:284. Matches 2+-letter words only (Unicode-aware), takes the
// first two, then the first char of each, joined and uppercased. The single-
// letter / digit tokens in product names like "Cooking oil 1 L" are skipped.
export const initials = (name: string | null | undefined): string => {
  const cleaned = String(name || '').replace(/\(.*?\)/g, ' ');
  const words = cleaned.match(/[\p{L}\p{M}]{2,}/gu) || [String(name || '?').trim()];
  return words.slice(0, 2).map((w) => w.charAt(0)).join('').toUpperCase();
};
