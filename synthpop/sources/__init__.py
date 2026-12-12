"""Fetch, clip and cache every public input the build needs.

    sources = Sources(study_area, catalog, data_dir, HttpFetcher())
    parcels = sources.load("parcels")

Every load is clipped to the study area, in EPSG:4326, and cached under
`data_dir/interim/` so a second call reads the cache. Delete the cache file
to refetch.
"""

from __future__ import annotations

import io
import json
import zipfile
from pathlib import Path
from urllib.parse import urlencode

import geopandas as gpd
import numpy as np
import pandas as pd

from ..catalog import Catalog
from ..config import StudyArea
from .fetchers import FixtureFetcher, HttpFetcher

__all__ = ["Sources", "HttpFetcher", "FixtureFetcher", "NAMES"]

NAMES = ("place", "tracts", "block_groups", "blocks", "parcels", "e911",
         "pums_households", "pums_persons", "acs", "places")

CENSUS = "https://www2.census.gov"
GEOLIB = "https://services1.arcgis.com/RbMX0mRVOFNTdLzd/ArcGIS/rest/services"
PARCELS_URL = f"{GEOLIB}/Parcels/FeatureServer/38/query"
E911_URL = f"{GEOLIB}/Maine_E911_Addresses_Feature/FeatureServer/0/query"
E911_FIELDS = ["SITE_UID", "ADDRESS", "UNIT", "PLACE_TYPE", "MAP_BK_LOT", "ZIPCODE", "TOWN"]

HOUSING_COLS = ["SERIALNO", "PUMA", "WGTP", "NP", "TYPEHUGQ", "BLD", "TEN", "YRBLT", "BDSP", "VALP", "HINCP"]
PERSON_COLS = ["SERIALNO", "SPORDER", "PUMA", "PWGTP", "AGEP", "SEX", "RAC1P", "HISP", "SCHL", "RELSHIPP",
               "POVPIP", "ESR", "DIS", "HICOV", "MIL"]

# CDC PLACES: model-based estimates of adult health measures from BRFSS, by release.
# The tract release is 2020 tracts, the same as TIGER 2024.
CDC = "https://data.cdc.gov/resource"
PLACES_DATASETS = {2025: {"tract": "cwsq-ngmh", "city": "eav7-hnsx", "county": "swc5-untb"}}
PLACES_MEASURES = ("DIABETES",)          # PLACES measureid values to keep

# ACS jam values: -555555555 means "controlled, no sampling error"; other negatives are missing.
_CONTROLLED = -555555555


class Sources:
    def __init__(self, area: StudyArea, catalog: Catalog, data_dir: str | Path, fetcher=None):
        self.area = area
        self.catalog = catalog
        self.raw = Path(data_dir) / "raw"
        self.interim = Path(data_dir) / "interim"
        self.fetcher = fetcher or HttpFetcher()

    # ------------------------------------------------------------------ public

    def load(self, name: str):
        if name not in NAMES:
            raise KeyError(f"unknown source {name!r}; expected one of {NAMES}")
        cache = self.interim / f"{name}.parquet"
        is_geo = name not in ("pums_households", "pums_persons", "acs", "places")
        if cache.exists():
            return gpd.read_parquet(cache) if is_geo else pd.read_parquet(cache)
        df = getattr(self, f"_load_{name}")()
        cache.parent.mkdir(parents=True, exist_ok=True)
        df.to_parquet(cache, index=False)
        return df

    def load_all(self) -> dict:
        return {name: self.load(name) for name in NAMES}

    # ------------------------------------------------------------------ geography

    def _tiger(self, key: str, url: str) -> gpd.GeoDataFrame:
        path = self.fetcher.download(key, url, self.raw / Path(url).name)
        return gpd.read_file(f"zip://{path}").to_crs(4326)

    def _load_place(self) -> gpd.GeoDataFrame:
        """The study area's boundary: the place, or for a county study area the union of
        the county's tracts. One row: area_id, name, geometry."""
        a = self.area
        if a.kind == "county":
            url = f"{CENSUS}/geo/tiger/TIGER{a.tiger_year}/TRACT/tl_{a.tiger_year}_{a.state_fips}_tract.zip"
            t = self._tiger("tiger_tract", url)
            t = t[t["COUNTYFP"] == a.county_fips]
            if t.empty:
                raise ValueError(f"no tracts for county {a.county_geoid}")
            return gpd.GeoDataFrame({"area_id": [a.county_geoid], "name": [a.top_name]},
                                    geometry=[t.geometry.union_all()], crs=t.crs)
        url = f"{CENSUS}/geo/tiger/TIGER{a.tiger_year}/PLACE/tl_{a.tiger_year}_{a.state_fips}_place.zip"
        gdf = self._tiger("tiger_place", url)
        gdf = gdf[gdf["PLACEFP"] == a.place_fips]
        if len(gdf) != 1 or gdf.iloc[0]["NAME"] != a.place_name:
            raise ValueError(f"place {a.place_fips} is not {a.place_name}: {gdf['NAME'].tolist()}")
        return gdf[["GEOID", "NAME", "geometry"]].rename(columns={"GEOID": "area_id", "NAME": "name"})

    def _within_place(self, gdf: gpd.GeoDataFrame, min_share: float = 0.5) -> gpd.GeoDataFrame:
        """Keep areas with at least `min_share` of their area inside the study area."""
        place = self.load("place").to_crs(26919).geometry.union_all()
        proj = gdf.to_crs(26919)
        share = proj.geometry.intersection(place).area / proj.geometry.area
        return gdf[share >= min_share]

    def _tract_pumas(self) -> pd.Series:
        """The 2020 PUMA of every tract in the state (tract GEOID -> PUMA code)."""
        url = f"{CENSUS}/geo/docs/maps-data/data/rel2020/2020_Census_Tract_to_2020_PUMA.txt"
        path = self.fetcher.download("tract_puma", url, self.raw / Path(url).name)
        rel = pd.read_csv(path, dtype=str, encoding="utf-8-sig")
        rel = rel[rel["STATEFP"] == self.area.state_fips]
        return pd.Series(rel["PUMA5CE"].to_numpy(), index=rel["STATEFP"] + rel["COUNTYFP"] + rel["TRACTCE"])

    def _load_tracts(self) -> gpd.GeoDataFrame:
        a = self.area
        url = f"{CENSUS}/geo/tiger/TIGER{a.tiger_year}/TRACT/tl_{a.tiger_year}_{a.state_fips}_tract.zip"
        gdf = self._tiger("tiger_tract", url)
        gdf = gdf[gdf["COUNTYFP"] == a.county_fips]
        if a.kind == "place":
            gdf = self._within_place(gdf)
        out = gdf[["GEOID", "NAMELSAD", "geometry"]].rename(columns={"GEOID": "area_id", "NAMELSAD": "name"})
        out["puma"] = out["area_id"].map(self._tract_pumas())
        if out["puma"].isna().any():
            raise ValueError(f"tracts without a PUMA: {out.loc[out['puma'].isna(), 'area_id'].tolist()[:5]}")
        return out

    def _load_block_groups(self) -> gpd.GeoDataFrame:
        a = self.area
        url = f"{CENSUS}/geo/tiger/TIGER{a.tiger_year}/BG/tl_{a.tiger_year}_{a.state_fips}_bg.zip"
        gdf = self._tiger("tiger_bg", url)
        gdf = gdf[gdf["COUNTYFP"] == a.county_fips]
        if a.kind == "place":
            gdf = self._within_place(gdf)
        out = gdf[["GEOID", "NAMELSAD", "geometry"]].rename(columns={"GEOID": "area_id", "NAMELSAD": "name"})
        out["tract"] = out["area_id"].str[:11]
        out["puma"] = out["tract"].map(self._tract_pumas())
        return out

    def _load_blocks(self) -> gpd.GeoDataFrame:
        a = self.area
        y = a.blocks_year
        url = f"{CENSUS}/geo/tiger/TIGER{y}/TABBLOCK20/tl_{y}_{a.state_fips}_tabblock20.zip"
        gdf = self._tiger("tiger_blocks", url)
        gdf = gdf[gdf["COUNTYFP20"] == a.county_fips]
        bgs = set(self.load("block_groups")["area_id"])
        gdf = gdf[gdf["GEOID20"].str[:12].isin(bgs)]
        out = gdf[["GEOID20", "POP20", "HOUSING20", "ALAND20", "geometry"]].rename(columns={
            "GEOID20": "area_id", "POP20": "pop2020", "HOUSING20": "housing2020", "ALAND20": "aland"})
        out["block_group"] = out["area_id"].str[:12]
        out["pop2020"] = out["pop2020"].astype(int)
        out["housing2020"] = out["housing2020"].astype(int)
        return out

    # ------------------------------------------------------------------ ArcGIS

    def _arcgis(self, key: str, url: str, base: dict) -> gpd.GeoDataFrame:
        features, offset, page = [], 0, 2000
        while True:
            params = {**base, "f": "geojson", "outSR": "4326", "returnGeometry": "true",
                      "resultOffset": str(offset), "resultRecordCount": str(page)}
            body = self.fetcher.json(key, url, params)
            batch = body.get("features", [])
            features += batch
            more = body.get("exceededTransferLimit") or body.get("properties", {}).get("exceededTransferLimit")
            if not batch or not more:
                break
            offset += len(batch)
        if not features:
            raise ValueError(f"{key}: query returned no features")
        return gpd.GeoDataFrame.from_features(features, crs=4326)

    def _place_query_geometry(self) -> str:
        geom = self.load("place").geometry.iloc[0].simplify(0.0005).buffer(0.0005)
        rings = []
        for poly in getattr(geom, "geoms", [geom]):
            rings += [list(poly.exterior.coords)] + [list(r.coords) for r in poly.interiors]
        return json.dumps({"rings": rings, "spatialReference": {"wkid": 4326}})

    def _load_parcels(self) -> gpd.GeoDataFrame:
        gdf = self._arcgis("parcels", PARCELS_URL, {
            "where": "1=1", "outFields": "Parcel_ID,OBJECTID", "geometry": self._place_query_geometry(),
            "geometryType": "esriGeometryPolygon", "inSR": "4326", "spatialRel": "esriSpatialRelIntersects",
        })
        place = self.load("place").geometry.iloc[0]
        gdf = gdf[gdf.geometry.notna() & ~gdf.geometry.is_empty]
        gdf = gdf[gdf.geometry.representative_point().within(place)].reset_index(drop=True)
        gdf = gdf[~non_lots(gdf)].reset_index(drop=True)
        ids = gdf["Parcel_ID"].fillna("").astype(str).str.strip()
        if self.area.kind == "county":
            # Parcel IDs are town map/lot codes, so they repeat across a county's towns: key
            # them by the town they lie in, and give an ID that names no lot ("", "000-000",
            # "unknown", "05-UNK") its own key per polygon instead of merging every such
            # polygon in the town (one town lists all its lots as "unknown").
            oid = gdf["OBJECTID"].astype("Int64").astype(str) if "OBJECTID" in gdf else pd.Series(gdf.index.astype(str))
            ids = ids.where(~unkeyed(ids), "#" + oid)
            ids = self._town_of(gdf.geometry.representative_point()) + ":" + ids
        gdf = gpd.GeoDataFrame({"parcel_id": ids.to_numpy()}, geometry=gdf.geometry.to_numpy(), crs=gdf.crs)
        # The same ID can appear as several polygons (split lots): merge them.
        gdf = gdf.dissolve(by="parcel_id", as_index=False)
        return fill_parcel_gaps(gdf, self.load("blocks"))

    def _towns(self) -> gpd.GeoDataFrame:
        """The county's towns (TIGER county subdivisions): NAME and geometry."""
        a = self.area
        url = f"{CENSUS}/geo/tiger/TIGER{a.tiger_year}/COUSUB/tl_{a.tiger_year}_{a.state_fips}_cousub.zip"
        t = self._tiger("tiger_cousub", url)
        return t[t["COUNTYFP"] == a.county_fips][["NAME", "geometry"]]

    def _town_of(self, points: gpd.GeoSeries) -> pd.Series:
        """The town each point lies in (the nearest town for points just offshore)."""
        towns = self._towns().to_crs(26919)
        pts = gpd.GeoDataFrame(geometry=points.to_crs(26919).to_numpy(), crs=26919)
        hit = gpd.sjoin_nearest(pts, towns, how="left")
        return hit[~hit.index.duplicated()]["NAME"].reindex(pts.index).fillna("").reset_index(drop=True)

    def _load_e911(self) -> gpd.GeoDataFrame:
        a = self.area
        where = f"COUNTY='{a.e911_county}'" if a.kind == "county" else f"TOWN='{a.e911_town}'"
        gdf = self._arcgis("e911", E911_URL, {"where": where, "outFields": ",".join(E911_FIELDS)})
        gdf = gdf[[c for c in E911_FIELDS if c in gdf.columns] + ["geometry"]]
        gdf.columns = [c.lower() for c in gdf.columns[:-1]] + ["geometry"]
        if a.kind == "county" and "map_bk_lot" in gdf:
            # Parcels are keyed "Town:ID" in a county (see _load_parcels), so the key here is too.
            lot = gdf["map_bk_lot"].fillna("").astype(str).str.strip()
            gdf["map_bk_lot"] = (gdf["town"].fillna("") + ":" + lot).where(lot != "", None)
        return gdf.set_geometry("geometry")

    # ------------------------------------------------------------------ PUMS

    def _pums(self, kind: str) -> pd.DataFrame:
        a = self.area
        letter = "h" if kind == "households" else "p"
        url = f"{CENSUS}/programs-surveys/acs/data/pums/{a.pums_year}/5-Year/csv_{letter}{_state_abbr(a.state_fips)}.zip"
        path = self.fetcher.download(f"pums_{kind}", url, self.raw / Path(url).name)
        with zipfile.ZipFile(path) as z:
            member = next(n for n in z.namelist() if n.endswith(".csv"))
            header = pd.read_csv(z.open(member), nrows=0).columns
            base = HOUSING_COLS if kind == "households" else PERSON_COLS
            prefix = "WGTP" if kind == "households" else "PWGTP"
            reps = [c for c in header if c.startswith(prefix) and c[len(prefix):].isdigit()]
            cols = [c for c in base if c in header] + reps
            df = pd.read_csv(z.open(member), usecols=cols, dtype={"SERIALNO": str, "PUMA": str})
        pumas = self.pumas()
        df = df[df["PUMA"].isin(pumas)].reset_index(drop=True)
        missing = set(pumas) - set(df["PUMA"])
        if missing:
            raise ValueError(f"no PUMS {kind} records for PUMA {sorted(missing)}")
        return df

    def pumas(self) -> list[str]:
        """The PUMAs of the study area's tracts: every seed the fit needs."""
        return sorted(set(self.load("tracts")["puma"]))

    def _load_pums_households(self) -> pd.DataFrame:
        return self._pums("households")

    def _load_pums_persons(self) -> pd.DataFrame:
        return self._pums("persons")

    # ------------------------------------------------------------------ ACS

    def _load_acs(self) -> pd.DataFrame:
        """Long table: level, area_id, cell, estimate, moe for every catalog table,
        at block group and tract (study area), city, county and state."""
        a = self.area
        prefixes = {
            f"1500000US{a.county_geoid}": "block_group",
            f"1400000US{a.county_geoid}": "tract",
            **({f"1600000US{a.place_geoid}": "city"} if a.kind == "place" else {}),
            f"0500000US{a.county_geoid}": "county",
            f"0400000US{a.state_fips}": "state",
        }
        keep = {"block_group": set(self.load("block_groups")["area_id"]),
                "tract": set(self.load("tracts")["area_id"])}
        base = f"{CENSUS}/programs-surveys/acs/summary_file/{a.acs_year}/table-based-SF/data/5YRData"
        frames = []
        for table in self.catalog.acs_tables:
            url = f"{base}/acsdt5y{a.acs_year}-{table.lower()}.dat"
            lines = self.fetcher.lines(f"acs_{table.lower()}", url)
            header = next(lines).split("|")
            rows = []
            for line in lines:
                geo = line.split("|", 1)[0]
                for prefix, level in prefixes.items():
                    if geo.startswith(prefix) and (level not in ("state", "county", "city") or geo == prefix):
                        area_id = geo.split("US", 1)[1]
                        if level in keep and area_id not in keep[level]:
                            break
                        rows.append([level, area_id] + line.split("|")[1:])
                        break
            wide = pd.DataFrame(rows, columns=["level", "area_id"] + header[1:])
            frames.append(_acs_long(wide, table))
        out = pd.concat(frames, ignore_index=True)
        missing = keep["block_group"] - set(out.loc[out.level == "block_group", "area_id"])
        if missing:
            raise ValueError(f"ACS is missing {len(missing)} study-area block groups")
        return out

    # ------------------------------------------------------------------ CDC PLACES

    def _load_places(self) -> pd.DataFrame:
        """Long table: level, area_id, measure, label, value_type, estimate, low, high (percent
        of adults), adults, year, for every measure in PLACES_MEASURES, by study-area tract,
        city and county. `year` is the BRFSS survey year behind the estimate; value_type is
        CrdPrv (crude) or AgeAdjPrv (age-adjusted, city and county only)."""
        a = self.area
        datasets = PLACES_DATASETS.get(a.places_year) or _raise(f"add the PLACES {a.places_year} dataset ids")
        if a.kind == "county":
            datasets = {k: v for k, v in datasets.items() if k != "city"}
        where = {"tract": f"countyfips='{a.county_geoid}'", "city": f"locationid='{a.place_geoid}'",
                 "county": f"locationid='{a.county_geoid}'"}
        measures = ",".join(f"'{m}'" for m in PLACES_MEASURES)
        frames = []
        for level, dataset in datasets.items():
            query = {"$select": "year,locationid,measureid,measure,datavaluetypeid,data_value,"
                                "low_confidence_limit,high_confidence_limit,totalpop18plus",
                     "$where": f"{where[level]} AND measureid in({measures})", "$limit": "50000"}
            lines = self.fetcher.lines(f"places_{level}", f"{CDC}/{dataset}.csv?{urlencode(query)}")
            df = pd.read_csv(io.StringIO("\n".join(lines)), dtype={"locationid": str})
            df.insert(0, "level", level)
            frames.append(df)
        out = pd.concat(frames, ignore_index=True).rename(columns={
            "locationid": "area_id", "measureid": "measure", "measure": "label", "datavaluetypeid": "value_type",
            "data_value": "estimate", "low_confidence_limit": "low", "high_confidence_limit": "high",
            "totalpop18plus": "adults"})
        tracts = set(self.load("tracts")["area_id"])
        out = out[(out["level"] != "tract") | out["area_id"].isin(tracts)].reset_index(drop=True)
        # Water-only tracts (tract codes 99xxxx) have no residents, so PLACES has no rate for them.
        missing = {t for t in tracts - set(out.loc[out["level"] == "tract", "area_id"]) if not t[5:].startswith("99")}
        if missing:
            raise ValueError(f"PLACES is missing {len(missing)} study-area tracts: {sorted(missing)[:5]}")
        for c in ("estimate", "low", "high", "adults"):
            out[c] = pd.to_numeric(out[c], errors="coerce")
        out["adults"] = out["adults"].astype("Int64")
        return out[["level", "area_id", "measure", "label", "value_type", "estimate", "low", "high", "adults", "year"]]


# Parcel IDs that name land that is not a lot (rights-of-way, roads, open space, water).
NON_LOT_IDS = r"(?i)(ROW|R/W|R\.O\.W\.?|RIGHT OF WAY|ROADS?|ROADWAY|STREETS?|ST|RR|RAILROAD|OPEN|WATER|LEDGES?|ISLANDS?)"
PLACEHOLDER_IDS = r"[0\s-]*"


UNKEYED_IDS = r"(?i)[0\s-]*|(.*[-\s])?(unk|unknown)([-\s].*)?"


def unkeyed(ids: pd.Series) -> pd.Series:
    """Parcel IDs that name no particular lot: blank, all zeros, or an "unknown" lot
    ("unknown", "05-UNK", "R11-UNKNOWN", "03-UNK-0")."""
    return ids.fillna("").astype(str).str.strip().str.fullmatch(UNKEYED_IDS)


def non_lots(parcels: gpd.GeoDataFrame, thinness: float = 0.05, min_ha: float = 0.5) -> pd.Series:
    """Polygons in the state parcel layer that are not lots: IDs naming a right-of-way, road,
    open space or water, and road networks, which have no lot ID and are long and thin
    (Polsby-Popper 4πA/P² below `thinness`) over more than `min_ha` hectares. Address points
    on them go to the nearest lot instead (model.place.assign_points)."""
    ids = parcels["Parcel_ID"].fillna("").astype(str).str.strip()
    proj = parcels.geometry.to_crs(26919)
    thin = (4 * np.pi * proj.area / proj.length.replace(0, np.nan) ** 2 < thinness) & (proj.area > min_ha * 1e4)
    return ids.str.fullmatch(NON_LOT_IDS) | (ids.str.fullmatch(PLACEHOLDER_IDS) & thin.fillna(False))


STANDIN_PREFIX = "block:"


def fill_parcel_gaps(parcels: gpd.GeoDataFrame, blocks: gpd.GeoDataFrame, min_cover: float = 0.1) -> gpd.GeoDataFrame:
    """Add a stand-in parcel for each block with 2020 people or housing that parcels cover
    less than `min_cover` of. The state parcel layer leaves out whole towns and most
    unorganized territory, so without these their households would have nowhere to go.
    A stand-in is the block minus any parcels in it, keyed "block:<block GEOID>"; its
    address points join it by location like any parcel's."""
    b = blocks[(blocks["pop2020"] > 0) | (blocks["housing2020"] > 0)][["area_id", "geometry"]].to_crs(26919)
    b = b.reset_index(drop=True)
    p = parcels[["geometry"]].to_crs(26919).reset_index(drop=True)
    pairs = gpd.sjoin(b, p, predicate="intersects", how="inner")
    inter = pairs.geometry.intersection(gpd.GeoSeries(p.geometry.loc[pairs["index_right"]].to_numpy(), crs=26919),
                                        align=False)
    covered = inter.area.groupby(pairs["area_id"].to_numpy()).sum()
    cover = covered.reindex(b["area_id"]).fillna(0).to_numpy() / b.area.to_numpy()
    gaps = b[cover < min_cover]
    if gaps.empty:
        return parcels
    near = p[p.index.isin(pairs.loc[pairs["area_id"].isin(gaps["area_id"]), "index_right"])]
    stand = gpd.overlay(gaps, near, how="difference", keep_geom_type=True) if len(near) else gaps
    stand = stand[~stand.geometry.is_empty & (stand.area > 0)]
    stand = gpd.GeoDataFrame({"parcel_id": STANDIN_PREFIX + stand["area_id"].to_numpy()},
                             geometry=stand.geometry.to_numpy(), crs=26919).to_crs(parcels.crs)
    return pd.concat([parcels, stand], ignore_index=True)


def _acs_long(wide: pd.DataFrame, table: str) -> pd.DataFrame:
    est = [c for c in wide.columns if "_E" in c]
    long = wide.melt(id_vars=["level", "area_id"], value_vars=est, var_name="col", value_name="estimate")
    moe = wide.melt(id_vars=["level", "area_id"], value_vars=[c.replace("_E", "_M") for c in est],
                    var_name="mcol", value_name="moe")
    long["moe"] = moe["moe"].to_numpy()
    long["cell"] = table + "_" + long["col"].str.split("_E").str[1]
    for c in ("estimate", "moe"):
        long[c] = pd.to_numeric(long[c], errors="coerce")
    long.loc[long["moe"] == _CONTROLLED, "moe"] = 0
    long.loc[long["estimate"] < 0, "estimate"] = None
    long.loc[long["moe"] < 0, "moe"] = None
    return long[["level", "area_id", "cell", "estimate", "moe"]]


def _state_abbr(fips: str) -> str:
    return {"23": "me"}.get(fips) or _raise(f"add the postal code for state {fips}")


def _raise(msg: str):
    raise ValueError(msg)
