// Thin client for the FastAPI routes. Every shape mirrors synthpop/atlas.py.

export type Category = { id: string; label: string };
export type Variable = {
  id: string; label: string; kind: "total" | "seed" | "derived" | "attached" | "datapoint";
  unit: "person" | "household"; universe: string | null; available: boolean; categories: Category[];
  model?: RiskModel;
};
// A data point: a risk model applied to every synthetic person (synthpop/datapoints.py).
export type RiskModel = {
  id: string; label: string; baseline: number;
  odds_ratios: Record<string, Record<string, number>>;
  universe: Record<string, string[]>;
  description: string; source: string;
  // "places:DIABETES": each tract's total matches CDC PLACES; `offsets` are the server's
  // per-tract log-odds shifts that do that, so the people layer agrees with the area figures.
  calibrate?: string; offsets?: Record<string, number>; offsets_error?: string;
};
export type Factor = { id: string; label: string; categories: Category[] };
// by_county: on the whole state's map, this level loads only the counties on screen (blocks, parcels).
export type Level = { id: string; label: string; min_zoom: number; max_zoom: number; by_county?: boolean };
export type Schema = {
  levels: Level[]; compare_with: Record<string, string[]>; variables: Variable[];
  datapoints: { available: boolean; factors: Factor[]; presets: RiskModel[] };
  confidence: Record<string, string>; disclosure: string;
  // The study area: a city (Portland) or a county; its own level is the top map level.
  area?: { level: string; name: string; short_name: string; bbox?: [number, number, number, number] };
};
/** The study area, with Portland city as the default for older servers. */
export const areaOf = (s: Schema) => s.area ?? { level: "city", name: "Portland city", short_name: "Portland" };
export type Confidence = "high" | "medium" | "low";
export type Filter = { variable: string; category: string; op: ">" | ">=" | "<" | "<="; value: number; measure: "share" | "estimate" };
export type LayerValues = {
  level: string; variable: string; category: string; measure: string;
  values: Record<string, [number, number, Confidence, boolean]>;
  breaks: number[]; max: number; filtered_count: number | null;
};
export type Stat = { estimate: number; se: number; share: number; share_se: number; confidence: Confidence };
export type Values = Record<string, Record<string, Stat>>;
export type Detail = {
  area: { level: string; area_id: string; name: string; lon: number; lat: number; attrs: Record<string, unknown>; [k: string]: unknown };
  values: Values; published: Values; disclosure: string;
  comparisons: { level: string; area_id: string; name: string; source: "synthetic" | "published"; values: Values }[];
  datapoints?: { id: string; label: string }[];
};
export type Breakdown = Record<string, { category: string; cases: number; rate: number; universe: number }[]>;
export type Preview = LayerValues & { city: Stat; breakdown: Breakdown; model: RiskModel };
export type SearchHit = { label: string; level: string; area_id: string; lon: number; lat: number; kind: string };

// On a server holding every study area (`synthpop serve --all`), each area's routes sit under
// /a/<area>, and the map's address names the area: /map/?area=york. A one-area server has no prefix.
const AREA_ID = typeof location === "undefined" ? null : new URLSearchParams(location.search).get("area");
/** The study area in the map's address, if any. */
export const areaId = () => AREA_ID;
const base = AREA_ID ? `/a/${encodeURIComponent(AREA_ID)}` : "";

export type AreaInfo = { id: string; name: string; short_name: string; level: string; bbox?: [number, number, number, number] };
/** The study areas on this server, the default first; null on a one-area server. */
export async function getAreas(): Promise<AreaInfo[] | null> {
  const r = await fetch("/api/areas");
  if (r.status === 404) return null;
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json() as Promise<AreaInfo[]>;
}

async function json<T>(url: string): Promise<T> {
  const r = await fetch(url);
  if (!r.ok) throw new Error(`${r.status} ${await r.text()}`);
  return r.json() as Promise<T>;
}

const qs = (p: Record<string, string | undefined>) =>
  new URLSearchParams(Object.entries(p).filter(([, v]) => v !== undefined) as [string, string][]).toString();

export const getSchema = () => json<Schema>(`${base}/api/schema`);

// Layer values by URL, most recently used last. Colour and height often ask for the same
// values, and a style change (palette, 3D, selection) asks again for values it already has:
// both get the one request. Saving or deleting a data point changes values, so it clears this.
const LAYER_CACHE_SIZE = 24;
const layerCache = new Map<string, Promise<LayerValues>>();
export const clearLayerCache = () => layerCache.clear();

/** One level's values. On the whole state's map, `counties` asks for only those counties'
 * areas (blocks, parcels), coloured on the state's scale. */
export const getLayer = (level: string, variable: string, category: string, measure: string, filters: Filter[], counties?: string[]) => {
  const url = `${base}/api/layer?${qs({ level, variable, category, measure, filters: filters.length ? JSON.stringify(filters) : undefined,
                                        counties: counties?.join(",") })}`;
  let hit = layerCache.get(url);
  if (hit) layerCache.delete(url);                   // re-inserted below as the most recent
  else {
    hit = json<LayerValues>(url);
    hit.catch(() => { if (layerCache.get(url) === hit) layerCache.delete(url); });   // a failure is retried next time
  }
  layerCache.set(url, hit);
  while (layerCache.size > LAYER_CACHE_SIZE) layerCache.delete(layerCache.keys().next().value!);
  return hit;
};

export const getDetail = (level: string, id: string) =>
  json<Detail>(`${base}/api/areas/${level}/${encodeURIComponent(id)}`);

export const search = (q: string) => json<SearchHit[]>(`${base}/api/search?${qs({ q })}`);

export const exportUrl = (level: string, format: "csv" | "geojson", filters: Filter[], counties?: string[]) =>
  `${base}/api/export?${qs({ level, format, filters: filters.length ? JSON.stringify(filters) : undefined, counties: counties?.join(",") })}`;

async function send<T>(method: "POST" | "DELETE", url: string, body?: unknown): Promise<T> {
  const r = await fetch(url, {
    method, headers: body ? { "Content-Type": "application/json" } : undefined, body: body ? JSON.stringify(body) : undefined,
  });
  if (!r.ok) {
    const text = await r.text();
    let msg = text;
    try { msg = JSON.parse(text).detail ?? text; } catch { /* plain text */ }
    throw new Error(msg);
  }
  return r.json() as Promise<T>;
}

export const previewDatapoint = (model: RiskModel, level: string, measure: string, filters: Filter[]) =>
  send<Preview>("POST", `${base}/api/datapoints/preview`, { model, level, measure, filters });
export const previewDetail = (level: string, area_id: string, model: RiskModel | null) =>
  send<Detail>("POST", `${base}/api/datapoints/detail`, { level, area_id, model });
export const saveDatapoint = (model: RiskModel) =>
  send<RiskModel>("POST", `${base}/api/datapoints`, model).finally(clearLayerCache);
export const deleteDatapoint = (id: string) =>
  send<{ deleted: string }>("DELETE", `${base}/api/datapoints/${encodeURIComponent(id)}`).finally(clearLayerCache);

// The main run's synthetic persons, columnar: codes index each variable's schema categories (-1 blank).
export type People = {
  // Present when only some tracts were loaded: each person's position in the whole run (their ID).
  ids?: number[];
  count: number; lon: number[]; lat: number[]; age: number[]; poverty_ratio: number[]; u: number[]; household: number[]; family: number[];
  parcel: number[]; parcels: string[]; block: number[]; blocks: string[]; fallback: number[];
  attributes: string[]; codes: Record<string, number[]>;
  // head: 1 for the householder. unit: each person's household circle (a household, or one
  // parcel's group-quarters residents), an index into units (centre and radius in metres).
  head: number[]; unit: number[]; units: { lon: number[]; lat: number[]; r: number[] };
};
export const getPeople = (run?: string, tracts?: string[]) => {
  const q = new URLSearchParams();
  if (run && run !== "main") q.set("run", run);
  if (tracts) q.set("tracts", tracts.join(","));
  return json<People>(`${base}/api/people${q.size ? `?${q}` : ""}`);
};
// The saved runs, in playback order: main, placement draws, replicates, validation.
export type PeopleRun = { name: string; kind: "main" | "draw" | "replicate" | "validation"; people: number; households: number };
export const getPeopleRuns = () => json<PeopleRun[]>(`${base}/api/people/runs`);

const geoCache = new Map<string, Promise<GeoJSON.FeatureCollection>>();
export const getGeometry = (level: string) => {
  if (!geoCache.has(level)) geoCache.set(level, json<GeoJSON.FeatureCollection>(`${base}/geo/${level}.geojson`));
  return geoCache.get(level)!;
};

// The whole state's big levels, a county at a time from each county's own route. A county's
// parcels run to 50 MB of GeoJSON, so only the last few counties' shapes are kept.
const COUNTY_GEO_KEPT = 4;
const countyGeo = new Map<string, Promise<GeoJSON.FeatureCollection>>();
const mergedGeo = new Map<string, Promise<GeoJSON.FeatureCollection>>();
const keep = <T>(cache: Map<string, T>, key: string, make: () => T): T => {
  let v = cache.get(key);
  if (v === undefined) v = make();
  else cache.delete(key);
  cache.set(key, v);                                   // most recent last
  while (cache.size > COUNTY_GEO_KEPT) cache.delete(cache.keys().next().value!);
  return v;
};

/** Some counties' shapes at one level, as one collection: the same object for the same
 * counties, so the map redraws no polygons while they stay on screen. */
export const getCountiesGeometry = (level: string, counties: string[]) => {
  const ids = [...new Set(counties)].sort();
  return keep(mergedGeo, `${level}|${ids.join()}`, () => Promise.all(ids.map((c) => keep(countyGeo, `${level}|${c}`, () => {
    const p = json<GeoJSON.FeatureCollection>(`/a/${encodeURIComponent(c)}/geo/${level}.geojson`);
    p.catch(() => countyGeo.delete(`${level}|${c}`));
    return p;
  }))).then((parts) => ({ type: "FeatureCollection", features: parts.flatMap((fc) => fc.features) }) as GeoJSON.FeatureCollection));
};
