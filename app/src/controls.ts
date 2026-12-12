import { areaOf, search, type Filter, type RiskModel, type Schema, type SearchHit, type Variable } from "./api";
import { icon } from "./icons";
import { SCHEMES, type ConfidenceMode, type Scheme } from "./mapLayer";
import {
  HEIGHT_LABELS, TAB_LABELS, availableTabs, bindSections, bindTabs, defaultCategory, keepFocus, normalizeView, showsCategory, validTab,
  type HeightBy, type UiState,
} from "./ui";

export type State = {
  variable: string;
  category: string;
  measure: "estimate" | "share";
  scheme: Scheme;
  height: HeightBy;
  filters: Filter[];
  confidence: ConfidenceMode;
  extruded: boolean;
};

type Handlers = {
  onChange: () => void;
  onNewDatapoint: (preset: RiskModel | null) => void;
  onEditDatapoint: (id: string) => void;
  onDeleteDatapoint: (id: string) => void;
  onSearchPick: (hit: SearchHit) => void;
  onExport: (format: "csv" | "geojson") => void;
};

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
// Listeners outside the rebuilt markup (document clicks) are dropped on the next mount.
const mounts = new WeakMap<HTMLElement, AbortController>();

/** Builds every control from /api/schema, so a new catalog variable shows up here with no code change.
 * `el` is the sidebar body: search, the tab list and one panel per tab. The People panel is
 * an empty slot (#people-slot) that main.ts fills with its own section. */
export function mountControls(el: HTMLElement, schema: Schema, state: State, ui: UiState, h: Handlers) {
  mounts.get(el)?.abort();
  const ac = new AbortController(), signal = ac.signal;
  mounts.set(el, ac);
  keepFocus(el, () => render(el, schema, state, ui, h, signal));
}

function render(el: HTMLElement, schema: Schema, state: State, ui: UiState, h: Handlers, signal: AbortSignal) {
  const area = areaOf(schema);
  const vars = schema.variables.filter((v) => v.available);
  const models = vars.filter((v) => v.kind === "datapoint");
  normalizeView(state, schema);
  ui.tab = validTab(ui.tab, schema);
  const tabs = availableTabs(schema);
  const find = (id: string) => vars.find((v) => v.id === id);

  const varOptions = (selected: string) => {
    const opt = (v: Variable) => `<option value="${esc(v.id)}" ${v.id === selected ? "selected" : ""}>${esc(v.label)}</option>`;
    const census = vars.filter((v) => v.kind !== "datapoint");
    return `<optgroup label="Population and housing">${census.map(opt).join("")}</optgroup>`
      + (models.length ? `<optgroup label="Health models">${models.map(opt).join("")}</optgroup>` : "");
  };
  const catOptions = (variable: string, selected: string) =>
    (find(variable)?.categories ?? []).map((c) => `<option value="${esc(c.id)}" ${c.id === selected ? "selected" : ""}>${esc(c.label)}</option>`).join("");
  const filterVar = find("age65_no_hs") ?? vars.find((v) => v.kind !== "total") ?? vars[0];
  const filterVars = vars;
  const badge = (n: number, label: string) => `<span class="count-badge" ${n ? "" : "hidden"} aria-label="${n} ${label}">${n}</span>`;

  const sec = (key: string, title: string, body: string, extra = "") =>
    `<details class="sec" data-sec="${key}"><summary>${icon("chevron", "chev")}<span>${title}</span>${extra}</summary><div class="sec-body">${body}</div></details>`;

  el.innerHTML = `
    <div class="search" role="search">
      <label for="q" class="visually-hidden">Search an address, block group or tract</label>
      <div class="search-box">${icon("search")}
        <input id="q" type="search" placeholder="Search an address or area" autocomplete="off"
          role="combobox" aria-autocomplete="list" aria-expanded="false" aria-controls="hits" />
      </div>
      <ul id="hits" role="listbox" aria-label="Search results"></ul>
    </div>
    <div class="tabs" role="tablist" aria-label="Map tools">
      ${tabs.map((t) => `<button type="button" role="tab" id="tab-${t}" data-tab="${t}" aria-controls="tp-${t}"
        aria-selected="${t === ui.tab}" tabindex="${t === ui.tab ? 0 : -1}">${TAB_LABELS[t]}</button>`).join("")}
    </div>
    <div class="tab-panels">
      <section role="tabpanel" id="tp-areas" aria-labelledby="tab-areas" ${ui.tab === "areas" ? "" : "hidden"}>
        <div class="field">
          <label for="var">Color areas by</label>
          <select id="var">${varOptions(state.variable)}</select>
        </div>
        <div class="field" id="cat-field">
          <label for="cat">Category</label>
          <select id="cat">${catOptions(state.variable, state.category)}</select>
        </div>
        <fieldset class="field seg" id="measure-group">
          <legend class="visually-hidden">Measure</legend>
          <label><input type="radio" name="measure" value="estimate"><span id="m-count">Count</span></label>
          <label><input type="radio" name="measure" value="share"><span id="m-share">Share</span></label>
        </fieldset>
        <p class="hint" id="measure-hint"></p>
        ${sec("filters", "Area filters", `
          <div class="field"><label for="fvar">Show areas where</label><select id="fvar">${filterVars.map((v) =>
            `<option value="${esc(v.id)}" ${v.id === filterVar?.id ? "selected" : ""}>${esc(v.label)}</option>`).join("")}</select></div>
          <div class="field" id="fcat-field"><label for="fcat">Category</label><select id="fcat">${catOptions(filterVar?.id ?? "", defaultCategory(filterVar ?? { categories: [] } as unknown as Variable))}</select></div>
          <div class="row">
            <select id="fmeasure" aria-label="Filter measure"><option value="share">share</option><option value="estimate">count</option></select>
            <select id="fop" aria-label="Comparison"><option>&gt;</option><option>&gt;=</option><option>&lt;</option><option>&lt;=</option></select>
            <input id="fval" type="number" value="10" step="any" aria-label="Threshold" /><span id="funit">%</span>
          </div>
          <div class="row"><button type="button" id="fadd" class="btn">${icon("plus")}Add filter</button>
            <button type="button" id="fclear" class="btn ghost">Clear all</button></div>
          <ul id="filters" class="filters" aria-label="Active area filters"></ul>
          <p class="hint" id="filters-empty">No area filters. Areas that don't match are drawn grey.</p>`,
          badge(state.filters.length, "active filters"))}
        ${sec("confidence", "Confidence", `
          <fieldset class="seg" id="conf-group"><legend class="visually-hidden">Low-confidence areas</legend>
            ${(["show", "flag", "hide"] as const).map((m) => `<label><input type="radio" name="conf" value="${m}"><span>${m === "flag" ? "Fade low" : m === "hide" ? "Hide low" : "Show all"}</span></label>`).join("")}
          </fieldset>
          <p class="hint">Confidence grades each value by its coefficient of variation: high ${esc(schema.confidence.high ?? "")}, medium ${esc(schema.confidence.medium ?? "")}, low ${esc(schema.confidence.low ?? "")}.</p>`)}
        ${sec("style", "Map style and height", `
          <fieldset class="schemes" id="scheme-group"><legend>Colors</legend>
            ${(Object.keys(SCHEMES) as Scheme[]).map((k) => `<label><input type="radio" name="scheme" value="${k}">
              <span class="swatches" aria-hidden="true">${SCHEMES[k].colors.map((c) => `<i style="background:rgb(${c.join(",")})"></i>`).join("")}</span><span>${esc(SCHEMES[k].label)}</span></label>`).join("")}
          </fieldset>
          <p class="hint" id="scheme-hint"></p>
          <div class="field"><label for="height">Height by</label><select id="height">
            ${(Object.keys(HEIGHT_LABELS) as HeightBy[]).map((k) => `<option value="${k}">${HEIGHT_LABELS[k][0].toUpperCase() + HEIGHT_LABELS[k].slice(1)}</option>`).join("")}
          </select></div>
          <p class="hint">Turn 3D on or off with the 3D button on the map.</p>`)}
        ${sec("export", "Export areas", `
          <p class="hint" id="export-scope" aria-live="polite"></p>
          <div class="row"><button type="button" id="csv" class="btn ghost">${icon("download")}CSV</button>
            <button type="button" id="geojson" class="btn ghost">${icon("download")}GeoJSON</button></div>`)}
      </section>
      <section role="tabpanel" id="tp-people" aria-labelledby="tab-people" ${ui.tab === "people" ? "" : "hidden"}>
        <div id="people-slot"></div>
      </section>
      ${tabs.includes("models") ? `<section role="tabpanel" id="tp-models" aria-labelledby="tab-models" ${ui.tab === "models" ? "" : "hidden"}>
        <p class="hint">A health model gives every synthetic person a chance of a condition such as diabetes or Alzheimer's, from their age, sex and other traits. The map updates as you adjust it.</p>
        <h2 class="sub">Saved models</h2>
        <ul class="dp-list">${models.map((v) => {
          const m = v.model;
          const about = m && (m.description || m.source)
            ? `<details class="dp-about" data-sec="about-${esc(v.id)}"><summary>About this model</summary>
                ${m.description ? `<p>${esc(m.description)}</p>` : ""}${m.source ? `<p class="hint">Source: ${esc(m.source)}</p>` : ""}</details>` : "";
          return `<li>
            <div class="dp-row">
              <button type="button" class="link" data-show="${esc(v.id)}" aria-pressed="${state.variable === v.id}" title="Color the map by this model">${esc(v.label)}</button>
              <span class="dp-actions">
                <button type="button" class="btn ghost tiny" data-edit="${esc(v.id)}" aria-label="Edit ${esc(v.label)}">${icon("pencil")}Edit</button>
                <button type="button" class="btn ghost tiny danger" data-del="${esc(v.id)}" aria-label="Delete ${esc(v.label)}">${icon("trash")}</button>
              </span>
            </div>${about}</li>`;
        }).join("") || `<li class="none">No saved models yet. Start one below; saving makes it a map variable for everyone.</li>`}</ul>
        <div class="field"><label for="dp-preset">Start from a preset</label>
          <select id="dp-preset"><option value="">Choose a preset…</option>
            ${schema.datapoints.presets.map((p) => `<option value="${esc(p.id)}">${esc(p.label)}</option>`).join("")}</select></div>
        <div class="row"><button type="button" id="dp-new" class="btn">${icon("plus")}New model</button></div>
      </section>` : ""}
    </div>`;

  const $ = <T extends HTMLElement>(id: string) => el.querySelector<T>(`#${id}`)!;
  // Stop the browser restoring old selections on reload: the state object is the truth.
  el.querySelectorAll("input, select, textarea").forEach((x) => x.setAttribute("autocomplete", "off"));
  bindSections(el, ui, signal);
  bindTabs(el.querySelector<HTMLElement>(".tabs")!, (t) => { ui.tab = t; });
  $<HTMLSelectElement>("height").value = state.height;
  el.querySelectorAll<HTMLInputElement>('input[name="conf"]').forEach((r) => (r.checked = r.value === state.confidence));

  const syncView = () => {
    normalizeView(state, schema);
    const v = find(state.variable);
    const isTotal = v?.kind === "total", isModel = v?.kind === "datapoint";
    $("cat-field").hidden = !showsCategory(v);
    $("m-count").textContent = isModel ? "Expected cases" : "Count";
    $("m-share").textContent = isModel ? "Rate" : "Share";
    el.querySelectorAll<HTMLInputElement>('input[name="measure"]').forEach((r) => {
      if (r.value === "share") r.disabled = isTotal;
      r.checked = r.value === state.measure;
    });
    $("measure-hint").textContent = isTotal ? "Totals are shown as counts." : "";
    // "vs <area>" compares shares, so it needs the share measure.
    const vs = el.querySelector<HTMLInputElement>('input[name="scheme"][value="vs_city"]')!;
    vs.disabled = state.measure !== "share";
    el.querySelectorAll<HTMLInputElement>('input[name="scheme"]').forEach((r) => (r.checked = r.value === state.scheme));
    $("scheme-hint").textContent = vs.disabled
      ? `Choose Share to compare each area with ${area.short_name} as a whole.`
      : state.scheme === "vs_city" ? `Blue is below ${area.short_name}'s share, red above, grey about the same.` : "";
    el.querySelectorAll<HTMLButtonElement>("button[data-show]").forEach((b) => b.setAttribute("aria-pressed", String(b.dataset.show === state.variable)));
  };
  syncView();

  const setVariable = (id: string) => {
    state.variable = id;
    const v = find(id)!;
    state.category = defaultCategory(v);
    $<HTMLSelectElement>("var").value = id;
    $<HTMLSelectElement>("cat").innerHTML = catOptions(state.variable, state.category);
    if (v.kind !== "total") state.measure = "share";
    syncView();
    h.onChange();
  };
  $<HTMLSelectElement>("var").onchange = (e) => setVariable((e.target as HTMLSelectElement).value);
  $<HTMLSelectElement>("cat").onchange = (e) => { state.category = (e.target as HTMLSelectElement).value; h.onChange(); };
  el.querySelectorAll<HTMLInputElement>('input[name="measure"]').forEach((r) =>
    r.addEventListener("change", () => { state.measure = r.value as State["measure"]; syncView(); h.onChange(); }));
  el.querySelectorAll<HTMLInputElement>('input[name="scheme"]').forEach((r) =>
    r.addEventListener("change", () => { state.scheme = r.value as Scheme; syncView(); h.onChange(); }));
  $<HTMLSelectElement>("height").onchange = (e) => { state.height = (e.target as HTMLSelectElement).value as HeightBy; h.onChange(); };
  el.querySelectorAll<HTMLInputElement>('input[name="conf"]').forEach((r) =>
    r.addEventListener("change", () => { state.confidence = r.value as ConfidenceMode; h.onChange(); }));

  // Area filters: independent of the People filters, listed on every mount.
  const syncFilterCat = () => {
    const v = find($<HTMLSelectElement>("fvar").value);
    $("fcat-field").hidden = !v || v.categories.length < 2;
  };
  $<HTMLSelectElement>("fvar").onchange = (e) => {
    const v = find((e.target as HTMLSelectElement).value)!;
    $<HTMLSelectElement>("fcat").innerHTML = catOptions(v.id, defaultCategory(v));
    syncFilterCat();
  };
  syncFilterCat();
  $<HTMLSelectElement>("fmeasure").onchange = (e) => { $("funit").textContent = (e.target as HTMLSelectElement).value === "share" ? "%" : ""; };
  const renderFilters = () => {
    const list = $("filters");
    list.innerHTML = state.filters.map((f, i) => {
      const v = find(f.variable);
      const c = v?.categories.find((x) => x.id === f.category);
      const val = f.measure === "share" ? `${+(f.value * 100).toFixed(2)}%` : `${f.value}`;
      const what = `${v?.label ?? f.variable}${v && v.categories.length > 1 ? `: ${c?.label ?? f.category}` : ""} ${f.measure === "share" ? "share" : "count"} ${f.op} ${val}`;
      return `<li><span>${esc(what)}</span><button type="button" data-i="${i}" class="chip-x" aria-label="Remove filter ${esc(what)}">${icon("close")}</button></li>`;
    }).join("");
    list.querySelectorAll<HTMLButtonElement>("button").forEach((b) =>
      (b.onclick = () => { state.filters.splice(+b.dataset.i!, 1); renderFilters(); h.onChange(); $("fadd").focus(); }));
    $("filters-empty").hidden = state.filters.length > 0;
    $<HTMLButtonElement>("fclear").hidden = !state.filters.length;
    const b = el.querySelector<HTMLElement>('[data-sec="filters"] .count-badge')!;
    b.hidden = !state.filters.length;
    b.textContent = String(state.filters.length);
    b.setAttribute("aria-label", `${state.filters.length} active filters`);
  };
  renderFilters();
  $("fadd").onclick = () => {
    const measure = $<HTMLSelectElement>("fmeasure").value as Filter["measure"];
    const raw = parseFloat($<HTMLInputElement>("fval").value);
    if (Number.isNaN(raw)) { $<HTMLInputElement>("fval").focus(); return; }
    state.filters.push({
      variable: $<HTMLSelectElement>("fvar").value, category: $<HTMLSelectElement>("fcat").value,
      op: $<HTMLSelectElement>("fop").value as Filter["op"], value: measure === "share" ? raw / 100 : raw, measure,
    });
    renderFilters();
    h.onChange();
  };
  $("fclear").onclick = () => { state.filters = []; renderFilters(); h.onChange(); $("fadd").focus(); };

  bindSearch(el, ui, h, signal);

  // Health models
  el.querySelector<HTMLButtonElement>("#dp-new")?.addEventListener("click", () => h.onNewDatapoint(null));
  el.querySelector<HTMLSelectElement>("#dp-preset")?.addEventListener("change", (e) => {
    const id = (e.target as HTMLSelectElement).value;
    const p = schema.datapoints.presets.find((x) => x.id === id);
    (e.target as HTMLSelectElement).value = "";
    if (p) h.onNewDatapoint(p);
  });
  el.querySelectorAll<HTMLButtonElement>("button[data-show]").forEach((b) => (b.onclick = () => setVariable(b.dataset.show!)));
  el.querySelectorAll<HTMLButtonElement>("button[data-edit]").forEach((b) => (b.onclick = () => h.onEditDatapoint(b.dataset.edit!)));
  el.querySelectorAll<HTMLButtonElement>("button[data-del]").forEach((b) => (b.onclick = () => h.onDeleteDatapoint(b.dataset.del!)));

  $("csv").onclick = () => h.onExport("csv");
  $("geojson").onclick = () => h.onExport("geojson");
}

/** Search with keyboard selection. A response for an older query is ignored. */
function bindSearch(el: HTMLElement, ui: UiState, h: Handlers, signal: AbortSignal) {
  const q = el.querySelector<HTMLInputElement>("#q")!, hits = el.querySelector<HTMLUListElement>("#hits")!;
  q.value = ui.query;
  let timer = 0, seq = 0, res: SearchHit[] = [];
  const show = (html: string) => { hits.innerHTML = html; q.setAttribute("aria-expanded", String(!!html)); };
  const close = () => show("");
  const options = () => Array.from(hits.querySelectorAll<HTMLLIElement>("li[data-i]"));
  const pick = (i: number) => { close(); q.focus(); h.onSearchPick(res[i]); };
  q.addEventListener("input", () => {
    ui.query = q.value;
    clearTimeout(timer);
    const my = ++seq, text = q.value;
    if (text.trim().length < 2) { close(); return; }
    timer = window.setTimeout(async () => {
      let r: SearchHit[];
      try { r = await search(text); } catch {
        if (my === seq) show(`<li class="none" role="presentation">Search is unavailable right now.</li>`);
        return;
      }
      if (my !== seq) return;                       // the query changed meanwhile
      res = r;
      show(r.map((x, i) => `<li role="option" id="hit-${i}" data-i="${i}" tabindex="-1" aria-selected="false">${esc(x.label)}<span>${x.kind === "address" ? "address" : esc(x.level.replace("_", " "))}</span></li>`).join("")
        || `<li class="none" role="presentation">No places match “${esc(text)}”.</li>`);
      options().forEach((li) => {
        li.onclick = () => pick(+li.dataset.i!);
        li.onkeydown = (ev) => {
          const all = options(), k = all.indexOf(li);
          if (ev.key === "Enter" || ev.key === " ") { ev.preventDefault(); pick(k); }
          else if (ev.key === "ArrowDown") { ev.preventDefault(); all[Math.min(k + 1, all.length - 1)].focus(); }
          else if (ev.key === "ArrowUp") { ev.preventDefault(); if (k === 0) q.focus(); else all[k - 1].focus(); }
          else if (ev.key === "Home") { ev.preventDefault(); all[0].focus(); }
          else if (ev.key === "End") { ev.preventDefault(); all[all.length - 1].focus(); }
          else if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); close(); q.focus(); }
        };
        li.onfocus = () => { options().forEach((o) => o.setAttribute("aria-selected", String(o === li))); q.setAttribute("aria-activedescendant", li.id); };
      });
    }, 200);
  }, { signal });
  q.addEventListener("keydown", (e) => {
    if (e.key === "ArrowDown" && options().length) { e.preventDefault(); options()[0].focus(); }
    else if (e.key === "Enter" && options().length) { e.preventDefault(); pick(0); }
    else if (e.key === "Escape" && hits.innerHTML) { e.preventDefault(); e.stopPropagation(); close(); }
  }, { signal });
  document.addEventListener("pointerdown", (e) => {
    if (!el.querySelector(".search")?.contains(e.target as Node)) close();
  }, { signal });
}
