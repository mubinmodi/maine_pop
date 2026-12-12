// Interface-only state and the rules that keep the area view valid. Nothing here changes
// what the API computes: it decides which controls show, which combinations are allowed,
// and keeps the sidebar's tab, open sections and focus across a remount.
import type { Filter, Schema, Variable } from "./api";
import type { Scheme } from "./mapLayer";

export type Tab = "areas" | "people" | "models";
export const TAB_LABELS: Record<Tab, string> = { areas: "Areas", people: "People", models: "Health models" };

/** Sidebar state that is not part of the map's State: kept across remountControls(). */
export type UiState = {
  tab: Tab;
  open: Record<string, boolean>;     // <details data-sec> open or closed, by section key
  query: string;                     // the search box's text
};

export const newUiState = (): UiState => ({ tab: "areas", open: {}, query: "" });

/** The tabs this server supports: Health models only when data points can be computed. */
export function availableTabs(schema: Schema): Tab[] {
  return schema.datapoints.available ? ["areas", "people", "models"] : ["areas", "people"];
}

/** The tab to show: the remembered one if it still exists, else Areas. */
export const validTab = (tab: Tab, schema: Schema): Tab => (availableTabs(schema).includes(tab) ? tab : "areas");

/** Whether a variable needs a category picker (more than one choice, and not a total or a model). */
export const showsCategory = (v: Variable | undefined) =>
  !!v && v.kind !== "total" && v.kind !== "datapoint" && v.categories.length > 1;

/** The category a variable opens on: "yes" for yes/no variables and models, else the first. */
export const defaultCategory = (v: Variable) => (v.categories.some((c) => c.id === "yes") ? "yes" : v.categories[0]?.id ?? "total");

type View = { variable: string; category: string; measure: "estimate" | "share"; scheme: Scheme };

/** Bring the colour-by choice back to a combination the API and legend support:
 * an available variable and one of its categories, Count for totals, and the
 * "vs area" comparison only with Share (falling back to the default palette). */
export function normalizeView<T extends View>(state: T, schema: Schema): T {
  const vars = schema.variables.filter((v) => v.available);
  let v = vars.find((x) => x.id === state.variable);
  if (!v) {
    v = vars.find((x) => x.id === "population") ?? vars[0];
    if (!v) return state;
    state.variable = v.id;
    state.category = defaultCategory(v);
  }
  if (!v.categories.some((c) => c.id === state.category)) state.category = defaultCategory(v);
  if (v.kind === "total") state.measure = "estimate";
  if (state.scheme === "vs_city" && state.measure !== "share") state.scheme = "green_blue";
  return state;
}

/** Area filters that still point at an available variable and category (a deleted model's go). */
export const pruneFilters = (filters: Filter[], schema: Schema): Filter[] =>
  filters.filter((f) => schema.variables.some((v) => v.available && v.id === f.variable && v.categories.some((c) => c.id === f.category)));

export type HeightBy = "population" | "households" | "housing_units" | "color";

/** What the 3D height is drawn from, or null when the map is flat. Flat is a single switch
 * (`extruded`), so the chosen Height by survives turning 3D off and on again. */
export function heightLayer(s: { extruded: boolean; height: HeightBy; variable: string; category: string }) {
  if (!s.extruded) return null;
  return s.height === "color" ? { variable: s.variable, category: s.category } : { variable: s.height, category: "total" };
}

export const HEIGHT_LABELS: Record<HeightBy, string> = {
  population: "people", households: "households", housing_units: "housing units", color: "selected category (count)",
};

/** Re-render `el` and put the keyboard focus back on the element with the same id, if it had it. */
export function keepFocus(el: HTMLElement, render: () => void) {
  const active = document.activeElement as HTMLElement | null;
  const id = active && el.contains(active) ? active.id : "";
  const sel = active instanceof HTMLInputElement ? [active.selectionStart, active.selectionEnd] : null;
  render();
  if (!id) return;
  const again = el.querySelector<HTMLElement>(`#${CSS.escape(id)}`);
  if (!again) return;
  again.focus({ preventScroll: true });
  if (sel && again instanceof HTMLInputElement && sel[0] !== null) {
    try { again.setSelectionRange(sel[0], sel[1]); } catch { /* not a text input */ }
  }
}

/** Remember which <details data-sec> are open, and reopen them after a re-render. */
export function bindSections(el: HTMLElement, ui: UiState, signal?: AbortSignal) {
  el.querySelectorAll<HTMLDetailsElement>("details[data-sec]").forEach((d) => {
    const key = d.dataset.sec!;
    if (key in ui.open) d.open = ui.open[key];
    d.addEventListener("toggle", () => { ui.open[key] = d.open; }, { signal });
  });
}

/** Tabs with roving focus: arrows, Home and End move between them; a tab switch only shows
 * another panel (it never touches the map or its data). */
export function bindTabs(list: HTMLElement, onSelect: (tab: Tab) => void) {
  const tabs = () => Array.from(list.querySelectorAll<HTMLButtonElement>('[role="tab"]'));
  const select = (t: HTMLButtonElement, focus: boolean) => {
    for (const x of tabs()) {
      const on = x === t;
      x.setAttribute("aria-selected", String(on));
      x.tabIndex = on ? 0 : -1;
      const panel = document.getElementById(x.getAttribute("aria-controls")!);
      if (panel) panel.hidden = !on;
    }
    if (focus) t.focus();
    onSelect(t.dataset.tab as Tab);
  };
  for (const t of tabs()) {
    t.addEventListener("click", () => select(t, false));
    t.addEventListener("keydown", (e) => {
      const all = tabs(), i = all.indexOf(t);
      const to = e.key === "ArrowRight" || e.key === "ArrowDown" ? all[(i + 1) % all.length]
        : e.key === "ArrowLeft" || e.key === "ArrowUp" ? all[(i - 1 + all.length) % all.length]
        : e.key === "Home" ? all[0] : e.key === "End" ? all[all.length - 1] : null;
      if (!to) return;
      e.preventDefault();
      select(to, true);
    });
  }
}
