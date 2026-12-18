export const MAX_LABEL = 20;

/**
 * Cleans a user-supplied nickname. Returns "" for blank input (caller generates a guest label)
 * or null if the label is not acceptable.
 */
export function cleanLabel(input: unknown): string | null {
  if (input === undefined || input === null) return "";
  if (typeof input !== "string") return null;
  const s = input
    .normalize("NFKC")
    // control, zero-width and bidi override characters
    .replace(/[\u0000-\u001f\u007f-\u009f\u200b-\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g, "")
    .replace(/\s+/g, " ")
    .trim();
  if (s === "") return "";
  if ([...s].length > MAX_LABEL) return null;
  if (/https?:|www\.|[<>]|\.(com|in|net|org|io|xyz)\b/i.test(s)) return null;
  return s;
}
