// Geometry and snapping for the home page poster fan, kept apart from React so it can be unit tested.
//
// The fan has a continuous position `pos`, counted in posters. Whole numbers are resting places; a
// finger or trackpad moves it through fractions, and letting go snaps it to a whole number. Moving
// `pos` up by one slides every poster one place left and brings a new one in on the right.

/** Degrees between neighbouring posters. */
export const FAN_STEP_DEG = 9;
/** Pixels a finger or mouse travels to move the fan by one poster. */
export const FAN_STEP_PX = 64;

/** Where a poster sits and how it looks, given its place in the fan and how far the fan has turned. */
export function fanCard(offset: number, shift: number, mid: number) {
  const e = offset - shift; // places from the centre, fractional while dragging
  return {
    rotate: e * FAN_STEP_DEG,
    // Posters beyond either end are present but invisible, and fade in as the fan turns to them.
    opacity: Math.max(0, Math.min(1, mid + 1 - Math.abs(e))),
    zIndex: 10 - Math.round(Math.abs(e) * 2),
  };
}

/** The resting place to snap to on release. A quick flick moves on even if it travelled less than half a poster. */
export function settle(pos: number, velocity: number): number {
  const base = Math.round(pos);
  const rest = pos - base;
  // velocity is in px/ms; dragging left (negative) moves the fan forward.
  const flick =
    Math.abs(velocity) > 0.35 && Math.abs(rest) > 0.08 && Math.sign(rest) === Math.sign(-velocity);
  return flick ? base + Math.sign(rest) : base;
}

/** How far one wheel event turns the fan, in posters. Capped so a big jump never skips past a poster. */
export function wheelTurn(e: {
  deltaX: number;
  deltaY: number;
  deltaMode: number;
  shiftKey: boolean;
}): number {
  // Shift + wheel scrolls sideways on mice without a horizontal wheel. Some browsers report it as deltaY.
  const dx = e.deltaX || (e.shiftKey ? e.deltaY : 0);
  if (!dx || (Math.abs(dx) <= Math.abs(e.deltaY) && !e.shiftKey)) return 0; // vertical: leave page scrolling alone
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? 400 : 1;
  return Math.max(-0.5, Math.min(0.5, (dx * unit) / (FAN_STEP_PX * 1.5)));
}

/**
 * Where a burst of wheel or trackpad scrolling comes to rest, given how far the burst moved the fan.
 * A third of a poster is enough to move on, so one notch of Shift + wheel works in both directions.
 */
export function settleWheel(pos: number, travelled: number): number {
  const from = Math.round(pos - travelled);
  return from + Math.sign(travelled) * Math.floor(Math.abs(travelled) + 0.7);
}
