import { describe, expect, it } from "vitest";
import { FAN_STEP_DEG, fanCard, settle, settleWheel, wheelTurn } from "@/lib/fan";

describe("fan geometry", () => {
  it("places five posters 9 degrees apart, all fully visible, centre on top", () => {
    const cards = [-2, -1, 0, 1, 2].map((o) => fanCard(o, 0, 2));
    expect(cards.map((c) => c.rotate)).toEqual([-18, -9, 0, 9, 18].map((d) => (d / 9) * FAN_STEP_DEG));
    expect(cards.every((c) => c.opacity === 1)).toBe(true);
    expect(Math.max(...cards.map((c) => c.zIndex))).toBe(cards[2].zIndex);
  });

  it("keeps the posters beyond each end invisible until the fan turns towards them", () => {
    expect(fanCard(-3, 0, 2).opacity).toBe(0);
    expect(fanCard(3, 0, 2).opacity).toBe(0);
    // Half-way through a swipe to the left: the right-hand newcomer is half in, the left-most half out.
    expect(fanCard(3, 0.5, 2).opacity).toBeCloseTo(0.5);
    expect(fanCard(-2, 0.5, 2).opacity).toBeCloseTo(0.5);
    expect(fanCard(3, 0.5, 2).rotate).toBeCloseTo(2.5 * FAN_STEP_DEG);
  });
});

describe("snapping on release", () => {
  it("snaps to the nearest poster after a slow drag", () => {
    expect(settle(3.3, 0)).toBe(3);
    expect(settle(3.45, -0.1)).toBe(3);
    expect(settle(2.6, 0)).toBe(3);
  });

  it("moves on after a quick flick, in the direction of the flick", () => {
    expect(settle(3.2, -0.8)).toBe(4); // flicked left: forward
    expect(settle(2.8, 0.8)).toBe(2); // flicked right: back
  });

  it("ignores a flick against the way the fan moved, and a twitch", () => {
    expect(settle(3.2, 0.8)).toBe(3);
    expect(settle(3.05, -2)).toBe(3);
  });
});

describe("wheel and trackpad", () => {
  const wheel = (deltaX: number, deltaY: number, extra: Partial<WheelEvent> = {}) =>
    wheelTurn({ deltaX, deltaY, deltaMode: 0, shiftKey: false, ...extra });

  it("leaves vertical scrolling to the page", () => {
    expect(wheel(0, 120)).toBe(0);
    expect(wheel(10, 40)).toBe(0);
  });

  it("turns the fan on sideways scrolling, a little at a time", () => {
    expect(wheel(48, 2)).toBeCloseTo(0.5);
    expect(wheel(-24, 0)).toBeCloseTo(-0.25);
    expect(wheel(4000, 0)).toBe(0.5); // capped: never skips a poster in one event
  });

  it("treats Shift + wheel as sideways, and wheel lines as 16 px", () => {
    expect(wheel(0, 30, { shiftKey: true })).toBeCloseTo(30 / 96);
    expect(wheel(2, 0, { deltaMode: 1 })).toBeCloseTo(32 / 96);
  });
});

describe("where scrolling comes to rest", () => {
  it("moves on after a third of a poster, in either direction", () => {
    expect(settleWheel(0.48, 0.48)).toBe(1);
    expect(settleWheel(-0.5, -0.5)).toBe(-1); // one notch of Shift + wheel backwards
    expect(settleWheel(0.2, 0.2)).toBe(0);
    expect(settleWheel(1.25, 1.25)).toBe(1);
    expect(settleWheel(1.35, 1.35)).toBe(2);
  });

  it("counts from where the burst started, not from zero", () => {
    expect(settleWheel(5.4, 0.4)).toBe(6);
    expect(settleWheel(4.8, -0.2)).toBe(5);
  });
});
