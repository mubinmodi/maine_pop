import maplibregl from "maplibre-gl";
import "maplibre-gl/dist/maplibre-gl.css";
import { MapboxOverlay } from "@deck.gl/mapbox";
import {
  areaId, areaOf, deleteDatapoint, getAreas, exportUrl, getCountiesGeometry, getDetail, getGeometry, getLayer, getPeople, getPeopleRuns, getSchema, previewDatapoint, previewDetail,
  saveDatapoint, type LayerValues, type People, type RiskModel, type Schema,
} from "./api";
import { mountAreaPicker } from "./areaPicker";
import { countiesInView } from "./counties";
import { mountControls, type State } from "./controls";
import { openEditor } from "./editor";
import { levelForZoom, levelLabel, zoomForLevel } from "./levels";
import { divergingBreaks, fmt, renderLegend, renderLevel, setAreaName } from "./mapLayer";
import { showDetail } from "./panel";
import { peopleLayers, peopleTooltip } from "./peopleLayers";
import { mountPeopleControls, mountPeopleHere, peopleZoomHint, renderPeopleLegend } from "./peoplePanels";
import { initShell } from "./shell";
import { HEIGHT_LABELS, heightLayer, newUiState, normalizeView, pruneFilters } from "./ui";
import { MIN_ZOOM, PeopleView, type PeopleState } from "./peopleView";
import { Population } from "./population";
import { HouseholdCard } from "./householdCard";
import { Player } from "./player";
import { PersonTable } from "./personTable";

// Zoom that frames an area's people when it is clicked.
const PEOPLE_ZOOM: Record<string, number> = { tract: 14.5, block_group: 15, block: 16, parcel: 17.5 };
const MAX_TRACTS = 12;     // a county's people load at most this many tracts at once
const CULL_OVER = 20000;   // levels with more features than this draw only those near the screen

/** Each feature's bounding box [west, south, east, north], by its id. */
function boundingBoxes(fc: GeoJSON.FeatureCollection): Map<string, number[]> {
  const out = new Map<string, number[]>();
  for (const f of fc.features) {
    const box = [Infinity, Infinity, -Infinity, -Infinity];
    const walk = (c: unknown): void => {
      if (Array.isArray(c) && typeof c[0] === "number") {
        const [x, y] = c as number[];
        box[0] = Math.min(box[0], x); box[1] = Math.min(box[1], y); box[2] = Math.max(box[2], x); box[3] = Math.max(box[3], y);
      } else if (Array.isArray(c)) c.forEach(walk);
    };
    walk((f.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon | null)?.coordinates ?? []);
    if (box[0] <= box[2]) out.set(String(f.properties?.id), box);
  }
  return out;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const BASEMAP = "https://basemaps.cartocdn.com/gl/positron-gl-style/style.json";

async function start() {
  // A server holding every study area: the address names one (?area=york), else the default.
  const areas = await getAreas();
  if (areas && !areas.some((a) => a.id === areaId())) {
    location.replace(`?area=${encodeURIComponent(areas[0].id)}`);
    return;
  }
  if (areas) {
    mountAreaPicker(document.querySelector<HTMLElement>("#controls .side-head")!, areas, areaId()!,
      (id) => location.assign(`?area=${encodeURIComponent(id)}`));
  }
  let schema: Schema = await getSchema();
  document.getElementById("disclosure-text")!.textContent = schema.disclosure;
  const area = areaOf(schema);
  const perArea = area.level !== "city";           // a county loads its people a few tracts at a time
  let tracts: string[] = [];
  setAreaName(area.short_name);
  document.getElementById("area-name")!.textContent = area.short_name;
  document.getElementById("area-state")!.hidden = area.level === "state";   // "Maine", not "Maine, Maine"
  document.title = `${area.short_name} Synthetic Population · Map`;

  const state: State = {
    variable: "population", category: "total", measure: "estimate", scheme: "green_blue", height: "population",
    filters: [], confidence: "flag", extruded: true,
  };
  // The sidebar's own state (tab, open sections, search text): kept across remountControls().
  const ui = newUiState();
  let selected: string | null = null;
  let current = { level: "", color: null as LayerValues | null };
  // While a data point is being edited, the map colours by its live preview.
  let editing: { model: RiskModel; editor: ReturnType<typeof openEditor>; saved: boolean } | null = null;
  let loading = false;

  const map = new maplibregl.Map({
    container: "map", style: BASEMAP, center: [-70.27, 43.665], zoom: 12, pitch: 45, bearing: -15,
    maxBounds: [[-70.6, 43.5], [-69.9, 43.85]], attributionControl: { compact: true },
  });
  // A study area other than Portland (a county) brings its own extent: start on it, and pan only near it.
  const bbox = areaOf(schema).bbox;
  if (bbox) {
    const [w, s, e, n] = bbox, pad = 0.15;
    map.setMaxBounds([[w - pad, s - pad], [e + pad, n + pad]]);
    map.fitBounds([[w, s], [e, n]], { padding: 40, pitch: 45, bearing: -15, duration: 0 });
  }
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "top-right");
  // 3D on/off: extrudes areas (parcels as buildings) or lays them flat. The only 3D switch:
  // state.extruded is the single source of truth; Height by (in Map style) is kept while flat.
  const toggle3d = document.createElement("button");
  toggle3d.type = "button";
  toggle3d.className = "toggle-3d";
  toggle3d.textContent = "3D";
  toggle3d.setAttribute("aria-label", "3D buildings and areas");
  const sync3d = () => {
    toggle3d.setAttribute("aria-pressed", String(state.extruded));
    toggle3d.title = state.extruded ? "3D on: turn off to lay areas flat" : "3D off: turn on to raise areas by height";
  };
  toggle3d.onclick = () => { state.extruded = !state.extruded; sync3d(); refresh(); };
  map.addControl({
    onAdd: () => { const g = document.createElement("div"); g.className = "maplibregl-ctrl maplibregl-ctrl-group"; g.append(toggle3d); return g; },
    onRemove: () => {},
  }, "top-right");
  // Keep the canvas filling its box if the map was created while hidden or narrow.
  new ResizeObserver(() => map.resize()).observe(document.getElementById("map-wrap")!);
  const overlay = new MapboxOverlay({
    interleaved: false, layers: [],
    getTooltip: (info) => {
      const tip = view ? peopleTooltip(view, info) : undefined;
      if (tip !== undefined) return tip ? { html: tip, className: "tip" } : null;
      const object = info.object;
      const id = object?.properties?.id as string | undefined;
      const v = id && current.color?.values[id];
      if (!id) return null;
      const label = editing ? { label: editing.model.label, kind: "total" } : schema.variables.find((x) => x.id === state.variable);
      const cat = editing ? "" : label && "categories" in label ? label.categories.find((c) => c.id === state.category)?.label ?? "" : "";
      return {
        html: `<b>${levelLabel(schema.levels, current.level)}</b> ${id}<br>${label?.label}${label?.kind === "total" || label?.kind === "datapoint" ? "" : ": " + cat}<br>` +
          (v ? `${fmt(v[0], state.measure)} ± ${fmt(1.645 * v[1], state.measure)} · ${v[2]} confidence` : "none placed") +
          `<br><i>synthetic estimate · click for detail</i>`,
        className: "tip",
      };
    },
  });
  map.addControl(overlay as unknown as maplibregl.IControl);

  const status = document.getElementById("status")!;
  const legend = document.getElementById("legend")!;
  const panel = document.getElementById("panel")!;
  const controlsBody = document.getElementById("controls-body")!;
  let seq = 0, detailSeq = 0;
  let cityRate: number | null = null;

  // People: every synthetic household as a circle on its parcel; clicking one shows its
  // people. Data points apply to them in the browser, so households recolour and filter as
  // soon as a data point is added or a slider moves.
  // colorBy starts empty, so people open coloured by the first saved data point (else age).
  const pstate: PeopleState = { show: true, colorBy: "", filters: [] };
  let view: PeopleView | null = null;
  const peopleSection = document.createElement("section");
  peopleSection.className = "people";
  const peopleLegend = document.getElementById("people-legend")!;
  let peopleError = "";
  let areaArgs: Parameters<typeof renderLevel> | null = null;
  let areaLayer: ReturnType<typeof renderLevel> | null = null;
  let areaFaded = false;
  const peopleOn = () => !!view && view.visibleAt(map.getZoom());
  // The simulation player swaps the people layer through every saved run; closing it goes back to main.
  let player: Player | null = null;
  let mainPeople: People | null = null;
  // The person table: clicking a row picks that person and flies to their household.
  let recentre = false;
  const personTable = new PersonTable(document.getElementById("person-table")!, (i) => {
    if (!view) return;
    pstate.show = true;
    recentre = true;
    view.pick(i);
  });
  // The household card: the open household's people.
  const card = new HouseholdCard(document.getElementById("household-card")!, (id) => openDetail("parcel", id));
  const cardEl = document.getElementById("household-card")!, tableEl = document.getElementById("person-table")!;
  // Escape closes the topmost surface only: the household card, then the person table, then the panel
  // (the editor asks before discarding unsaved changes).
  const shell = initShell({
    controls: document.getElementById("controls")!, panel, mapEl: document.getElementById("map")!,
    surfaces: [
      { el: cardEl, open: () => !cardEl.hidden, dismiss: () => view?.close() },
      { el: tableEl, open: () => !tableEl.hidden, dismiss: () => personTable.hide() },
      { el: panel, open: () => !panel.hidden && !document.body.classList.contains("panel-aside"),
        dismiss: () => panel.querySelector<HTMLButtonElement>(".panel-head .close")?.click() },
    ],
  });

  /** When a household opens, zoom in until its circle is big enough to show its people
   * (and recentre on it after a pick from the person table). */
  let lastUnit = -1;
  function fitOpenHousehold() {
    const sel = view?.selection;
    const unit = sel?.unit ?? -1;
    if (!sel || (unit === lastUnit && !recentre)) { lastUnit = unit; recentre = false; return; }
    lastUnit = unit;
    const h = view!.pop.household(unit);
    const scale = 156543.03 * Math.cos((h.lat * Math.PI) / 180);       // metres per pixel at zoom 0
    if (recentre || h.r / (scale / 2 ** map.getZoom()) < 28) {
      const zoom = Math.min(20.5, Math.log2((scale * 60) / Math.max(h.r, 0.5)));
      map.flyTo({ center: [h.lon, h.lat], zoom: Math.max(map.getZoom(), zoom), speed: 1.4 });
    }
    recentre = false;
  }

  // Big levels (a county's parcels and blocks) draw only the features near the screen: the
  // view plus one screen on every side, rebuilt when the view moves out of that window.
  // The whole state's map: blocks and parcels load for the counties on screen only.
  const byCounty = new Set(schema.levels.filter((l) => l.by_county).map((l) => l.id));
  const countyAreas = (areas ?? []).filter((a) => a.level === "county");
  let shownCounties: string[] = [];
  const viewCounties = () => {
    const b = map.getBounds();
    return countiesInView(countyAreas, [b.getWest(), b.getSouth(), b.getEast(), b.getNorth()]);
  };
  const countiesChanged = () => byCounty.has(current.level) && viewCounties().sort().join() !== [...shownCounties].sort().join();

  let areaWindow: number[] | null = null;
  let windowGeometry: GeoJSON.FeatureCollection | null = null;   // the level areaWindow was made for
  const windowed = () => !!areaArgs && areaArgs[1].features.length > CULL_OVER;
  function viewOutsideWindow() {
    if (!windowed()) return false;
    const b = map.getBounds();
    return !areaWindow || b.getWest() < areaWindow[0] || b.getSouth() < areaWindow[1] || b.getEast() > areaWindow[2] || b.getNorth() > areaWindow[3];
  }
  function draw() {
    const fade = peopleOn();
    if (areaArgs && (!areaLayer || fade !== areaFaded || viewOutsideWindow())) {
      const [level, geometry, color, extrude, opts] = areaArgs;
      // A new window only when the level changed or the view left the old one: keeping it
      // keeps the drawn features the same object, so a style change redraws no polygons.
      if (!windowed()) areaWindow = null;
      else if (!areaWindow || windowGeometry !== geometry || viewOutsideWindow()) {
        const b = map.getBounds(), dx = b.getEast() - b.getWest(), dy = b.getNorth() - b.getSouth();
        areaWindow = [b.getWest() - dx, b.getSouth() - dy, b.getEast() + dx, b.getNorth() + dy];
        windowGeometry = geometry;
      }
      areaLayer = renderLevel(level, geometry, color, extrude, { ...opts, fade, window: areaWindow });
      areaFaded = fade;
    }
    const pl = view ? peopleLayers(view, map.getZoom()) : [];
    overlay.setProps({ layers: [areaLayer, ...pl].filter(Boolean) });
    if (view) renderPeopleLegend(peopleLegend, view, map.getZoom());
    else peopleLegend.hidden = true;
    peopleZoomHint(peopleSection, view, map.getZoom());
    card.render(view, peopleOn());
    personTable.refresh();
  }

  /** The People tab: its section is built once and reattached to the tab's slot after every remount. */
  function mountPeople() {
    const slot = document.getElementById("people-slot");
    if (slot && peopleSection.parentElement !== slot) slot.append(peopleSection);
    const scope = !perArea ? undefined
      : view ? `in the ${tracts.length} tract${tracts.length === 1 ? "" : "s"} on screen`
      : "Zoom in to blocks to load the synthetic households there.";
    if (peopleError) { peopleSection.innerHTML = `<p class="hint" role="status">People are unavailable: ${esc(peopleError)}</p>`; return; }
    mountPeopleControls(peopleSection, view, draw, () => view && personTable.show(view),
      player ? () => { pstate.show = true; pstate.anyZoom = true; player!.show(); draw(); } : undefined, scope, ui.open);
    peopleZoomHint(peopleSection, view, map.getZoom());
  }

  /** Colour people by a data point and drop filters on ones that no longer exist. */
  function syncPeople(colorBy?: string) {
    if (!view) return;
    const dims = view.pop.dims(), ids = new Set(dims.map((d) => d.id));
    pstate.filters = pstate.filters.filter((f) => ids.has(f.by));
    if (colorBy && ids.has(colorBy)) pstate.colorBy = colorBy;
    if (!ids.has(pstate.colorBy)) pstate.colorBy = dims.find((d) => d.kind === "datapoint")?.id ?? "age_band";
    mountPeople();
    draw();
  }

  async function refresh() {
    const my = ++seq;
    const level = levelForZoom(schema.levels, map.getZoom()).id;
    loading = true;
    syncExport();
    status.textContent = `Loading ${plural(level)}…`;
    const height = heightLayer(state);
    const measure = editing ? "share" : state.measure;     // a draft data point is shown as its rate
    const vsCity = state.scheme === "vs_city" && measure === "share";
    const counties = byCounty.has(level) ? viewCounties() : undefined;
    shownCounties = counties ?? [];
    const colorReq = editing
      ? previewDatapoint(editing.model, level, measure, state.filters)
      : getLayer(level, state.variable, state.category, state.measure, state.filters, counties);
    const [geometry, color, extrude, city] = await Promise.all([
      counties ? getCountiesGeometry(level, counties) : getGeometry(level),
      colorReq,
      // Heights are only fetched while 3D is on (heightLayer is null otherwise): a flat map never reads them.
      height ? getLayer(level, height.variable, height.category, "estimate", [], counties) : Promise.resolve(null),
      vsCity && !editing ? getLayer(area.level, state.variable, state.category, "share", []) : Promise.resolve(null),
    ]).catch((e) => {
      if (my === seq) { loading = false; syncExport(); status.textContent = `Could not load ${plural(level)}: ${e.message}`; }
      editing?.editor.showError(e.message);
      throw e;
    });
    if (vsCity && editing) {            // compare with the Portland-wide rate of the draft
      const p = color as Awaited<ReturnType<typeof previewDatapoint>>;
      cityRate = p.city.share;
    } else cityRate = null;
    if (my !== seq) return;                       // a newer refresh started meanwhile
    if (editing) {
      const p = color as Awaited<ReturnType<typeof previewDatapoint>>;
      editing.editor.showResult(p);
      // A calibrated draft's tract offsets come from the server: give them to the people layer.
      if (p.model.offsets) { editing.model = { ...editing.model, offsets: p.model.offsets }; view?.pop.setDraft(editing.model); }
    }
    current = { level, color };
    const scheme = vsCity ? "vs_city" : state.scheme === "vs_city" ? "green_blue" : state.scheme;
    const reference = city ? Object.values(city.values)[0]?.[0] ?? 0 : cityRate;
    const breaks = reference !== null
      ? divergingBreaks(Object.values(color.values).filter((v) => v[0] > 0).map((v) => v[0] - reference))
      : color.breaks;
    areaArgs = [level, geometry, color, extrude, {
      extruded: state.extruded, confidence: state.confidence, selected, scheme, reference, breaks,
      onClick: (id) => openDetail(level, id),
    }];
    areaLayer = null;
    draw();
    const v = schema.variables.find((x) => x.id === state.variable)!;
    const title = editing
      ? `${editing.model.label} (draft) ${measure === "share" ? "(rate)" : "(expected cases)"}`
      : `${v.label}${v.kind === "total" || v.kind === "datapoint" ? "" : " · " + v.categories.find((c) => c.id === state.category)?.label}` +
        (state.measure === "share" ? (v.kind === "datapoint" ? " (rate)" : " (share)") : v.kind === "datapoint" ? " (expected cases)" : " (count)");
    const heightLabel = height ? (state.height === "color" ? "selected category" : HEIGHT_LABELS[state.height]) : null;
    const per = isWholeArea(level) ? level.replace(/_/g, " ") : levelLabel(schema.levels, level).toLowerCase();
    const unit = editing || v.kind === "datapoint" ? (measure === "share" ? "share of people counted by the model" : `expected cases per ${per}`)
      : measure === "share" ? `share of ${v.unit === "household" ? "households" : "people"}${v.universe ? ` (${v.universe})` : ""}`
      : `${v.kind === "total" ? v.label.toLowerCase() : v.unit === "household" ? "households" : "people"} per ${per}`;
    renderLegend(legend, title, color as LayerValues, state.confidence, heightLabel, scheme, breaks, reference, unit);
    const n = Object.keys(color.values).length;
    status.textContent = `${levelNames(level)} · ${n.toLocaleString()} area${n === 1 ? "" : "s"}` +
      (color.filtered_count !== null ? ` · ${color.filtered_count.toLocaleString()} match${color.filtered_count === 1 ? "es" : ""} the filters` : "");
    loading = false;
    syncExport();
  }

  /** The first level is the whole study area ("Cumberland County, Maine"): its name is a place, not a kind of area. */
  const isWholeArea = (level: string) => schema.levels[0]?.id === level;
  /** "Block groups" for a kind of area; the place's own name for the whole-area level. */
  const levelNames = (level: string) => isWholeArea(level) ? levelLabel(schema.levels, level) : `${levelLabel(schema.levels, level)}s`;
  /** "block groups", for sentences. */
  const plural = (level: string) => isWholeArea(level) ? levelLabel(schema.levels, level) : levelNames(level).toLowerCase();
  /** The Export section says which level and filters a download covers, and waits while a level loads. */
  function syncExport() {
    const scope = document.getElementById("export-scope");
    if (!scope) return;
    const f = state.filters.length;
    scope.textContent = loading || !current.level ? "Loading the current level…"
      : `${levelNames(current.level)} on the map, ${f ? `${f} area filter${f === 1 ? "" : "s"} applied` : "no filters"}.`;
    for (const id of ["csv", "geojson"]) (document.getElementById(id) as HTMLButtonElement | null)?.toggleAttribute("disabled", loading || !current.level);
  }

  async function openDetail(level: string, id: string) {
    const mine = ++detailSeq;                        // a newer click wins over a slower response
    selected = id;
    const draft = editing?.model ?? null;
    const wasEditing = editing;
    let d: Awaited<ReturnType<typeof getDetail>>;
    try {
      d = draft ? await previewDetail(level, id, draft) : await getDetail(level, id);
    } catch (e) {
      if (mine === detailSeq) status.textContent = `Could not load this area: ${(e as Error).message}`;
      return;
    }
    if (mine !== detailSeq) return;
    const slot = showDetail(panel, d, schema, () => {
      selected = null;
      pstate.focus = null;
      if (draft && wasEditing) startEditing(wasEditing.model, wasEditing.saved, wasEditing.editor.dirty());
      else { panel.hidden = true; refresh(); }
    }, draft ? "Back to editor" : undefined);
    panel.querySelector<HTMLElement>("#panel-title")?.focus({ preventScroll: true });
    if (perArea && level !== area.level && level !== "county" && level !== "state") {
      // Load the clicked area's tract (with the tracts on screen) before counting its people.
      const tract = level === "parcel" ? String(d.area.tract ?? "") : id.slice(0, 11);
      if (tract) {
        slot.innerHTML = `<p class="hint" role="status">Loading the people here…</p>`;
        await loadTracts([tract, ...(await tractsOnScreen()).filter((t) => t !== tract)]).catch(() => {});
        if (mine !== detailSeq || !slot.isConnected) return;   // another area opened meanwhile
        slot.innerHTML = "";
      }
    }
    if (view && level !== area.level && level !== "county" && level !== "state") {
      // The clicked area's own people: summary, table and CSV; people elsewhere fade on the map.
      const focus = { level, id };
      pstate.focus = focus;
      const here = slot;
      const show = () => map.flyTo({ center: [d.area.lon, d.area.lat], zoom: Math.max(map.getZoom(), PEOPLE_ZOOM[level] ?? MIN_ZOOM), speed: 1.4 });
      mountPeopleHere(here, view.pop, focus, show);
      // Clicking a structure while zoomed out goes straight to its people.
      if (pstate.show && map.getZoom() < MIN_ZOOM) show();
    }
    refresh();
  }

  const isSavedId = (id: string) => schema.variables.some((v) => v.kind === "datapoint" && v.id === id);

  function startEditing(model: RiskModel, saved: boolean, dirty = false) {
    // While a slider moves, keep one preview in flight; when it lands, send the latest model.
    let inFlight = false, again = false;
    const preview = () => {
      inFlight = true;
      refresh().catch(() => {}).then(() => {
        if (again) { again = false; preview(); } else inFlight = false;
      });
    };
    const editor = openEditor(panel, schema, model, saved, {
      onChange: (m) => {
        if (editing) editing.model = m;
        view?.pop.setDraft(m);
        draw();
        if (inFlight) again = true; else preview();
      },
      onSave: async (m) => {
        await saveDatapoint(m);
        schema = await getSchema();
        state.filters = pruneFilters(state.filters, schema);
        editing = null;
        panel.hidden = true;
        Object.assign(state, { variable: m.id, category: "yes", measure: "share" });
        for (const f of pstate.filters) if (f.by === view?.pop.draftId()) f.by = `dp:${m.id}`;
        view?.pop.setDraft(null);
        view?.pop.setSchema(schema);
        remountControls();
        syncPeople(`dp:${m.id}`);
        refresh();
      },
      onClose: () => {
        // Filters that followed the draft go back to the saved data point (or drop, if unsaved).
        const draft = view?.pop.draftId();
        if (saved) for (const f of pstate.filters) if (f.by === draft) f.by = `dp:${model.id}`;
        editing = null; panel.hidden = true; view?.pop.setDraft(null); syncPeople(); refresh();
      },
    }, dirty);
    editing = { model, editor, saved };
    view?.pop.setDraft(model);
    // While a saved data point is edited, filters on it follow the draft, so sliders change who shows.
    const draft = view?.pop.draftId();
    if (saved && draft) for (const f of pstate.filters) if (f.by === `dp:${model.id}`) f.by = draft;
    syncPeople(draft ?? undefined);
    refresh();
  }

  const blank = (): RiskModel => ({ id: "new_model", label: "New model", baseline: 0.1, odds_ratios: {}, universe: {}, description: "", source: "" });
  /** Opening another model replaces the editor's draft: ask first if it has unsaved changes. */
  const mayReplaceDraft = () => !editing || editing.editor.confirmDiscard();

  const handlers = {
    onChange: () => { sync3d(); refresh(); },
    onNewDatapoint: (preset: RiskModel | null) => {
      if (!mayReplaceDraft()) return;
      const m = preset ? { ...JSON.parse(JSON.stringify(preset)) } : blank();
      if (isSavedId(m.id)) m.id = `${m.id}_2`;
      startEditing(m, false);
    },
    onEditDatapoint: (id: string) => {
      const v = schema.variables.find((x) => x.id === id && x.kind === "datapoint");
      if (v?.model && mayReplaceDraft()) startEditing(v.model, true);
    },
    onDeleteDatapoint: async (id: string) => {
      const v = schema.variables.find((x) => x.id === id);
      if (!window.confirm(`Delete the health model "${v?.label ?? id}" for everyone using this map? It is removed from the shared model list (config/datapoints.yaml) and cannot be undone here.`)) return;
      try { await deleteDatapoint(id); } catch (e) { window.alert(`Could not delete: ${(e as Error).message}`); return; }
      schema = await getSchema();
      view?.pop.setSchema(schema);
      if (state.variable === id) Object.assign(state, { variable: "population", category: "total", measure: "estimate" });
      // Filters on the deleted model go; every other area filter stays.
      state.filters = pruneFilters(state.filters, schema);
      normalizeView(state, schema);
      remountControls();
      syncPeople();
      refresh();
    },
    onSearchPick: (hit: { lon: number; lat: number; level: string; area_id: string }) => {
      shell.closeSheet();
      map.flyTo({ center: [hit.lon, hit.lat], zoom: zoomForLevel(schema.levels, hit.level), speed: 1.6 });
      if (["county", "state"].includes(hit.level)) return;
      map.once("moveend", () => openDetail(hit.level, hit.area_id));
    },
    // Never export a level that is being replaced: the buttons are disabled while one loads.
    onExport: (format: "csv" | "geojson") => {
      if (loading || !current.level) return;
      window.location.href = exportUrl(current.level, format, state.filters, byCounty.has(current.level) ? shownCounties : undefined);
    },
  };
  const remountControls = () => { mountControls(controlsBody, schema, state, ui, handlers); mountPeople(); syncExport(); };
  remountControls();
  sync3d();
  /** The first people loaded: build the view and the simulation player. */
  function adopt(p: People) {
    view = new PeopleView(new Population(p, "main", schema), pstate);
    view.onChange = () => { fitOpenHousehold(); draw(); };
    mainPeople = p;
    syncPeople();
    getPeopleRuns().then((runs) => {
      if (runs.length < 2) return;
      player = new Player(document.getElementById("player")!, runs, p,
        (frame, run) => view!.setRun(frame, run.name),
        () => { pstate.anyZoom = false; if (mainPeople) view!.setRun(mainPeople, "main"); else draw(); },
        fetchRun);
      mountPeople();
    }).catch(() => { /* no saved runs: the player stays hidden */ });
  }

  // A city's whole run loads at once. A county is too big: only the tracts on screen (at
  // block zoom, or any zoom while the player is open) or a clicked area's tract are loaded.
  const fetchRun = (run: string) => getPeople(run, perArea ? tracts : undefined);
  let loadSeq = 0, pending = "";
  async function loadTracts(want: string[]) {
    if (!perArea || !want.length || (view && want.every((t) => tracts.includes(t)))) return;
    const next = want.slice(0, MAX_TRACTS);
    const key = [...next].sort().join();
    if (key === pending) return;                  // the same tracts are already on their way
    pending = key;
    const seq = ++loadSeq;
    const p = await getPeople("main", next).finally(() => { if (seq === loadSeq) pending = ""; });
    if (seq !== loadSeq) return;                  // a newer load started meanwhile
    tracts = next;
    if (!view) { adopt(p); return; }
    // Keep the open household (and picked person) across the reload, by run-wide person ID.
    const sel = view.selection, pop = view.pop;
    const keep = sel ? pop.person(sel.person ?? pop.members(sel.unit)[0]).id : null;
    mainPeople = p;
    if (player?.open) player.setPeople(p, fetchRun);
    else {
      player?.setPeople(p, fetchRun);
      view.setRun(p, "main");
    }
    if (keep !== null && !player?.open) {
      const k = (p.ids ?? []).indexOf(keep);
      if (k >= 0) { if (sel!.person !== null) view.pick(k); else view.open(view.pop.person(k).unit); }
    }
    mountPeople();
  }
  /** Tracts whose bounding box meets the screen (grown by `margin` screens on every side),
   * nearest the centre first. */
  async function tractsOnScreen(margin = 0): Promise<string[]> {
    const boxes = await tractBoxes!;
    const b = map.getBounds(), c = map.getCenter();
    const mx = (b.getEast() - b.getWest()) * margin, my = (b.getNorth() - b.getSouth()) * margin;
    const [W, S, E, N] = [b.getWest() - mx, b.getSouth() - my, b.getEast() + mx, b.getNorth() + my];
    const hits = [...boxes].filter(([, [w, s, e, n]]) => w <= E && e >= W && s <= N && n >= S);
    const dist = ([, [w, s, e, n]]: [string, number[]]) => ((w + e) / 2 - c.lng) ** 2 + ((s + n) / 2 - c.lat) ** 2;
    return hits.sort((x, y) => dist(x) - dist(y)).map(([id]) => id);
  }
  const tractBoxes = perArea ? getGeometry("tract").then(boundingBoxes) : null;
  if (perArea) {
    mountPeople();
    map.on("moveend", async () => {
      if (!pstate.show || (map.getZoom() < MIN_ZOOM && !pstate.anyZoom)) return;
      // Load only when a tract on screen is missing; then also fetch the tracts around the
      // screen and keep the loaded ones, so short pans find their people already there.
      const inView = await tractsOnScreen().catch(() => [] as string[]);
      if (!inView.length || (view && inView.every((t) => tracts.includes(t)))) return;
      const around = await tractsOnScreen(0.5).catch(() => [] as string[]);
      loadTracts([...new Set([...inView, ...around, ...tracts])]).catch(() => {});
    });
  } else {
    getPeople().then(adopt)
      .catch((e) => { peopleError = e.message; mountPeople(); });
  }

  let lastLevel = "";
  map.on("load", refresh);
  map.on("moveend", () => {
    if (countiesChanged()) refresh();             // the whole state's map moved onto another county's parcels
    else if (viewOutsideWindow()) draw();
  });
  map.on("zoomend", () => {
    const level = levelForZoom(schema.levels, map.getZoom()).id;
    if (level !== lastLevel) { lastLevel = level; refresh(); }
    else draw();
  });
}

start().catch((e) => {
  document.getElementById("status")!.textContent = `Could not load: ${e.message}. Is the API running (uv run synthpop serve)?`;
});
