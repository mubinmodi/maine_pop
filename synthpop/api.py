"""HTTP routes: one per Atlas method, plus static geometry and the built app.

    create_app(out_dir)          one study area, its routes at /api/... and /geo/...
    create_multi_app(areas)      every built study area on one server: each area's routes at
                                 /a/<area>/api/... and /a/<area>/geo/..., and /api/areas lists them
"""

from __future__ import annotations

import base64
import binascii
import json
import re
import secrets
import threading
from collections import OrderedDict
from pathlib import Path
from typing import Callable

from fastapi import Body, FastAPI, HTTPException, Query, Request
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import FileResponse, Response
from fastapi.staticfiles import StaticFiles

from .atlas import Atlas, Filter
from .catalog import Catalog
from .datapoints import DataPointStore
from .config import ROOT


def _filters(raw: str | None) -> list[Filter]:
    if not raw:
        return []
    try:
        return [Filter.parse(f) for f in json.loads(raw)]
    except (ValueError, KeyError, TypeError) as e:
        raise HTTPException(400, f"bad filters: {e}")


def _json(body) -> Response:
    """Map layers hold one entry per area (17,000 parcels); FastAPI's own encoder takes
    ~40 ms on that, json.dumps a few."""
    return Response(json.dumps(body, separators=(",", ":")), media_type="application/json")


def _credentials(header: str) -> tuple[str, str] | None:
    scheme, _, value = header.partition(" ")
    if scheme.lower() != "basic":
        return None
    try:
        user, sep, password = base64.b64decode(value, validate=True).decode().partition(":")
    except (binascii.Error, UnicodeDecodeError):
        return None
    return (user, password) if sep else None


def _base_app(title: str, description: str, password: str | None, user: str, realm: str) -> FastAPI:
    """The app with compression, optional basic auth (every route but /healthz) and /healthz."""
    api = FastAPI(title=title, description=description)
    # Level 4, not the default 9: a 731 kB parcel layer compresses in 8 ms instead of 73, about 8% larger.
    api.add_middleware(GZipMiddleware, minimum_size=2000, compresslevel=4)

    if password:
        @api.middleware("http")
        async def basic_auth(request: Request, call_next):
            given = _credentials(request.headers.get("authorization", ""))
            ok = given is not None and (secrets.compare_digest(given[0].encode(), user.encode())
                                        & secrets.compare_digest(given[1].encode(), password.encode()))
            if ok or request.url.path == "/healthz":
                return await call_next(request)
            return Response("Sign in required", 401, headers={"WWW-Authenticate": f'Basic realm="{realm}"'})

    # For the load balancer's health check, so it stays open when a password is set.
    @api.get("/healthz")
    def healthz():
        return {"ok": True}

    return api


def _mount_app_files(api: FastAPI, app_dir: str | Path) -> None:
    app_dir = Path(app_dir)
    if app_dir.exists():
        api.mount("/", StaticFiles(directory=app_dir, html=True), name="app")


def _slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "_", text.lower()).strip("_")


def _area_routes(api: FastAPI, resolve: Callable[[Request], Atlas], prefix: str = "") -> None:
    """One study area's routes under `prefix`; `resolve` finds the request's atlas."""

    def guard(fn):
        try:
            return fn()
        except KeyError as e:
            raise HTTPException(404, str(e).strip("'\""))
        except ValueError as e:
            raise HTTPException(400, str(e))

    @api.get(f"{prefix}/api/schema")
    def schema(request: Request):
        return resolve(request).schema()

    @api.get(f"{prefix}/api/layer")
    def layer(request: Request, level: str, variable: str, category: str = "total", measure: str = "estimate",
              filters: str | None = None):
        atlas = resolve(request)
        return _json(guard(lambda: atlas.layer(level, variable, category, measure, _filters(filters))))

    @api.get(f"{prefix}/api/areas/{{level}}/{{area_id:path}}")
    def detail(request: Request, level: str, area_id: str):
        atlas = resolve(request)
        return guard(lambda: atlas.detail(level, area_id))

    # Data points: live risk-model previews, and saving them as variables.
    @api.post(f"{prefix}/api/datapoints/preview")
    def preview(request: Request, body: dict = Body(...)):
        atlas = resolve(request)
        return _json(guard(lambda: atlas.preview(body["model"], body.get("level", "block_group"), body.get("measure", "share"),
                                                 [Filter.parse(f) for f in body.get("filters", [])])))

    @api.post(f"{prefix}/api/datapoints/detail")
    def preview_detail(request: Request, body: dict = Body(...)):
        atlas = resolve(request)
        return guard(lambda: atlas.detail(body["level"], body["area_id"], body.get("model")))

    @api.post(f"{prefix}/api/datapoints")
    def save_datapoint(request: Request, body: dict = Body(...)):
        atlas = resolve(request)
        return guard(lambda: atlas.save_datapoint(body))

    @api.delete(f"{prefix}/api/datapoints/{{id}}")
    def delete_datapoint(request: Request, id: str):
        atlas = resolve(request)
        guard(lambda: atlas.delete_datapoint(id))
        return {"deleted": id}

    @api.get(f"{prefix}/api/people")
    def people(request: Request, run: str | None = None, tracts: str | None = None):
        """One run's people (the main run by default), optionally only those of some tracts
        (comma-separated ids); /api/people/runs lists the runs."""
        atlas = resolve(request)
        ids = [t for t in (tracts or "").split(",") if t]
        return Response(guard(lambda: atlas.people(run, ids or None)), media_type="application/json")

    @api.get(f"{prefix}/api/people/runs")
    def people_runs(request: Request):
        return resolve(request).people_runs()

    @api.get(f"{prefix}/api/search")
    def search(request: Request, q: str = Query(..., min_length=1)):
        return resolve(request).search(q)

    @api.get(f"{prefix}/api/export")
    def export(request: Request, level: str, format: str = "csv", filters: str | None = None, ids: str | None = None):
        atlas = resolve(request)
        body, media = guard(lambda: atlas.export(level, format, ids.split(",") if ids else None, _filters(filters)))
        ext = "csv" if format == "csv" else "geojson"
        name = _slug(atlas.meta["short_name"])
        return Response(body, media_type=media,
                        headers={"Content-Disposition": f'attachment; filename="{name}_{level}_synthetic.{ext}"'})

    @api.get(f"{prefix}/geo/{{level}}.geojson")
    def geo(request: Request, level: str):
        path = resolve(request).out / "geo" / f"{level}.geojson"
        if not re.fullmatch(r"\w+", level) or not path.exists():
            raise HTTPException(404, f"no geometry for {level}")
        return FileResponse(path, media_type="application/geo+json")


def create_app(out_dir: str | Path = ROOT / "data" / "out", catalog_path: str | Path = ROOT / "config" / "variables.yaml",
               app_dir: str | Path = ROOT / "app" / "dist",
               datapoints_path: str | Path = ROOT / "config" / "datapoints.yaml",
               password: str | None = None, user: str = "synthpop") -> FastAPI:
    """One study area. With `password`, every route except /healthz asks for HTTP basic auth."""
    atlas = Atlas.open(Path(out_dir), Catalog.load(catalog_path), datapoints_path)
    api = _base_app("Maine synthetic population", atlas.schema()["disclosure"], password, user,
                    f"{atlas.meta['short_name']} synthetic population")
    _area_routes(api, lambda request: atlas)
    _mount_app_files(api, app_dir)
    return api


# ---------------------------------------------------------------------- every area on one server

def discover_areas(data_dir: str | Path) -> dict[str, Path]:
    """Every built study area under `data_dir`, by id: data/out (Portland, named by its
    meta.json) and data/<county>/out, the place first, then counties by name."""
    data = Path(data_dir)
    built = lambda out: (out / "area_stats.parquet").exists() and (out / "meta.json").exists()
    areas: dict[str, Path] = {}
    if built(data / "out"):
        areas[_slug(json.loads((data / "out" / "meta.json").read_text()).get("short_name", "portland"))] = data / "out"
    for out in sorted(data.glob("*/out")):
        if built(out) and out.parent.name not in areas:
            areas[out.parent.name] = out
    return areas


class AreaRegistry:
    """Study areas opened on first use. Each data point engine is large (about 3 GB for
    Cumberland), so at most `max_engines` stay loaded: building one frees the least
    recently built."""

    def __init__(self, areas: dict[str, Path], catalog: Catalog, store: DataPointStore, max_engines: int = 2):
        self.paths = dict(areas)
        self.catalog = catalog
        self.store = store
        self.max_engines = max_engines
        self.meta = {k: json.loads((p / "meta.json").read_text()) for k, p in self.paths.items()}
        self._open: dict[str, Atlas] = {}
        self._engines: OrderedDict[str, Atlas] = OrderedDict()
        self._lock = threading.Lock()
        self._area_locks = {k: threading.Lock() for k in self.paths}

    def listing(self) -> list[dict]:
        return [{"id": k, "name": m.get("name", k), "short_name": m.get("short_name", k), "level": m.get("top_level", "city"),
                 **({"bbox": m["bbox"]} if m.get("bbox") else {})} for k, m in self.meta.items()]

    def get(self, area: str) -> Atlas:
        if area not in self.paths:
            raise HTTPException(404, f"no study area {area!r}")
        if area not in self._open:
            with self._area_locks[area]:
                if area not in self._open:
                    self._open[area] = Atlas.open(self.paths[area], self.catalog, self.store,
                                                  on_engine_load=lambda atlas, area=area: self._engine_built(area, atlas))
        return self._open[area]

    def _engine_built(self, area: str, atlas: Atlas) -> None:
        with self._lock:
            self._engines.pop(area, None)
            self._engines[area] = atlas
            while len(self._engines) > self.max_engines:
                _, oldest = self._engines.popitem(last=False)
                oldest.release_engine()

    def engines_loaded(self) -> list[str]:
        return [k for k, a in self._open.items() if a.engine_loaded]


def create_multi_app(areas: dict[str, Path], catalog_path: str | Path = ROOT / "config" / "variables.yaml",
                     app_dir: str | Path = ROOT / "app" / "dist",
                     datapoints_path: str | Path = ROOT / "config" / "datapoints.yaml",
                     password: str | None = None, user: str = "synthpop", max_engines: int = 2) -> FastAPI:
    """Every study area on one server. Data points are shared: one saved in any area shows in all."""
    if not areas:
        raise ValueError("no built study areas: run `synthpop build` for at least one")
    catalog = Catalog.load(catalog_path)
    registry = AreaRegistry(areas, catalog, DataPointStore(datapoints_path, catalog), max_engines)
    api = _base_app("Maine synthetic population", "Synthetic populations for Maine's study areas.", password, user,
                    "Maine synthetic population")
    api.state.areas = registry

    @api.get("/api/areas")
    def area_list():
        """The study areas this server holds, the first being the default."""
        return registry.listing()

    _area_routes(api, lambda request: registry.get(request.path_params["area"]), prefix="/a/{area}")
    _mount_app_files(api, app_dir)
    return api
