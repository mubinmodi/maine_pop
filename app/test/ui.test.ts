// @vitest-environment happy-dom
import { describe, expect, it, vi } from "vitest";
import type { Schema } from "../src/api";
import { mountControls, type State } from "../src/controls";
import { availableTabs, heightLayer, newUiState, normalizeView, pruneFilters, validTab } from "../src/ui";
import { schema as peopleSchema, womenOnly } from "./fixture";

const cats = (...ids: string[]) => ids.map((id) => ({ id, label: id }));
const schema = (available = true): Schema => {
  const s = peopleSchema();
  return {
    ...s,
    confidence: { high: "CV ≤ 12%", medium: "CV 12–40%", low: "CV > 40%" },
    datapoints: { ...s.datapoints, available, presets: [womenOnly] },
    variables: [
      { id: "population", label: "People", kind: "total", unit: "person", universe: null, available: true, categories: cats("total") },
      ...s.variables.map((v) => (v.kind === "datapoint" ? { ...v, categories: cats("yes", "no") } : v)),
    ],
  };
};
const state = (over: Partial<State> = {}): State => ({
  variable: "population", category: "total", measure: "estimate", scheme: "green_blue", height: "population",
  filters: [], confidence: "flag", extruded: true, ...over,
});
const handlers = () => ({
  onChange: vi.fn(), onNewDatapoint: vi.fn(), onEditDatapoint: vi.fn(), onDeleteDatapoint: vi.fn(), onSearchPick: vi.fn(), onExport: vi.fn(),
});

describe("tabs", () => {
  it("offers Health models only when the server can compute them", () => {
    expect(availableTabs(schema(true))).toEqual(["areas", "people", "models"]);
    expect(availableTabs(schema(false))).toEqual(["areas", "people"]);
  });

  it("falls back to Areas when the remembered tab is gone", () => {
    expect(validTab("models", schema(false))).toBe("areas");
    expect(validTab("people", schema(false))).toBe("people");
  });
});

describe("measure and palette combinations", () => {
  it("shows totals as counts and drops the comparison palette without Share", () => {
    const s = normalizeView(state({ measure: "share", scheme: "vs_city" }), schema());
    expect(s.measure).toBe("estimate");
    expect(s.scheme).toBe("green_blue");
  });

  it("keeps Share and the comparison palette for a category variable", () => {
    const s = normalizeView(state({ variable: "tenure", category: "renter", measure: "share", scheme: "vs_city" }), schema());
    expect([s.measure, s.scheme, s.category]).toEqual(["share", "vs_city", "renter"]);
  });

  it("replaces a missing variable or category with a valid one", () => {
    expect(normalizeView(state({ variable: "gone", category: "x" }), schema())).toMatchObject({ variable: "population", category: "total" });
    expect(normalizeView(state({ variable: "test_dp", category: "x", measure: "share" }), schema()).category).toBe("yes");
  });
});

describe("filters", () => {
  it("drops filters on a deleted model and keeps the others", () => {
    const filters = [
      { variable: "test_dp", category: "yes", op: ">" as const, value: 0.1, measure: "share" as const },
      { variable: "tenure", category: "renter", op: ">" as const, value: 0.3, measure: "share" as const },
    ];
    const after = schema();
    after.variables = after.variables.filter((v) => v.id !== "test_dp");
    expect(pruneFilters(filters, after)).toEqual([filters[1]]);
  });
});

describe("3D", () => {
  it("is flat with 3D off and restores the chosen height when it comes back on", () => {
    const s = state({ height: "households" });
    expect(heightLayer(s)).toEqual({ variable: "households", category: "total" });
    s.extruded = false;
    expect(heightLayer(s)).toBeNull();
    s.extruded = true;
    expect(heightLayer(s)).toEqual({ variable: "households", category: "total" });
    expect(heightLayer({ ...s, height: "color", variable: "tenure", category: "renter" })).toEqual({ variable: "tenure", category: "renter" });
  });
});

describe("sidebar controls", () => {
  const mount = (el: HTMLElement, s: State, ui = newUiState(), h = handlers(), sc = schema()) => { mountControls(el, sc, s, ui, h); return { ui, h }; };

  it("lists existing area filters on the first mount", () => {
    const el = document.createElement("div");
    mount(el, state({ filters: [{ variable: "tenure", category: "renter", op: ">", value: 0.25, measure: "share" }] }));
    expect(el.querySelectorAll("#filters li")).toHaveLength(1);
    expect(el.querySelector("#filters li")!.textContent).toContain("Tenure: Renter share > 25%");
    expect(el.querySelector<HTMLElement>('[data-sec="filters"] .count-badge')!.hidden).toBe(false);
  });

  it("keeps the tab, open sections, filters and search text across a remount", () => {
    const el = document.createElement("div");
    document.body.append(el);
    const s = state();
    const { ui, h } = mount(el, s);
    el.querySelector<HTMLButtonElement>("#tab-people")!.click();
    const filters = el.querySelector<HTMLDetailsElement>('details[data-sec="filters"]')!;
    filters.open = true;
    filters.dispatchEvent(new Event("toggle"));
    const q = el.querySelector<HTMLInputElement>("#q")!;
    q.value = "Congress";
    q.dispatchEvent(new Event("input"));
    el.querySelector<HTMLInputElement>("#fval")!.value = "5";
    el.querySelector<HTMLButtonElement>("#fadd")!.click();
    expect(h.onChange).toHaveBeenCalledTimes(1);

    mountControls(el, schema(), s, ui, h);
    expect(el.querySelector("#tab-people")!.getAttribute("aria-selected")).toBe("true");
    expect(el.querySelector<HTMLElement>("#tp-people")!.hidden).toBe(false);
    expect(el.querySelector<HTMLElement>("#tp-areas")!.hidden).toBe(true);
    expect(el.querySelector<HTMLDetailsElement>('details[data-sec="filters"]')!.open).toBe(true);
    expect(el.querySelectorAll("#filters li")).toHaveLength(1);
    expect(el.querySelector<HTMLInputElement>("#q")!.value).toBe("Congress");
    el.remove();
  });

  it("switches tabs with the keyboard without touching the map", () => {
    const el = document.createElement("div");
    document.body.append(el);
    const { ui, h } = mount(el, state());
    const tab = (id: string) => el.querySelector<HTMLButtonElement>(`#tab-${id}`)!;
    tab("areas").dispatchEvent(new KeyboardEvent("keydown", { key: "ArrowRight", bubbles: true }));
    expect(ui.tab).toBe("people");
    expect(document.activeElement).toBe(tab("people"));
    tab("people").dispatchEvent(new KeyboardEvent("keydown", { key: "End", bubbles: true }));
    expect(ui.tab).toBe("models");
    expect(tab("models").tabIndex).toBe(0);
    expect(tab("areas").tabIndex).toBe(-1);
    tab("models").dispatchEvent(new KeyboardEvent("keydown", { key: "Home", bubbles: true }));
    expect(ui.tab).toBe("areas");
    expect(h.onChange).not.toHaveBeenCalled();
    el.remove();
  });

  it("omits Health models and reopens on Areas when models are unavailable", () => {
    const el = document.createElement("div");
    const ui = newUiState();
    ui.tab = "models";
    mount(el, state(), ui, handlers(), schema(false));
    expect(el.querySelector("#tab-models")).toBeNull();
    expect(ui.tab).toBe("areas");
  });

  it("hides the category for totals and disables Share", () => {
    const el = document.createElement("div");
    mount(el, state());
    expect(el.querySelector<HTMLElement>("#cat-field")!.hidden).toBe(true);
    expect(el.querySelector<HTMLInputElement>('input[name="measure"][value="share"]')!.disabled).toBe(true);
    expect(el.querySelector<HTMLInputElement>('input[name="scheme"][value="vs_city"]')!.disabled).toBe(true);
    expect(el.querySelector("#extruded")).toBeNull();          // the only 3D switch is on the map
  });
});
