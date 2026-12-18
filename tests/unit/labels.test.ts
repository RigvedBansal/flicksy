import { describe, expect, it } from "vitest";
import { cleanLabel } from "@/lib/labels";

describe("cleanLabel", () => {
  it("trims, collapses and strips invisible characters", () => {
    expect(cleanLabel("  Aman \u200b  K ")).toBe("Aman K");
    expect(cleanLabel("")).toBe("");
    expect(cleanLabel(undefined)).toBe("");
  });
  it("rejects links, markup and overlong names", () => {
    expect(cleanLabel("visit www.x.com")).toBeNull();
    expect(cleanLabel("https://evil")).toBeNull();
    expect(cleanLabel("<b>hi</b>")).toBeNull();
    expect(cleanLabel("a".repeat(21))).toBeNull();
    expect(cleanLabel(42)).toBeNull();
  });
});
