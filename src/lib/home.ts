/**
 * Homepage versions (DECISIONS.md D-026). Each version leads with one way to pick and offers the other
 * two beside it. The server picks one at random for every page load, among the modes switched on.
 */
export const HOME_VERSIONS = ["quick", "battle", "room"] as const;
export type HomeVersion = (typeof HOME_VERSIONS)[number];

export const parseHomeVersion = (x: unknown): HomeVersion | null =>
  typeof x === "string" && (HOME_VERSIONS as readonly string[]).includes(x) ? (x as HomeVersion) : null;

/** The query parameter a homepage button adds, so the mode it opens knows which version led there. */
export const HOME_PARAM = "home";
