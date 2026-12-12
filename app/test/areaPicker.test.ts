// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import { mountAreaPicker } from "../src/areaPicker";

const areas = [
  { id: "portland", name: "Portland city", short_name: "Portland", level: "city" },
  { id: "york", name: "York County, Maine", short_name: "York County", level: "county" },
  { id: "knox", name: "Knox County, Maine", short_name: "Knox County", level: "county" },
];

describe("mountAreaPicker", () => {
  it("lists cities then counties with the current area chosen, and reports a pick", () => {
    document.body.innerHTML = `<div class="side-head"></div>`;
    const go = vi.fn();
    const select = mountAreaPicker(document.querySelector(".side-head")!, areas, "york", go);
    expect([...select.querySelectorAll("optgroup")].map((g) => g.label)).toEqual(["Cities", "Counties"]);
    expect([...select.options].map((o) => o.value)).toEqual(["portland", "york", "knox"]);
    expect(select.value).toBe("york");
    select.value = "knox";
    select.dispatchEvent(new Event("change"));
    expect(go).toHaveBeenCalledWith("knox");
  });
});
