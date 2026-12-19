/**
 * Refreshing one language of a per-language catalogue file (`--only hi`, D-023) without touching the
 * others. Used by `catalog:discover` and `catalog:signals`, so a Hindi-only change leaves every
 * English row exactly as it was.
 */

/** Parses `--only hi,en`. Returns null when absent. Every code must be one the script knows. */
export function parseOnly(argv: string[], known: string[]): string[] | null {
  const i = argv.indexOf("--only");
  if (i < 0) return null;
  const langs = (argv[i + 1] ?? "")
    .split(",")
    .map((l) => l.trim())
    .filter(Boolean);
  if (!langs.length) throw new Error("--only needs a language, for example --only hi");
  for (const l of langs) {
    if (!known.includes(l)) throw new Error(`--only ${l}: this script knows ${known.join(", ")}`);
  }
  return langs;
}

/**
 * Rows in `order` by language. Languages in `only` come from `fresh`, the rest from `old` unchanged
 * and in their old order. Old rows in a language outside `order` are kept at the end.
 */
export function mergeLanguages<T>(o: {
  order: string[];
  only: string[];
  fresh: T[];
  old: T[];
  langOf: (row: T) => string;
}): T[] {
  const out: T[] = [];
  for (const lang of o.order) {
    const from = o.only.includes(lang) ? o.fresh : o.old;
    out.push(...from.filter((r) => o.langOf(r) === lang));
  }
  out.push(...o.old.filter((r) => !o.order.includes(o.langOf(r)) && !o.only.includes(o.langOf(r))));
  return out;
}

/**
 * The file-level fetch time after a partial refresh: the oldest data still in the file, so the
 * 150-day refresh rule (TMDB allows six months of caching) is judged by the stalest rows.
 */
export const oldestFetch = (a: string | undefined, b: string) => (a && Date.parse(a) < Date.parse(b) ? a : b);
