"""A whole county as the study area: every block group in it, each fitted with the seed of
its own PUMA, and the county as the top level of the stats, the map and the data points.

The fixture county has two tracts: tract 1 (in PUMA 01000) and tract 2 (in PUMA 00900,
whose only seed household is H9)."""
from dataclasses import replace

import pandas as pd
import pytest

from synthpop import model
from synthpop.atlas import Atlas
from synthpop.datapoints import DataPointEngine
from synthpop.model import Run
from synthpop.publish import publish, publish_cells
from synthpop.sources import Sources
from synthpop.summarize import RunData, published, summarize
from conftest import AREA, BG_IN, BG_OUT, CountingFetcher

COUNTY = replace(AREA, name="Fixture County, Maine", kind="county", e911_county="Fixture County",
                 place_fips="", place_name="", puma="", e911_town="")


@pytest.fixture
def county(fixture_dir, tmp_path, catalog):
    return Sources(COUNTY, catalog, tmp_path / "county", CountingFetcher(fixture_dir))


def test_a_county_takes_every_block_group_and_the_pumas_of_its_tracts(county):
    assert sorted(county.load("block_groups")["area_id"]) == sorted(BG_IN + [BG_OUT])
    assert county.pumas() == ["00900", "01000"]
    assert set(county.load("pums_households")["PUMA"]) == {"00900", "01000"}
    top = county.load("place")
    assert top["area_id"].tolist() == ["23005"] and top["name"].iloc[0] == "Fixture County, Maine"
    acs = county.load("acs")
    assert "city" not in set(acs["level"]) and "23005" in set(acs.loc[acs["level"] == "county", "area_id"])


def test_each_block_group_is_fitted_with_its_own_pumas_seed(county, catalog):
    inputs = model.prepare(county.load_all(), catalog, COUNTY)
    assert inputs.bg_puma[BG_OUT] == "00900" and inputs.bg_puma[BG_IN[0]] == "01000"
    placed = model.run(inputs, Run.main())
    serial = placed.persons.groupby("block_group")["seed_serial"].agg(set)
    assert serial[BG_OUT] == {"H9"}                      # the only household in PUMA 00900
    assert "H9" not in set().union(*(serial[bg] for bg in BG_IN if bg in serial))


def test_the_county_is_the_top_level_of_stats_map_and_data_points(county, catalog, tmp_path):
    data = county.load_all()
    inputs = model.prepare(data, catalog, COUNTY)
    runs = {s.name: model.run(inputs, s) for s in (Run.main(), Run.draw(1), Run.replicate(1))}
    rd = lambda p: RunData(p.persons, p.households, p.capacity)
    stats = summarize([rd(runs["main"]), rd(runs["draw_01"])], [rd(runs["replicate_01"])], catalog,
                      COUNTY.top_id, COUNTY.top_level)
    assert "city" not in set(stats["level"])
    people = stats[(stats["level"] == "county") & (stats["variable"] == "population")]["estimate"].iloc[0]
    assert people == pytest.approx(stats[(stats["level"] == "block_group") & (stats["variable"] == "population")]["estimate"].sum())

    out = tmp_path / "out"
    out.mkdir()
    pd.concat([stats, published(data["acs"], catalog)]).to_parquet(out / "area_stats.parquet", index=False)
    publish(data, runs["main"].capacity, COUNTY, out)
    runs_dir = tmp_path / "runs"
    for name, p in runs.items():
        (runs_dir / name).mkdir(parents=True)
        p.persons.to_parquet(runs_dir / name / "persons.parquet", index=False)
    publish_cells(runs_dir, catalog, out)

    atlas = Atlas.open(out, catalog, tmp_path / "datapoints.yaml")
    schema = atlas.schema()
    assert schema["area"] == {"level": "county", "name": "Fixture County, Maine", "short_name": "Fixture County",
                              "bbox": [-70.3, 43.65, -70.26, 43.67]}      # both fixture tracts
    assert schema["levels"][0]["id"] == "county" and "inside Fixture County" in schema["disclosure"]
    detail = atlas.detail("block_group", BG_OUT)
    assert [c["level"] for c in detail["comparisons"] if c["source"] == "synthetic"][:2] == ["tract", "county"]
    engine = DataPointEngine(out, catalog, COUNTY.top_id, COUNTY.top_level)
    flat = {"id": "flat", "baseline": 0.1}
    from synthpop.datapoints import RiskModel
    m = RiskModel.parse(flat, catalog)
    assert engine.compute(m, "county")["estimate"].iloc[0] == pytest.approx(engine.compute(m, "tract")["estimate"].sum())


def test_parcel_ids_that_repeat_across_towns_stay_separate_parcels(county):
    parcels = county.load("parcels").set_index("parcel_id")
    assert {"Fixtureville:P00", "Elsewhere:P00"} <= set(parcels.index)
    # The split lot inside one town is still one parcel, and no parcel reaches across towns.
    assert parcels.loc["Fixtureville:P00"].geometry.geom_type in ("MultiPolygon", "Polygon")
    b = parcels.geometry.bounds
    assert ((b.maxx - b.minx) < 0.011).all()
    e911 = county.load("e911")
    assert e911["map_bk_lot"].str.startswith("Fixtureville:").all()      # keys match the parcels'


def test_roads_and_named_non_lots_are_not_parcels(county):
    parcels = county.load("parcels")
    keys = parcels["parcel_id"].str.split(":", n=1).str[1]
    assert "ROW" not in set(keys)
    long_thin = parcels.to_crs(26919)
    assert ((4 * 3.14159 * long_thin.area / long_thin.length ** 2 > 0.05) | (long_thin.area < 5000)).all()


def test_an_address_point_off_every_parcel_goes_to_the_nearest_lot():
    import geopandas as gpd
    from shapely.geometry import Point, box
    from synthpop.model.place import assign_points
    x, y = -70.26, 43.66                 # Portland: distances are measured in UTM 19N
    lots = gpd.GeoDataFrame({"parcel_id": ["A", "B"]}, geometry=[box(x, y, x + 0.0004, y + 0.0004),
                                                                 box(x + 0.01, y, x + 0.0104, y + 0.0004)], crs=4326)
    pts = gpd.GeoDataFrame({"map_bk_lot": [None, None]}, geometry=[Point(x + 0.0006, y + 0.0002), Point(x + 0.005, y + 0.0002)], crs=4326)
    got = assign_points(pts, lots, {"A", "B"})
    assert got.iloc[0] == "A"            # about 22 m from lot A, in the street
    assert pd.isna(got.iloc[1])          # hundreds of metres from any lot


def test_ids_that_name_no_lot_are_not_merged():
    from synthpop.sources import unkeyed

    ids = pd.Series(["", " ", "0", "000-000", "unknown", "UNKNOWN", "05-UNK", "R11-UNKNOWN", "03-UNK-0", None,
                     "014-022", "R07-026-00", "5000023000", "UNKEL-1", "01-1"])
    assert unkeyed(ids).tolist() == [True] * 10 + [False] * 5
