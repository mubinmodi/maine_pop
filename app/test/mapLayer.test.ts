import { describe, expect, it } from "vitest";
import type { LayerValues } from "../src/api";
import { visibleFeatures } from "../src/mapLayer";

const square = (id: string, x: number): GeoJSON.Feature => ({
  type: "Feature", properties: { id },
  geometry: { type: "Polygon", coordinates: [[[x, 0], [x + 1, 0], [x + 1, 1], [x, 1], [x, 0]]] },
});
const geo = (): GeoJSON.FeatureCollection => ({ type: "FeatureCollection", features: [square("a", 0), square("b", 10)] });
const values = (low: string): LayerValues => ({
  level: "parcel", variable: "population", category: "total", measure: "estimate", breaks: [], max: 1, filtered_count: null,
  values: { a: [1, 0, "high", true], b: [1, 0, low === "b" ? "low" : "high", true] },
});
const ids = (fc: GeoJSON.FeatureCollection) => fc.features.map((f) => f.properties!.id);

describe("visibleFeatures", () => {
  it("hands back the same object while the window and hidden areas stay the same", () => {
    const g = geo(), win = [-1, -1, 2, 2];
    const first = visibleFeatures(g, win, null);
    expect(ids(first)).toEqual(["a"]);
    expect(visibleFeatures(g, [...win], null)).toBe(first);      // an equal window, as a new array
  });

  it("builds a new list when the window or the hidden areas change", () => {
    const g = geo(), first = visibleFeatures(g, null, null);
    expect(ids(first)).toEqual(["a", "b"]);
    const moved = visibleFeatures(g, [9, -1, 12, 2], null);
    expect(ids(moved)).toEqual(["b"]);
    const lowHidden = visibleFeatures(g, null, values("b"));
    expect(ids(lowHidden)).toEqual(["a"]);
    expect(visibleFeatures(g, null, values("b"))).not.toBe(lowHidden);   // new values may hide others
  });
});
