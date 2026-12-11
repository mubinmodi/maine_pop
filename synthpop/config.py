"""Study-area settings (config/study_area.yaml).

A study area is a place (a city, e.g. Portland) or a whole county (e.g. Cumberland County).
Its top map level is `city` for a place and `county` for a county; every block group in it
is fitted against the seed of the PUMA that contains it.
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

import yaml

ROOT = Path(__file__).resolve().parent.parent


@dataclass(frozen=True)
class StudyArea:
    name: str
    state_fips: str
    county_fips: str
    place_fips: str
    place_name: str
    puma: str
    e911_town: str
    acs_year: int
    pums_year: int
    tiger_year: int
    blocks_year: int
    places_year: int
    replicates: int
    holdout_fraction: float
    placement_draws: int
    random_seed: int
    fit_tracts: bool = True
    kind: str = "place"           # "place" or "county"
    e911_county: str = ""         # county mode: E911 COUNTY value, e.g. "Cumberland County"

    @property
    def top_level(self) -> str:
        """The level that is the whole study area."""
        return "county" if self.kind == "county" else "city"

    @property
    def top_id(self) -> str:
        return self.county_geoid if self.kind == "county" else self.place_geoid

    @property
    def top_name(self) -> str:
        return self.name if self.kind == "county" else f"{self.place_name} city"

    @property
    def short_name(self) -> str:
        """For sentences: "Portland" or "Cumberland County"."""
        return self.name.split(",")[0] if self.kind == "county" else self.place_name

    @property
    def county_geoid(self) -> str:
        return self.state_fips + self.county_fips

    @property
    def place_geoid(self) -> str:
        return self.state_fips + self.place_fips

    @classmethod
    def load(cls, path: str | Path = ROOT / "config" / "study_area.yaml") -> "StudyArea":
        raw = yaml.safe_load(Path(path).read_text())
        v, m = raw["vintages"], raw["model"]
        kind = raw.get("kind", "place")
        if kind not in ("place", "county"):
            raise ValueError("kind must be place or county")
        return cls(
            name=raw["name"], state_fips=str(raw["state_fips"]), county_fips=str(raw["county_fips"]),
            place_fips=str(raw.get("place_fips", "")), place_name=raw.get("place_name", ""), puma=str(raw.get("puma", "")),
            e911_town=raw.get("e911_town", ""), kind=kind, e911_county=raw.get("e911_county", ""), acs_year=v["acs"], pums_year=v["pums"], tiger_year=v["tiger"],
            blocks_year=v["blocks"], places_year=v.get("places", 2025), replicates=m["replicates"], holdout_fraction=m["holdout_fraction"], placement_draws=m.get("placement_draws", 20),
            random_seed=m["random_seed"], fit_tracts=bool(m.get("fit_tracts", True)),
        )
