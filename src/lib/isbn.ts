/** Strip Goodreads' ="..." wrapper, hyphens and spaces. Returns digits/X only. */
export function cleanIsbn(raw: unknown): string {
  if (raw == null) return '';
  return String(raw)
    .replace(/^="?|"$/g, '')
    .replace(/[^0-9Xx]/g, '')
    .toUpperCase();
}

export function isValidIsbn10(s: string): boolean {
  if (!/^\d{9}[\dX]$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 10; i++) sum += (s[i] === 'X' ? 10 : Number(s[i])) * (10 - i);
  return sum % 11 === 0;
}

export function isValidIsbn13(s: string): boolean {
  if (!/^\d{13}$/.test(s)) return false;
  let sum = 0;
  for (let i = 0; i < 13; i++) sum += Number(s[i]) * (i % 2 ? 3 : 1);
  return sum % 10 === 0;
}

export function isbn10to13(s: string): string | undefined {
  if (!isValidIsbn10(s)) return undefined;
  const core = '978' + s.slice(0, 9);
  let sum = 0;
  for (let i = 0; i < 12; i++) sum += Number(core[i]) * (i % 2 ? 3 : 1);
  return core + ((10 - (sum % 10)) % 10);
}

export function isbn13to10(s: string): string | undefined {
  if (!isValidIsbn13(s) || !s.startsWith('978')) return undefined;
  const core = s.slice(3, 12);
  let sum = 0;
  for (let i = 0; i < 9; i++) sum += Number(core[i]) * (10 - i);
  const c = (11 - (sum % 11)) % 11;
  return core + (c === 10 ? 'X' : String(c));
}

/** Normalize any ISBN-ish value to {isbn13, isbn10}. Amazon ASINs (B0...) are returned separately. */
export function parseIsbn(raw: unknown): { isbn13?: string; isbn10?: string; asin?: string } {
  const rawStr = raw == null ? '' : String(raw).replace(/^="?|"$/g, '').trim();
  if (/^B0[0-9A-Z]{8}$/i.test(rawStr)) return { asin: rawStr.toUpperCase() };
  const s = cleanIsbn(raw);
  if (isValidIsbn13(s)) return { isbn13: s, isbn10: isbn13to10(s) };
  if (isValidIsbn10(s)) return { isbn10: s, isbn13: isbn10to13(s) };
  return {};
}
