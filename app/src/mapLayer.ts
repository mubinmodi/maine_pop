import { GeoJsonLayer } from "@deck.gl/layers";
import type { Confidence, LayerValues } from "./api";

type RGB = [number, number, number];
const hex = (h: string): RGB => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16)) as RGB;

// Five-class ramps, light → dark, each checked with the dataviz palette validator
// (monotone lightness, visible steps, light end ≥ 2:1 against the basemap).
export type Scheme = "green_blue" | "heat" | "vs_city" | "spectrum";
let AREA = "Portland";
/** Name the study area in the "vs …" scheme and legend (Portland, or a county). */
export function setAreaName(name: string) { AREA = name; SCHEMES.vs_city.label = `vs ${name}`; }

export const SCHEMES: Record<Scheme, { label: string; colors: RGB[]; continuous?: boolean }> = {
  // Analogous green → teal → blue → indigo: the default for magnitude.
  green_blue: { label: "Green–blue", colors: ["#7cc495", "#36a9a0", "#1d87b4", "#2c56a3", "#2a2672"].map(hex) },
  // Amber → red → plum, for "heat" style reading of concentrations.
  heat: { label: "Heat", colors: ["#f2a03d", "#e8692d", "#d13a30", "#a01f3d", "#561241"].map(hex) },
  // Diverging around the Portland-wide value: blue below, neutral grey about the same, red above.
  vs_city: { label: "vs Portland", colors: ["#1c5cab", "#6da7ec", "#dcdbd4", "#ee8a80", "#a8282b"].map(hex) },
  // Full blue → cyan → green → yellow → orange → red spectrum, shaded continuously.
  // Lightness peaks at yellow, so order is read from the legend, not from light/dark,
  // and green/red neighbours are hard to tell apart for red-green colour blindness.
  spectrum: {
    label: "Spectrum",
    colors: ["#2c7bb6", "#00a6ca", "#00ccbc", "#90eb9d", "#f9d057", "#f29e2e", "#d7191c"].map(hex),
    continuous: true,
  },
};

/** Position 0–1 of a value along the scale: piecewise-linear through the quantile
 * breaks, so colours spread evenly over areas instead of bunching under outliers. */
export function scalePosition(v: number, breaks: number[], max: number): number {
  const knots = [0, ...breaks, Math.max(max, breaks[breaks.length - 1] ?? 0)];
  if (v <= knots[0]) return 0;
  for (let i = 1; i < knots.length; i++) {
    if (v <= knots[i]) {
      const span = knots[i] - knots[i - 1] || 1;
      return (i - 1 + (v - knots[i - 1]) / span) / (knots.length - 1);
    }
  }
  return 1;
}

export function interpolate(stops: RGB[], t: number): RGB {
  const x = Math.min(Math.max(t, 0), 1) * (stops.length - 1);
  const i = Math.min(Math.floor(x), stops.length - 2);
  const f = x - i;
  return stops[i].map((c, k) => Math.round(c + (stops[i + 1][k] - c) * f)) as RGB;
}

const gradientCss = (stops: RGB[]) =>
  `linear-gradient(to right, ${stops.map((c, i) => `rgb(${c.join(",")}) ${(i / (stops.length - 1)) * 100}%`).join(", ")})`;
const NO_DATA: RGB = [235, 234, 228];
const FILTERED_OUT: RGB = [195, 194, 183];

export type ConfidenceMode = "show" | "flag" | "hide";

/** Breaks for the diverging scheme: symmetric around zero difference from the city. */
export function divergingBreaks(diffs: number[]): number[] {
  const abs = diffs.map(Math.abs).sort((a, b) => a - b);
  const t = abs.length ? abs[Math.floor(abs.length * 0.8)] || abs[abs.length - 1] || 0.01 : 0.01;
  return [-t, -t / 3, t / 3, t];
}

// Highest extrusion per level, in metres, so towers stay readable at each zoom.
const HEIGHT: Record<string, number> = { city: 1200, tract: 900, block_group: 700, block: 350, parcel: 120 };

export type RenderOptions = {
  extruded: boolean;
  confidence: ConfidenceMode;
  onClick: (id: string) => void;
  selected: string | null;
  scheme: Scheme;
  reference: number | null;      // Portland-wide value, for the vs_city scheme
  breaks: number[];              // class edges (differences from the reference for vs_city)
  fade?: boolean;                // people are shown: buildings turn to see-through glass (or flat and faint without 3D)
  window?: number[] | null;      // [west, south, east, north]: draw only features meeting it (big levels)
};

// Each feature's bounding box, computed once per geometry file.
const boxCache = new WeakMap<GeoJSON.FeatureCollection, Float64Array>();
export function featureBoxes(fc: GeoJSON.FeatureCollection): Float64Array {
  let b = boxCache.get(fc);
  if (b) return b;
  b = new Float64Array(fc.features.length * 4);
  fc.features.forEach((f, i) => {
    let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
    const walk = (c: unknown): void => {
      if (Array.isArray(c) && typeof c[0] === "number") {
        const x = c[0] as number, y = c[1] as number;
        if (x < w) w = x; if (x > e) e = x; if (y < s) s = y; if (y > n) n = y;
      } else if (Array.isArray(c)) for (const d of c) walk(d);
    };
    // A feature can have no geometry (a sliver lost to simplification): it never meets a window.
    walk((f.geometry as GeoJSON.Polygon | GeoJSON.MultiPolygon | null)?.coordinates ?? []);
    b!.set([w, s, e, n], i * 4);
  });
  boxCache.set(fc, b);
  return b;
}

export function classOf(v: number, breaks: number[]): number {
  let i = 0;
  while (i < breaks.length && v > breaks[i]) i++;
  return i;
}

// The features last handed to deck.gl, per geometry. deck.gl rebuilds every polygon when
// `data` is a new object, so while the window and the hidden areas stay the same the same
// object goes back, and a style change (colours, heights, selection) only updates attributes.
const lastVisible = new WeakMap<GeoJSON.FeatureCollection,
  { win: string; hide: LayerValues | null; data: GeoJSON.FeatureCollection }>();

/** The features to draw: those whose box meets `win` (all without one), minus low-confidence
 * areas of `hide` when low confidence is hidden. The same object while nothing changes. */
export function visibleFeatures(geometry: GeoJSON.FeatureCollection, win: number[] | null,
                                hide: LayerValues | null): GeoJSON.FeatureCollection {
  const key = win ? win.join() : "";
  const last = lastVisible.get(geometry);
  if (last && last.win === key && last.hide === hide) return last.data;
  const boxes = win ? featureBoxes(geometry) : null;
  const features = geometry.features.filter((f, i) => {
    if (boxes && win && (boxes[i * 4] > win[2] || boxes[i * 4 + 2] < win[0] || boxes[i * 4 + 1] > win[3] || boxes[i * 4 + 3] < win[1])) return false;
    if (!hide) return true;
    const v = hide.values[(f.properties as { id: string }).id];
    return !v || v[2] !== "low";
  });
  const data = { type: "FeatureCollection", features } as GeoJSON.FeatureCollection;
  lastVisible.set(geometry, { win: key, hide, data });
  return data;
}

export function renderLevel(
  level: string,
  geometry: GeoJSON.FeatureCollection,
  color: LayerValues,
  extrude: LayerValues | null,
  opts: RenderOptions,
): GeoJsonLayer {
  const vals = color.values;
  const data = visibleFeatures(geometry, opts.window ?? null, opts.confidence === "hide" ? color : null);
  const maxExtrude = extrude ? Math.max(extrude.max, 1e-9) : 1;

  return new GeoJsonLayer({
    id: `areas-${level}`,
    data,
    pickable: true,
    stroked: true,
    filled: true,
    extruded: opts.extruded && extrude !== null,
    opacity: opts.fade ? (opts.extruded && extrude !== null ? 0.4 : 0.35) : 1,
    // With people shown, buildings draw without writing depth, so the people columns
    // standing inside them (and behind them) stay visible through the walls.
    parameters: opts.fade ? { depthWriteEnabled: false } : {},
    wireframe: false,
    lineWidthUnits: "pixels",
    getLineWidth: (f: GeoJSON.Feature) => ((f.properties as { id: string }).id === opts.selected ? 3 : level === "parcel" ? 0.4 : 1),
    getLineColor: (f: GeoJSON.Feature) =>
      (f.properties as { id: string }).id === opts.selected ? [11, 11, 11, 255] : [255, 255, 255, 180],
    getFillColor: (f: GeoJSON.Feature) => {
      const v = vals[(f.properties as { id: string }).id];
      if (!v || v[0] <= 0) return [...NO_DATA, 140];
      if (!v[3]) return [...FILTERED_OUT, 90];
      const x = opts.scheme === "vs_city" && opts.reference !== null ? v[0] - opts.reference : v[0];
      const sch = SCHEMES[opts.scheme];
      const base = sch.continuous ? interpolate(sch.colors, scalePosition(x, opts.breaks, color.max))
        : sch.colors[classOf(x, opts.breaks)];
      const faded = opts.confidence === "flag" && (v[2] as Confidence) === "low";
      return [...base, faded ? 70 : 225];
    },
    getElevation: (f: GeoJSON.Feature) => {
      if (!extrude) return 0;
      const id = (f.properties as { id: string }).id;
      if (vals[id] && !vals[id][3]) return 0;     // areas outside the filters lie flat
      const v = extrude.values[id];
      return v ? (v[0] / maxExtrude) * HEIGHT[level] : 0;
    },
    material: { ambient: 0.6, diffuse: 0.5, shininess: 16 },
    onClick: (info) => {
      const id = (info.object as GeoJSON.Feature | undefined)?.properties?.id as string | undefined;
      if (id) opts.onClick(id);
    },
    updateTriggers: {
      getFillColor: [color, opts.confidence, opts.scheme, opts.reference],
      getElevation: [extrude, color],
      getLineWidth: [opts.selected],
      getLineColor: [opts.selected],
    },
    transitions: { getElevation: 400 },
  });
}

export const fmt = (v: number, measure: string) =>
  measure === "share" ? `${(v * 100).toFixed(v < 0.1 ? 1 : 0)}%` : v >= 100 ? Math.round(v).toLocaleString() : v.toFixed(1);

const pts = (v: number) => `${(Math.abs(v) * 100).toFixed(Math.abs(v) < 0.1 ? 1 : 0)} pts`;

const escHtml = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const swatch = (c: RGB) => `background:rgb(${c.join(",")})`;
let rangesOpen = false;
/** Tick labels placed at fractions 0–1 along the scale (the class edges or knots). */
const ticks = (labels: [number, string][], cls = "") => `<div class="ticks ${cls}">${labels.map(([at, t]) =>
  `<span class="${at <= 0 ? "t0" : at >= 1 ? "tn" : ""}" style="left:${(at * 100).toFixed(2)}%">${escHtml(t)}</span>`).join("")}</div>`;          // the legend's "All ranges" list stays open across redraws

/** The area legend: one compact block on the map. Discrete schemes show a row of swatches with
 * the real class breaks under their edges; the comparison scheme is centred on the reference;
 * the spectrum is a continuous gradient. "All ranges" lists every class as text. */
export function renderLegend(el: HTMLElement, title: string, color: LayerValues, mode: ConfidenceMode,
                             extrudeLabel: string | null, scheme: Scheme, breaks: number[], reference: number | null,
                             subtitle = "") {
  const colors = SCHEMES[scheme].colors;
  let scale: string, ranges: string[];
  if (SCHEMES[scheme].continuous) {
    // Tick labels sit at the quantile knots the colours are stretched over.
    const knots = [0, ...breaks, color.max];
    scale = `<div class="scale gradient" style="background:${gradientCss(colors)}"></div>
      ${ticks(knots.map((k, i) => [i / (knots.length - 1), fmt(k, color.measure)]))}`;
    ranges = knots.slice(1).map((k, i) => `${fmt(knots[i], color.measure)} – ${fmt(k, color.measure)}`);
  } else if (scheme === "vs_city" && reference !== null) {
    const [a, b] = [breaks[0], breaks[1]];
    scale = `<div class="scale swatches-row">${colors.map((c) => `<i style="${swatch(c)}"></i>`).join("")}</div>
      ${ticks([[0.2, `−${pts(a)}`], [0.4, `−${pts(b)}`], [0.6, `+${pts(b)}`], [0.8, `+${pts(a)}`]])}
      <div class="ref-line"><span>← below</span><b>${escHtml(AREA)}: ${fmt(reference, "share")}</b><span>above →</span></div>`;
    ranges = [`${pts(a)} or more below ${AREA}`, `${pts(b)}–${pts(a)} below`, `within ${pts(b)} of ${AREA} (${fmt(reference, "share")})`,
              `${pts(b)}–${pts(a)} above`, `${pts(a)} or more above ${AREA}`];
  } else {
    const n = Math.min(colors.length, breaks.length + 1);
    const edges = [0, ...breaks.slice(0, n - 1), color.max];
    scale = `<div class="scale swatches-row">${colors.slice(0, n).map((c) => `<i style="${swatch(c)}"></i>`).join("")}</div>
      ${ticks(edges.map((k, i) => [i / n, fmt(k, color.measure)]))}`;
    ranges = colors.slice(0, n).map((_, i) => i === 0 ? `up to ${fmt(edges[1], color.measure)}` : `${fmt(edges[i], color.measure)} – ${fmt(edges[i + 1], color.measure)}`);
  }
  const rangeColors = SCHEMES[scheme].continuous ? ranges.map((_, i) => interpolate(colors, (i + 0.5) / ranges.length)) : colors;
  const keys = [
    `<li><i style="${swatch(NO_DATA)}"></i>None or no data</li>`,
    color.filtered_count !== null ? `<li><i style="background:rgba(${FILTERED_OUT.join(",")},.5)"></i>Doesn't match filters</li>` : "",
    mode === "flag" ? `<li><i class="faded"></i>Low confidence (faded)</li>` : mode === "hide" ? `<li><i class="hidden-key"></i>Low confidence hidden</li>` : "",
    extrudeLabel ? `<li class="height-key"><svg width="14" height="12" aria-hidden="true"><rect x="1" y="5" width="4" height="7"/><rect x="8" y="1" width="4" height="11"/></svg>Height: ${escHtml(extrudeLabel)}</li>` : "",
  ].join("");
  el.innerHTML = `
    <div class="legend-title">${escHtml(title)}</div>
    ${subtitle ? `<div class="legend-sub">${escHtml(subtitle)}</div>` : ""}
    ${scale}
    <ul class="keys">${keys}</ul>
    <details class="legend-ranges" ${rangesOpen ? "open" : ""}><summary>All ranges</summary>
      <ul class="ramp">${ranges.map((r, i) => `<li><i style="${swatch(rangeColors[i] ?? colors[colors.length - 1])}"></i>${escHtml(r)}</li>`).join("")}</ul>
    </details>`;
  el.querySelector("details")!.addEventListener("toggle", (e) => { rangesOpen = (e.target as HTMLDetailsElement).open; });
}
