# Maine synthetic population

**Live demo:** https://ma-5ce4446f22454607ad16ee51e42c72f0.ecs.us-east-2.on.aws (its front page explains how to use the map and read the numbers)

A parcel-level synthetic population for Portland, Maine, built only from public Census and State of Maine data, with an interactive 3D map. Every value is a **synthetic estimate**, not a record of real people.

- Architecture: [docs/architecture.md](docs/architecture.md)
- Module design: [docs/design.md](docs/design.md)
- Validation report: [docs/validation.md](docs/validation.md)
- Scaling plan: [docs/scaling.md](docs/scaling.md)
- Risks and open questions: [docs/risks.md](docs/risks.md)
- Terms: [GLOSSARY.md](GLOSSARY.md)

## Setup

You need [uv](https://docs.astral.sh/uv/), Python 3.12+ and Node 20+. No API keys are needed.

```bash
uv sync
uv run synthpop fetch        # download, clip and cache every input into data/ (about 2 minutes)
uv run synthpop build        # model runs, area stats, docs/validation.md, published files (about 3 minutes)
(cd app && npm install && npm run build)
uv run synthpop serve        # API and map at http://localhost:8000
uv run pytest                # tests run on a built-in fixture town, offline
(cd app && npm test)         # front-end tests: the people, households and map view (vitest)
```

The build steps can also run one at a time: `synthpop run`, `summarize`, `validate`, `publish`. Delete files in `data/interim/` to refetch an input.

**Cumberland County.** The same commands build the whole county (28 towns, four PUMAs) into its own folder, leaving Portland's build alone:

```bash
uv run synthpop --study-area config/study_area_cumberland.yaml --data data/cumberland fetch
uv run synthpop --study-area config/study_area_cumberland.yaml --data data/cumberland build --docs docs/cumberland
uv run synthpop --study-area config/study_area_cumberland.yaml --data data/cumberland serve --port 8002
```

**Every Maine county.** Each of Maine's 16 counties has a config, `config/study_area_<county>.yaml`. One script fetches and builds any of them, each into `data/<county>` and `docs/<county>`, three at a time:

```bash
scripts/build_counties.sh                  # all 16 (about an hour on an 8-core laptop)
scripts/build_counties.sh knox waldo       # just these; JOBS=2 changes how many run at once
```

Each county logs to `data/<county>/build.log`, and a failed county doesn't stop the others.

**Every area on one server.** `serve --all` serves every built study area at http://localhost:8000: Portland (`data/out`) and each county in `data/<county>/out`. The landing page lists them, and the map's sidebar has a *Study area* picker. Each area's routes sit under `/a/<area>/` (`/a/york/api/schema`), the map's address names the area (`/map/?area=york`), and `/api/areas` lists them. Areas open on first use. Each health-model engine takes about 3 GB for a big county, so at most two stay loaded (`--max-engines`). Saved data points are shared: one saved in any area shows in all.

```bash
uv run synthpop serve --all
```

**All of Maine** is the first area, and the default: every county on one map (`synthpop/state.py`). Zoomed out, it shows all 16 counties, then the state's 407 tracts and 1,184 block groups. Blocks and parcels are too big to load for the whole state (692,677 parcels, 318 MB of GeoJSON), so from block zoom the map loads only the counties on screen, from each county's own files, and colors them on the state's scale. Clicks, search and households work across county lines; each is answered by the county it falls in. Each county is modelled on its own, so the state's numbers are the counties' numbers side by side. Two limits: health models run one county at a time (the state would need all 16 engines in memory at once), so the Health models tab shows only in a county's or Portland's own view; and a whole-state export of tracts or block groups takes about 15 seconds.

The state parcel layer leaves out some whole towns and most unorganized territory: about half the housing in Somerset and Piscataquis, a third in Penobscot and Waldo, under 3% in Cumberland, Sagadahoc, Hancock, Knox and Washington. There, each census block with 2020 people or housing that parcels cover less than 10% of becomes a **stand-in parcel**, keyed `block:<GEOID>`, and its households are placed within the block. Each county's validation report gives the share of housing on stand-ins.

A study area is a place (`kind: place`, Portland) or a county (`kind: county`). In a county, every block group is fitted against the seed of the PUMA that contains it (from the Census 2020 tract-to-PUMA file), the county is the top map level, and the map loads synthetic people a few tracts at a time.

**Front-end development:** run `uv run synthpop serve` (or `serve --all`), then `cd app && npm run dev` and open http://localhost:5173. Vite forwards `/api`, `/geo` and `/a` to port 8000.

## Deploy

The app is one process: FastAPI serves the API, the geometry files and the built front end, and reads only `data/out/` (about 78 MB for Portland, a third of it the people of all 102 runs for the simulation player). After building the data:

```bash
docker build --platform linux/arm64 -t maine-synthpop .
docker run -p 8000:8000 -e SYNTHPOP_PASSWORD=try-me maine-synthpop
```

Three environment variables configure a deployment:

- `SYNTHPOP_PASSWORD` turns on basic auth (user `SYNTHPOP_USER`, default `synthpop`). `/healthz` stays open for load-balancer health checks.
- `SYNTHPOP_DATAPOINTS` sets where saved data points live. Use `s3://bucket/key` in a container, or saves are lost on redeploy.

[docs/deploy-aws.md](docs/deploy-aws.md) has step-by-step commands for AWS ECS Express Mode (Fargate on Graviton, HTTPS load balancer, S3, Secrets Manager), at about $80 a month (about $2.70 a day for a short demo). Any other container host works too. Keep one server copy while saved data points are in a single file.

## What's where

| Path | What it is |
|---|---|
| `config/variables.yaml` | The variable schema: variables, categories, ACS constraints |
| `config/study_area.yaml` | Study area, data vintages, model settings |
| `synthpop/sources/` | Fetch, clip and cache public data |
| `synthpop/model/` | Fitting, placement and runs |
| `synthpop/summarize.py` | Area stats with standard errors |
| `synthpop/validate.py` | The validation report |
| `synthpop/publish.py`, `atlas.py`, `api.py` | Published files, queries, HTTP routes |
| `app/` | deck.gl + MapLibre front end |
| `docs/` | Architecture, design, validation report, ADRs |

## Data points: health measures, live

In the app's **Data points** section, start a new data point, or start from a preset such as Alzheimer's dementia from Dhana et al. 2023. A data point is a risk model:
- a baseline prevalence for a reference person;
- odds ratios by age, sex, race/ethnicity, education and living quarters;
- the ages it counts.

Every synthetic person gets a probability, and each area shows its expected cases and rate with margins. Moving any slider redraws the map and the rate-by-group charts within a fraction of a second.

The **Diagnosed diabetes (CDC PLACES by tract)** preset is *calibrated*: each tract gets one log-odds shift so its expected adults with diabetes equal its [CDC PLACES](https://www.cdc.gov/places/) rate. Its odds ratios (age and sex from NCHS Data Brief 516; race/ethnicity and education from the National Diabetes Statistics Report) only spread risk within a tract, and PLACES' 95% interval is added to the margins. Any model can do the same with `calibrate: places:<MEASURE>` for a measure in `PLACES_MEASURES` (`synthpop/sources/`).

**Save as variable** writes the model to `config/datapoints.yaml`. It then works like any other variable (colour, filters, detail panel, export) with no rebuild. **×** removes it. The live maths uses per-run person counts that `synthpop publish` writes (`cells_draws.parquet`, `cells_reps.parquet`). The margins cover the synthetic population's uncertainty, not uncertainty in the odds ratios.

## Adding a variable

Add an entry to [config/variables.yaml](config/variables.yaml):
- a **seed** variable recoded from a PUMS column, or
- a **derived** variable built from other variables' categories.

Then rebuild. The variable appears in the API and the map without code changes.
