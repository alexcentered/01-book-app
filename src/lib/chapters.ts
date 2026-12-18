/** Chapter labels as she types them: "12", "Ch 12", "Prologue", "Part 2 · 3", "Bonus epilogue". */

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

/** Strips a leading "chapter"/"ch." so "Ch 12" and "12" group together. */
export function normalizeChapter(raw?: string): string | undefined {
  const t = raw?.trim().replace(/\s+/g, ' ');
  if (!t) return undefined;
  return t.replace(/^(chapter|chap\.?|ch\.?)\s*/i, '') || undefined;
}

export function chapterLabel(c?: string): string {
  if (!c) return 'General';
  return /^\d+[a-z]?$/i.test(c) ? `Chapter ${c}` : c;
}

const rank = (c: string) => (/^(prologue|preface|foreword|intro)/i.test(c) ? 0 : /^(epilogue|afterword|bonus|extended)/i.test(c) ? 2 : 1);

/** Reading order: front matter, chapters in natural order, back matter; notes with no chapter last. */
export function compareChapters(a?: string, b?: string): number {
  if (!a || !b) return a ? -1 : b ? 1 : 0;
  return rank(a) - rank(b) || collator.compare(a, b);
}

/** Groups items by chapter in reading order. */
export function groupByChapter<T extends { chapter?: string }>(items: T[]): { chapter?: string; items: T[] }[] {
  const m = new Map<string | undefined, T[]>();
  for (const it of items) {
    const k = normalizeChapter(it.chapter);
    m.set(k, [...(m.get(k) ?? []), it]);
  }
  return [...m.entries()].sort(([a], [b]) => compareChapters(a, b)).map(([chapter, items]) => ({ chapter, items }));
}

/** The chapter of her most recent note, so the next note lands in the same place by default. */
export function lastChapter<T extends { chapter?: string; createdAt: number }>(items: T[]): string | undefined {
  return [...items].filter((n) => normalizeChapter(n.chapter)).sort((a, b) => b.createdAt - a.createdAt)[0]?.chapter;
}

/** Suggests the next numbered chapter after the highest one used. */
export function nextChapter(chapters: (string | undefined)[]): string | undefined {
  const nums = chapters.map((c) => normalizeChapter(c)).filter((c): c is string => !!c && /^\d+$/.test(c)).map(Number);
  return nums.length ? String(Math.max(...nums) + 1) : undefined;
}
