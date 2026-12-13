import { describe, expect, it } from "vitest";
import type { AreaInfo } from "../src/api";
import { countiesInView } from "../src/counties";

const county = (id: string, bbox: [number, number, number, number]): AreaInfo => ({ id, name: id, short_name: id, level: "county", bbox });
const west = county("west", [0, 0, 1, 1]), east = county("east", [1, 0, 2, 1]), far = county("far", [10, 10, 11, 11]);

describe("countiesInView", () => {
  it("lists the counties on screen, nearest the centre first", () => {
    expect(countiesInView([west, east, far], [0.9, 0.4, 1.3, 0.6])).toEqual(["east", "west"]);
    expect(countiesInView([west, east, far], [0.2, 0.2, 0.4, 0.4])).toEqual(["west"]);
  });

  it("keeps to `max`, and falls back to the nearest county when none is on screen", () => {
    expect(countiesInView([west, east, far], [-5, -5, 20, 20], 2)).toHaveLength(2);
    expect(countiesInView([west, east, far], [3, 0, 4, 1])).toEqual(["east"]);
  });
});
