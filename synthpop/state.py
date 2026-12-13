"""The whole state as one study area, made from the county study areas.

    maine = StateAtlas({"york": york_atlas, "knox": knox_atlas, ...})
    maine.layer("tract", "population")                          # every county's tracts
    maine.layer("parcel", "population", counties=["york"])      # York's parcels, on the state's scale
    maine.detail("tract", "23031000100")                        # answered by York
    maine.people(tracts=["23031000100", "23005000100"])         # two counties' people, as one document

Each county is modelled on its own (every block group against its own PUMA's seed), so
putting the counties side by side changes no number. Small levels (counties, tracts, block
groups) are served for the whole state at once; blocks and parcels are too big for one
browser (692,677 parcels), so the map asks for the counties on screen (`counties=`), and
colours them on the state's scale so a parcel keeps its colour as the map moves.

Data points are not offered here: each county's engine holds about 3 GB, and the state
would need all sixteen at once. They work in each county's own view.
"""

from __future__ import annotations

import io
import json
import threading
from collections import OrderedDict
from typing import Iterable

import numpy as np
import pandas as pd

from .atlas import Atlas, Filter, disclosure
from .summarize import confidence

# Levels by zoom for the whole state. Blocks and parcels load a county at a time.
STATE_LEVELS = [
    {"id": "county", "label": "County", "min_zoom": 0, "max_zoom": 8},
    {"id": "tract", "label": "Census tract", "min_zoom": 8, "max_zoom": 11},
    {"id": "block_group", "label": "Block group", "min_zoom": 11, "max_zoom": 13},
    {"id": "block", "label": "Census block", "min_zoom": 13, "max_zoom": 15, "by_county": True},
    {"id": "parcel", "label": "Parcel", "min_zoom": 15, "max_zoom": 24, "by_county": True},
]
BY_COUNTY = {lv["id"] for lv in STATE_LEVELS if lv.get("by_county")}
STATE_ID = "23"


class StateAtlas:
    """Answers every Atlas query the app makes by asking the county atlases."""

    def __init__(self, counties: dict[str, Atlas], name: str = "Maine"):
        if not counties:
            raise ValueError("the state needs at least one county")
        self.counties = dict(counties)
        # A county's FIPS code (23005) is the first five digits of every tract, block group
        # and block id in it, so ids say which county answers.
        self.fips = {str(a.meta.get("top_id", "")): k for k, a in self.counties.items()}
        boxes = [a.meta["bbox"] for a in self.counties.values() if a.meta.get("bbox")]
        bbox = [min(b[0] for b in boxes), min(b[1] for b in boxes), max(b[2] for b in boxes), max(b[3] for b in boxes)] if boxes else None
        self.meta = {"top_level": "state", "top_id": STATE_ID, "name": name, "short_name": name, "kind": "state",
                     **({"bbox": bbox} if bbox else {})}
        self.disclosure = disclosure(name)
        self._rows: OrderedDict[str, tuple] = OrderedDict()
        self._geo: dict[str, bytes] = {}
        self._lock = threading.Lock()

    @property
    def _first(self) -> Atlas:
        return next(iter(self.counties.values()))

    # ------------------------------------------------------------------ schema

    def schema(self) -> dict:
        s = self._first.schema()
        return {
            **s,
            "levels": STATE_LEVELS,
            "compare_with": {"parcel": ["block", "block_group", "tract", "county", "state"],
                             "block": ["block_group", "tract", "county", "state"],
                             "block_group": ["tract", "county", "state"], "tract": ["county", "state"],
                             "county": ["state"]},
            "area": {"level": "state", "name": self.meta["name"], "short_name": self.meta["short_name"],
                     **({"bbox": self.meta["bbox"]} if self.meta.get("bbox") else {})},
            "variables": [v for v in s["variables"] if v["kind"] != "datapoint"],
            "datapoints": {**s["datapoints"], "available": False,
                           "note": "Health models run one county at a time: pick a county to use them."},
            "disclosure": self.disclosure,
        }

    # ------------------------------------------------------------------ which county

    def county_of(self, level: str, area_id: str) -> str:
        """The county area that holds an area, by its id (parcels: by asking each county)."""
        if level in ("county", "tract", "block_group", "block") or area_id.startswith("block:"):
            key = area_id.removeprefix("block:")[:5]
            if key in self.fips:
                return self.fips[key]
        if level == "parcel":
            for k, a in self.counties.items():
                if a.has_area(level, area_id):
                    return k
        raise KeyError(f"no {level} {area_id!r} in any county")

    def _pick(self, counties: Iterable[str] | None) -> list[str]:
        if counties is None:
            return list(self.counties)
        unknown = [c for c in counties if c not in self.counties]
        if unknown:
            raise KeyError(f"no county {unknown[0]!r}")
        return list(dict.fromkeys(counties))

    # ------------------------------------------------------------------ layer

    def _all_rows(self, level: str, variable: str, category: str, filters: list[Filter]) -> tuple:
        """Every county's rows for one layer, with each row's county, and the areas passing
        the filters: the state's scale. The last few are kept."""
        key = json.dumps([level, variable, category, [vars(f) for f in filters]])
        with self._lock:
            if key in self._rows:
                self._rows.move_to_end(key)
                return self._rows[key]
        frames, passing = [], None
        for k, a in self.counties.items():
            rows, ok = a.layer_rows(level, variable, category, filters)
            frames.append(rows.assign(_county=k))
            if ok is not None:
                passing = (passing or set()) | ok
        rows = pd.concat(frames, ignore_index=True)
        with self._lock:
            self._rows[key] = (rows, passing)
            while len(self._rows) > 6:
                self._rows.popitem(last=False)
        return rows, passing

    def _state_rows(self, variable: str, category: str) -> pd.DataFrame:
        """The state as one area: the counties' estimates added up, shares over the summed universe."""
        rows, _ = self._all_rows("county", variable, category, [])
        universe = np.where(rows["share"] > 0, rows["estimate"] / rows["share"].where(rows["share"] > 0, 1), 0.0)
        total_u = universe.sum()
        est = rows["estimate"].sum()
        out = pd.DataFrame({
            "area_id": [STATE_ID], "estimate": [est], "se": [float(np.sqrt((rows["se"] ** 2).sum()))],
            "share": [est / total_u if total_u > 0 else 0.0],
            "share_se": [float(np.sqrt(((universe * rows["share_se"]) ** 2).sum()) / total_u) if total_u > 0 else 0.0],
        })
        out["confidence"] = confidence(out["estimate"], out["se"]).to_numpy()
        return out

    def layer(self, level: str, variable: str, category: str = "total", measure: str = "estimate",
              filters: list[Filter] | None = None, counties: list[str] | None = None) -> dict:
        """Values for one level: every county's, or with `counties` only theirs, coloured on
        the scale of the whole state."""
        if level == "state":
            out = Atlas._layer_from(self._state_rows(variable, category), measure, None)
            return {"level": level, "variable": variable, "category": category, **out}
        rows, passing = self._all_rows(level, variable, category, filters or [])
        keep = None if counties is None else rows["_county"].isin(self._pick(counties)).to_numpy()
        out = Atlas._layer_from(rows.drop(columns="_county"), measure, passing, keep)
        return {"level": level, "variable": variable, "category": category, **out}

    # ------------------------------------------------------------------ areas

    def detail(self, level: str, area_id: str, extra: dict | None = None) -> dict:
        if level == "state":
            raise KeyError("the state has no detail panel; click a county")
        return self.counties[self.county_of(level, area_id)].detail(level, area_id, extra)

    def has_area(self, level: str, area_id: str) -> bool:
        try:
            self.county_of(level, area_id)
            return True
        except KeyError:
            return False

    def geometry(self, level: str) -> bytes | None:
        """The whole state's shapes for a small level, built once from the counties' files.
        Blocks and parcels are fetched a county at a time, from each county's own route."""
        if level in BY_COUNTY:
            return None
        if level not in self._geo:
            features = []
            for a in self.counties.values():
                path = a.geometry(level)
                if path is not None:
                    features += json.loads(path.read_text())["features"]
            if not features:
                return None
            self._geo[level] = json.dumps({"type": "FeatureCollection", "features": features},
                                          separators=(",", ":")).encode()
        return self._geo[level]

    def search(self, q: str, limit: int = 10) -> list[dict]:
        """Every county's best matches, ranked as one county ranks its own."""
        hits = [h for a in self.counties.values() for h in a.search(q, limit)]
        ql = q.strip().lower()
        hits.sort(key=lambda h: len(h["label"] or ""))
        hits.sort(key=lambda h: h.get("kind") or "", reverse=True)
        hits.sort(key=lambda h: 0 if (h["label"] or "").lower().startswith(ql) else 1)
        return hits[:limit]

    # ------------------------------------------------------------------ people

    def people(self, run: str | None = None, tracts: list[str] | None = None) -> bytes:
        """The people of some tracts, which may lie in several counties, as one document."""
        if not tracts:
            raise ValueError("the whole state's people load a few tracts at a time: name them")
        by_county: dict[str, list[str]] = {}
        for t in tracts:
            by_county.setdefault(self.county_of("tract", t), []).append(t)
        bodies = [self.counties[k].people(run, ts) for k, ts in by_county.items()]
        return bodies[0] if len(bodies) == 1 else merge_people(bodies)

    def people_runs(self) -> list[dict]:
        """The runs every county has, with people and households added up."""
        runs: OrderedDict[str, dict] = OrderedDict()
        for a in self.counties.values():
            for r in a.people_runs():
                tot = runs.setdefault(r["name"], {**r, "people": 0, "households": 0})
                tot["people"] += r.get("people", 0) or 0
                tot["households"] += r.get("households", 0) or 0
        return list(runs.values())

    # ------------------------------------------------------------------ data points

    def preview(self, raw: dict, level: str, measure: str = "share", filters: list[Filter] | None = None) -> dict:
        raise ValueError("health models run one county at a time: pick a county to use them")

    def save_datapoint(self, raw: dict) -> dict:
        return self._first.save_datapoint(raw)          # the store is shared by every area

    def delete_datapoint(self, id: str) -> None:
        self._first.delete_datapoint(id)

    # ------------------------------------------------------------------ export

    def export(self, level: str, fmt: str = "csv", area_ids: list[str] | None = None,
               filters: list[Filter] | None = None, counties: list[str] | None = None) -> tuple[bytes, str]:
        """Every county's export at one level, as one file. Blocks and parcels export only
        the counties named (those on screen): the whole state's would be hundreds of MB."""
        if level in BY_COUNTY and counties is None:
            raise ValueError(f"{level} exports go a county at a time: zoom in or pick a county")
        if fmt not in ("csv", "geojson"):
            raise ValueError(f"unknown format {fmt!r}")
        parts = [self.counties[k].export(level, fmt, area_ids, filters) for k in self._pick(counties)]
        if fmt == "csv":
            tables = [pd.read_csv(io.BytesIO(body), comment=None, skiprows=1, dtype={"area_id": str}) for body, _ in parts]
            buf = io.StringIO()
            buf.write(f"# {self.disclosure}\n")
            pd.concat(tables, ignore_index=True).to_csv(buf, index=False)
            return buf.getvalue().encode(), "text/csv"
        features = [f for body, _ in parts for f in json.loads(body)["features"]]
        doc = {"type": "FeatureCollection", "disclosure": self.disclosure, "features": features}
        return json.dumps(doc).encode(), "application/geo+json"


def merge_people(bodies: list[bytes]) -> bytes:
    """Several counties' people documents (Atlas._people_body) as one: lists joined, and
    the parcel, block and unit codes shifted past the documents before them."""
    docs = [json.loads(b) for b in bodies]
    attrs = [a for a in docs[0]["attributes"] if all(a in d["attributes"] for d in docs)]
    out: dict = {"count": 0, "attributes": attrs, "codes": {a: [] for a in attrs},
                 "units": {"lon": [], "lat": [], "r": []}, "parcels": [], "blocks": []}
    plain = ["lon", "lat", "age", "poverty_ratio", "u", "household", "family", "fallback", "head"]
    for k in plain + ["parcel", "block", "unit", "ids"]:
        out[k] = []
    for d in docs:
        n_parcels, n_blocks, n_units = len(out["parcels"]), len(out["blocks"]), len(out["units"]["lon"])
        for k in plain:
            out[k] += d[k]
        out["parcel"] += [c + n_parcels for c in d["parcel"]]
        out["block"] += [c + n_blocks for c in d["block"]]
        out["unit"] += [c + n_units for c in d["unit"]]
        out["ids"] += d.get("ids", list(range(d["count"])))
        out["parcels"] += d["parcels"]
        out["blocks"] += d["blocks"]
        for k in ("lon", "lat", "r"):
            out["units"][k] += d["units"][k]
        for a in attrs:
            out["codes"][a] += d["codes"][a]
        out["count"] += d["count"]
    return json.dumps(out, separators=(",", ":")).encode()
