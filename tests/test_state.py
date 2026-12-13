"""The whole state made from county atlases (synthpop/state.py), on small stand-in counties."""

import json

import pandas as pd
import pytest

from synthpop.atlas import Atlas
from synthpop.state import StateAtlas, merge_people
from test_atlas import out_dir  # noqa: F401  (pytest fixture: a published fixture town)


class County:
    """Just enough of an Atlas: one county with two tracts and three parcels."""

    def __init__(self, fips: str, scale: float, bbox):
        self.fips, self.scale = fips, scale
        self.meta = {"top_id": fips, "bbox": bbox, "name": f"County {fips}", "short_name": f"County {fips}"}
        self.parcels = {f"{fips}:p{i}" for i in range(3)}

    def layer_rows(self, level, variable, category="total", filters=None):
        ids = {"county": [self.fips], "tract": [f"{self.fips}00010{i}" for i in range(2)], "parcel": sorted(self.parcels)}[level]
        est = [self.scale * (i + 1) for i in range(len(ids))]
        rows = pd.DataFrame({"area_id": ids, "estimate": est, "se": [1.0] * len(ids), "share": [0.5] * len(ids),
                             "share_se": [0.01] * len(ids), "confidence": ["high"] * len(ids)})
        passing = {ids[0]} if filters else None
        return rows, passing

    def has_area(self, level, area_id):
        return level == "parcel" and area_id in self.parcels

    def detail(self, level, area_id, extra=None):
        return {"answered_by": self.fips, "area_id": area_id}

    def schema(self):
        return {"levels": [], "variables": [{"id": "population", "kind": "total"}, {"id": "dp", "kind": "datapoint"}],
                "datapoints": {"available": True}, "area": {}, "disclosure": ""}

    def people_runs(self):
        return [{"name": "main", "kind": "main", "people": 10, "households": 4}]

    def search(self, q, limit=10):
        return [{"label": f"{q} in {self.fips}", "level": "parcel", "area_id": "x", "kind": "address"}]


@pytest.fixture
def state():
    return StateAtlas({"york": County("23031", 100, [-71, 43, -70.5, 43.6]), "knox": County("23013", 10, [-69.4, 43.9, -68.9, 44.3])})


def test_schema_is_the_states_with_no_data_points(state):
    s = state.schema()
    assert s["area"]["level"] == "state" and s["area"]["bbox"] == [-71, 43, -68.9, 44.3]
    assert [lv["id"] for lv in s["levels"] if lv.get("by_county")] == ["block", "parcel"]
    assert [v["id"] for v in s["variables"]] == ["population"]
    assert s["datapoints"]["available"] is False


def test_small_levels_cover_every_county(state):
    layer = state.layer("tract", "population")
    assert sorted(layer["values"]) == ["23013000100", "23013000101", "23031000100", "23031000101"]


def test_a_countys_parcels_come_on_the_states_scale(state):
    york_only = state.layer("parcel", "population", counties=["york"])
    everything = state.layer("parcel", "population")
    assert set(york_only["values"]) == {"23031:p0", "23031:p1", "23031:p2"}
    assert york_only["breaks"] == everything["breaks"] and york_only["max"] == everything["max"] == 300
    with pytest.raises(KeyError):
        state.layer("parcel", "population", counties=["atlantis"])


def test_the_state_adds_up_its_counties(state):
    v = state.layer("state", "population")["values"]["23"]
    assert v[0] == 110 and v[1] == pytest.approx(2 ** 0.5)


def test_filters_count_across_the_state(state):
    from synthpop.atlas import Filter
    layer = state.layer("tract", "population", filters=[Filter("population", "total", ">", 0, "estimate")])
    assert layer["filtered_count"] == 2                  # one tract passes in each county


def test_each_area_is_answered_by_its_county(state):
    assert state.detail("tract", "23013000101")["answered_by"] == "23013"
    assert state.detail("parcel", "23031:p2")["answered_by"] == "23031"
    assert state.detail("parcel", "block:230130001001000")["answered_by"] == "23013"
    with pytest.raises(KeyError):
        state.detail("parcel", "nowhere")


def test_runs_add_up_and_search_ranks_every_county(state):
    assert state.people_runs() == [{"name": "main", "kind": "main", "people": 20, "households": 8}]
    assert len(state.search("Main St", limit=1)) == 1
    with pytest.raises(ValueError):
        state.preview({"id": "x"}, "tract")
    with pytest.raises(ValueError):
        state.export("parcel")                            # parcels export a county at a time


@pytest.fixture
def published_atlas(out_dir, catalog, tmp_path):
    return Atlas.open(out_dir, catalog, tmp_path / "dp.yaml")


def test_merge_people_shifts_codes_past_the_documents_before(published_atlas):
    one = json.loads(published_atlas.people())
    both = json.loads(merge_people([published_atlas.people(), published_atlas.people()]))
    n, units, parcels = one["count"], len(one["units"]["lon"]), len(one["parcels"])
    assert both["count"] == 2 * n and len(both["lon"]) == 2 * n
    assert both["unit"][n:] == [u + units for u in one["unit"]]
    assert both["parcel"][n:] == [c + parcels for c in one["parcel"]]
    assert both["parcels"] == one["parcels"] * 2
    assert all(len(both["codes"][a]) == 2 * n for a in both["attributes"])


def test_two_counties_add_the_whole_state_first(tmp_path, catalog):
    from synthpop.api import AreaRegistry, discover_areas
    from synthpop.datapoints import DataPointStore
    for name, fips, bbox in (("knox", "23013", [-69.4, 43.9, -68.9, 44.3]), ("york", "23031", [-71, 43, -70.5, 43.6])):
        out = tmp_path / "data" / name / "out"
        out.mkdir(parents=True)
        (out / "area_stats.parquet").touch()
        (out / "meta.json").write_text(json.dumps({"top_level": "county", "top_id": fips, "name": name, "short_name": name, "bbox": bbox}))
    registry = AreaRegistry(discover_areas(tmp_path / "data"), catalog, DataPointStore(tmp_path / "dp.yaml", catalog))
    listing = registry.listing()
    assert [a["id"] for a in listing] == ["maine", "knox", "york"]
    assert listing[0]["level"] == "state" and listing[0]["bbox"] == [-71, 43, -68.9, 44.3]
