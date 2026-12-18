const WORDS = ["Nobody", "One", "Two", "Three", "Four", "Five", "Six"];
const word = (n: number) => WORDS[n] ?? String(n);

/** Plain-language reason, e.g. "Three want this and two are happy with it." */
export function describeResult(t: { want: number; fine: number }): string {
  const total = t.want + t.fine;
  if (t.want === 0) return "Everyone is open to this.";
  if (t.fine === 0)
    return total === 2 ? "Both of you want this." : `All ${word(total).toLowerCase()} want this.`;
  const wantPart = t.want === 1 ? "One wants this" : `${word(t.want)} want this`;
  const finePart = t.fine === 1 ? "one is happy with it" : `${word(t.fine).toLowerCase()} are happy with it`;
  return `${wantPart} and ${finePart}.`;
}
