// The study-area picker in the sidebar's header, shown when the server holds every area
// (`synthpop serve --all`). Picking an area loads the map again with that area's data.
import type { AreaInfo } from "./api";

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);

/** The areas by kind: the whole state, cities (places), counties. */
export const groupAreas = (areas: AreaInfo[]) => ({
  state: areas.filter((a) => a.level === "state"),
  places: areas.filter((a) => a.level !== "state" && a.level !== "county"),
  counties: areas.filter((a) => a.level === "county"),
});

/** A select listing the state, then places, then counties, with `current` chosen; `go` gets the picked id. */
export function mountAreaPicker(after: HTMLElement, areas: AreaInfo[], current: string, go: (id: string) => void): HTMLSelectElement {
  const wrap = document.createElement("div");
  wrap.className = "area-pick";
  const group = (label: string, list: AreaInfo[]) => list.length
    ? `<optgroup label="${label}">${list.map((a) => `<option value="${esc(a.id)}"${a.id === current ? " selected" : ""}>${esc(a.short_name)}</option>`).join("")}</optgroup>`
    : "";
  const { state, places, counties } = groupAreas(areas);
  wrap.innerHTML = `<label for="area-select">Study area</label>
    <select id="area-select">${group("State", state)}${group("Cities", places)}${group("Counties", counties)}</select>`;
  const select = wrap.querySelector("select")!;
  select.addEventListener("change", () => go(select.value));
  after.after(wrap);
  return select;
}
