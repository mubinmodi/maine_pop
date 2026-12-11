# Portland Synthetic Population: Interview Prep

Every way to explain the project, from a 30-second answer to a full system-design walkthrough. All numbers are checked against the code and the build logs.

## Contents

1. [Numbers to remember](#1-numbers-to-remember)
2. [Two-minute pitch (general audience)](#2-two-minute-pitch-general-audience)
3. [Interview wording](#3-interview-wording)
4. [STAR: first version](#4-star-first-version)
5. [STAR: full written and spoken versions](#5-star-full-written-and-spoken-versions)
6. [STAR in Simplified Technical English](#6-star-in-simplified-technical-english)
7. [Action told from the map](#7-action-told-from-the-map)
8. [Action, technical version](#8-action-technical-version)
9. [System design: full walkthrough](#9-system-design-full-walkthrough)
10. [System design: short version with context](#10-system-design-short-version-with-context)
11. [The fit explained with a small example](#11-the-fit-explained-with-a-small-example)
12. [The estimation engine as a system component](#12-the-estimation-engine-as-a-system-component)
13. [Penalized maximum entropy in one sentence](#13-penalized-maximum-entropy-in-one-sentence)
14. [The map: every decision](#14-the-map-every-decision)
15. [The backend](#15-the-backend)
16. [Corrections to earlier drafts](#16-corrections-to-earlier-drafts)

---

## 1. Numbers to remember

| What | Number |
|---|---|
| Seed households (PUMS, PUMA 23-01000) | 1,859 |
| Block groups / targets per block group | 61 / 62 |
| Parcels / blocks / tracts | 31,079 / 1,065 / 20 |
| IPF miss on totals | 20–25% |
| Placement: exact / nearest class / overflow | 80.4% / 14.4% / 5.2% |
| Runs | 102 (1 main, 20 placement draws, 80 replicates, 1 validation) |
| City population | 68,711 ± 506 synthetic vs 68,854 ± 52 ACS (−0.2%) |
| City households | 33,287 ± 555 synthetic vs 32,965 ± 785 ACS (+1.0%) |
| People 65+ | 11,482 ± 749 synthetic vs 11,616 ± 772 ACS |
| Block-group values inside the ACS 90% margin | 99.8% |
| Held-out blocks, correlation with 2020 Census | 0.83 (land-area baseline 0.68) |
| Estimate table | about 1.3 million rows |
| Parcel layer / detail lookup | 0.04 s / 0.02 s |
| Full rebuild on a laptop | about 3 minutes |
| National build | about 2,487 PUMA jobs, under 4 GB each, about 250 CPU-hours, about $15 |
| Tests | 38 |
| Bugs found | 2.3% city undercount; city margin ±10,000 fixed to ±506 |

---

## 2. Two-minute pitch (general audience)

Lead with the problem, give three steps, then say why people can trust the numbers.

**The problem (20 sec)**
"The Census tells us a lot about Portland: incomes, ages, household sizes. But it only reports totals for areas of a few hundred homes, and every number has a margin of error. Planners and health teams often need to know what's happening at the level of a street or a building. That data doesn't exist."

**What I built (10 sec)**
"So I built a synthetic population. It's a stand-in set of households placed on every residential parcel in Portland. It matches the Census totals, but it can answer questions at a much finer level."

**How it works (50 sec)**
"There are three steps.

1. **Fit.** I start with real anonymized Census survey records for the Portland area. Then I weight them until they match the published tables for each neighborhood. The usual method, called IPF, missed the totals by 20 to 25 percent. So I used a penalized maximum-entropy fit. It changes the starting weights as little as possible and allows for each table's margin of error.
2. **Place.** I round those weights to whole households. Then I put each household in an actual building, using E911 address data and matching on building type: a single-family household goes into a single-family home, and so on. About 80 percent get an exact building-type match.
3. **Repeat.** I run the whole thing about 100 times with different random draws and survey error. That turns every number into an estimate with a margin, not a single guess."

**Why trust it (25 sec)**
"I hid some Census blocks from the model and checked whether it could predict them. The correlation was 0.83, against 0.68 for the simple approach. Every number on the map also carries a reliability label, so you can see when a number is solid and when it's shaky."

**What you get (15 sec)**
"The result is a live map. You can look at the population of any area, and you can apply published risk models to estimate things like expected cases of a health condition, all with margins of error."

**Tips**
- **If you're short on time,** drop the IPF detail and the 80 percent figure. Keep the problem, the three steps, and "tested against held-out data."
- **Likely questions:**
  - *Is any of this real people?* No. The households are synthetic, and results are shown as counts and distributions.
  - *How accurate is it?* Give the 0.83 correlation, and point out that every number has a margin and a reliability label.
  - *Why not just use the Census?* It doesn't go below neighborhood level, and it doesn't cross-tabulate the characteristics you might need.
- **Show the live map at the end** if you can. Ten seconds of clicking around makes the point better than words.

---

## 3. Interview wording

For an interview, tell it as a story about your own decisions: the problem, what you chose, what broke, how you fixed it, and how you checked it. Interviewers listen for judgment more than for a list of methods.

### Two-minute version

"Public data on who lives where stops at the neighborhood level. The Census reports totals for areas of a few hundred homes, and each number has a margin of error. But a lot of real decisions happen block by block: where to put a clinic, which buildings to reach out to. So for Portland, Maine, I built a synthetic population: a modeled household for every residential parcel in the city. It matches the official Census totals but can answer questions at the building level.

The core challenge is a calibration problem. I start from anonymized Census survey records and weight them to match the published tables for each neighborhood. The standard method, IPF, missed the totals by 20 to 25 percent. When I looked into why, it couldn't move weight between households that differed only in size. So I switched to a penalized maximum-entropy approach. It stays as close to the original weights as it can, and it treats each Census number as uncertain rather than exact. That brought the totals in line.

Next I place those households into actual buildings, using city address data and matching on building type. Then I run the whole process about a hundred times with different random draws. That way every number on the map comes with a margin of error and a reliability rating, not just a point estimate.

To validate it, I held out Census blocks the model never saw and checked whether it could predict them. It reached a correlation of 0.83, against 0.68 for a simpler baseline.

I took it all the way to a live web map on AWS. You can pick any area and see its population, or apply published health risk models to estimate expected cases, with uncertainty included."

### 30-second version ("tell me about a project")

"I built a synthetic population for Portland, Maine: a modeled household for every residential parcel. It matches Census totals but works at building level. The standard fitting method missed by 20 to 25 percent, so I diagnosed why and replaced it with a penalized maximum-entropy approach. Every estimate carries a margin of error, it beat a baseline on held-out data, and I deployed it as a live map."

### Why this wording works
- **"I diagnosed why and switched"** shows you debug and don't just apply recipes. It's the strongest line, so don't rush it.
- **Uncertainty and validation** answer "how do you know it's right?" before they ask.
- **"All the way to a live map"** shows you can ship end to end, not just a notebook.
- **Jargon is used once and then explained**, which works for technical and non-technical interviewers.

### Follow-up questions
- **"Why did IPF fail?"** It only scales weights up or down within each table. It had no way to separate households that looked the same on every other variable and differed only in size.
- **"What would you do differently?"** Carry the uncertainty in the risk models through to the final margins. Right now those margins don't include it.
- **"What was the hardest part?"** Pick one: the IPF failure, or getting stable estimates by averaging many runs instead of relying on a single draw.
- **"How does it scale?"** The fit runs one area at a time, so other cities need new input data, not new methods.

---

## 4. STAR: first version

### Main story (about 2 minutes)

**Situation**
"Census data on who lives where stops at the neighborhood level. It reports totals for areas of a few hundred homes, and each number has a margin of error. But many real decisions happen block by block, like where to put services or which buildings to reach. For Portland, Maine, there was no building-level picture of the population."

**Task**
"I set out to build a synthetic population: a modeled household for every residential parcel in the city. It had to match the official Census totals, show how uncertain each estimate is, and be usable by someone who isn't a statistician."

**Action**
"I worked on three things.

- **Fit.** I started with the standard fitting method, IPF, which missed the Census totals by 20 to 25 percent. I traced the cause: it couldn't move weight between households that differed only in size. So I replaced it with a penalized maximum-entropy approach. It stays close to the original weights and treats each Census number as uncertain, not exact.
- **Placement.** I placed households into real buildings using the city's E911 address data and matched them by building type. About 80 percent got an exact building-type match.
- **Uncertainty.** I ran the whole process about 100 times with different random draws and survey error. Every number then comes with a margin of error and a reliability label.

Then I built a web map for it and deployed it on AWS."

**Result**
"On Census blocks the model never saw, it reached a correlation of 0.83, against 0.68 for a simpler baseline. The map is live. Users can pick any area and see its population. They can also apply published health risk models to estimate expected cases, with margins included."

### Backup story: "Tell me about a time something didn't work"

- **Situation:** "The standard fitting method was missing the Census totals by 20 to 25 percent."
- **Task:** "I needed the model to match the official numbers, or nobody would trust anything built on it."
- **Action:** "Instead of tuning settings, I looked at where it failed. The misses were concentrated in household size. IPF can only scale weights up or down within each table, so it couldn't tell apart households that matched on everything except size. I switched to a penalized maximum-entropy fit and wrote up the decision so the reasoning was on record."
- **Result:** "The fit matched the totals within their margins of error. That became the base for everything else in the project."

### Tips
- **Spend most of your time on Action** (about half). That's where interviewers judge you.
- **Say "I", not "we"**, since you built it.
- **End Result on something concrete:** the 0.83 and "it's live."
- **Keep the backup story ready** for questions about failure, debugging or problem solving.

---

## 5. STAR: full written and spoken versions

### Written version (portfolio, resume follow-up, take-home)

**Situation**
Health agencies need population estimates for very small areas to target programs for dementia, diabetes and food insecurity. The Census only publishes detailed tables down to the block group (about 1,500 people) and publishes nothing at parcel level. Its survey microdata is only located to areas of about 100,000 people.

**Task**
For one city first (Portland, Maine), build a system that does five things:
- creates a parcel-level synthetic population from public data only;
- validates it against Census figures at every level;
- reports uncertainty for every value;
- serves it in an interactive map with an API;
- has a costed plan to scale to every US state.

**Action**

1. **Replaced the standard fitting method when it failed.** IPF missed Census totals by 20–25%. I traced the cause: it can't move weight between households that differ only in size. I wrote my own penalized maximum-entropy fit (P-MEDM-style, in NumPy). It fits about 1,860 survey households to 62 targets in each of 61 block groups, and lets each target miss by about its own margin of error instead of forcing an exact match.
2. **Placed households in real buildings.** I used E911 unit counts, calibrated to 2020 block counts, and matched households to parcels by building type across about 31,000 parcels. About 80% get an exact building-type match.
3. **Measured uncertainty honestly.** I ran the model 102 times: placement draws, survey replicates and a validation run. This separates survey error from placement randomness, and every value gets a margin of error and a confidence grade.
4. **Caught two bugs that looked like success.**
   - Block-group fits looked good, but they hid a 2.3% city-wide undercount. I fixed it by making household and group-quarters totals exact.
   - Margins came out about 20 times too wide: ±10,000 people, down to ±506 after the fix.
5. **Built it to be extended, not rewritten.**
   - Variables live in a YAML schema.
   - Estimates are stored in one long Parquet table, about 1.3 million rows, served through DuckDB and FastAPI.
   - A new variable flows through to the API, filters and exports with no code changes.
6. **Shipped it.**
   - The app is a 3D deck.gl/MapLibre map that steps from city down to parcel as you zoom.
   - Clicking an area opens a panel with an age-sex pyramid, error bars, and comparisons to the county and state.
   - It has filters, address search and CSV/GeoJSON export.
   - It's deployed on AWS (ECS Fargate) and covered by 38 tests that run on a fake town.
7. **Costed the national build from measured runs.**
   - The unit of work is the PUMA: about 2,487 independent jobs, each under 4 GB.
   - Compute is about 250 CPU-hours, roughly $15.
   - The real bottleneck is parcel data, not compute.

**Result**
- **Accurate:** city population within 0.2% of ACS. 99.8% of block-group values fall inside the ACS 90% margin. People aged 65+ come out at 11,482 ± 749, against ACS 11,616 ± 772.
- **Validated on unseen data:** on held-out blocks, correlation with the 2020 Census is 0.83, against 0.68 for a land-area baseline.
- **Fast and cheap:** a full rebuild takes about 3 minutes on a laptop, and a national build costs about $15 of compute.
- **In use:** it's live, with an Alzheimer's dementia data point that estimates expected cases with margins for any area.
- **Honest:** parcel counts are reliable, and who lives at a parcel is shown as a likely range with a confidence grade.

### Spoken version (about 2 minutes)

**S:** "Health agencies target programs like dementia care block by block, but the Census only publishes detailed data down to neighborhoods of about 1,500 people, and nothing at the building level."

**T:** "I set out to build a synthetic population for Portland, Maine: a modeled household on every residential parcel, using only public data. Every number had to match the Census and come with a margin of error."

**A:** "Three decisions mattered most.

First, the standard fitting method missed Census totals by 20 to 25 percent. I traced why: it couldn't separate households that differed only in size. So I wrote my own penalized maximum-entropy fit, which lets each target miss by about its own margin of error.

Second, I ran the model about a hundred times, so I could separate survey error from placement randomness. That's what lets every value on the map carry an honest margin.

Third, I didn't trust results that only looked good. Neighborhood fits were fine, but they hid a 2.3 percent city-wide undercount. Separately, my margins were 20 times too wide. I found and fixed both.

Then I shipped it: an API, a 3D map that goes from city down to parcel, and a deployment on AWS."

**R:** "City population is within 0.2 percent of the Census. 99.8 percent of neighborhood values fall inside the Census margin. On blocks the model never saw, it reaches a correlation of 0.83, against 0.68 for a simpler baseline. It's live with an Alzheimer's dementia estimate, and a national build would cost about 15 dollars of compute."

### What changed from your first draft
- **Action leads with decisions, not tools.** "Replaced IPF because…" shows judgment; "NumPy, pandas, GeoPandas" doesn't. Name tools only if asked.
- **The two bugs got their own step.** "Caught problems that looked like success" is one of the strongest signals you can give.
- **Result opens with three headline numbers.** Keep the 65+ comparison for follow-up questions.
- **Stale claims fixed:** it's deployed, the dementia model is built, there are 38 tests.

---

## 6. STAR in Simplified Technical English

### Situation
- Health agencies need population counts for very small areas, to plan programs for dementia, diabetes and food insecurity.
- The Census gives detailed tables only down to the block group, which has about 1,500 people.
- The Census gives no data at the **parcel** **level**.
- The **seed** records have no location smaller than a PUMA, which has about 100,000 people.

### Task
I built a **synthetic population** for one **study area**: Portland, Maine. The system must do five things:
- use only public data;
- compare each **synthetic estimate** with the **published estimate** at each level;
- give a margin of error for each value;
- show the results on a map and through an API;
- include a costed plan for all US states.

### Action
1. **I replaced the first fit method.**
   - IPF missed the published estimates by 20–25%.
   - The cause: IPF cannot move weight between **synthetic households** that differ only in size.
   - I wrote a different fit, a penalized maximum-entropy fit.
   - This fit lets each target miss by about its own margin of error.
2. **I did the placement.**
   - Each synthetic household goes to one housing unit on one parcel.
   - E911 unit counts set the number of housing units on each parcel.
   - The building type of the household must match the building type of the parcel. About 80% match exactly.
3. **I measured the uncertainty.**
   - The system does 102 **runs**.
   - Some runs change the placement. Other runs change the survey targets. One run is the **validation run**.
   - Together, these runs separate survey error from placement error.
   - Each value gets a **count confidence** and a **composition confidence**.
4. **I found two hidden errors.**
   - The block-group fits looked correct, but the city total was 2.3% too low. I fixed this. Now the household and **group-quarters resident** totals are exact.
   - The margins of error were about 20 times too wide: ±10,000 people. After my fix, they are ±506.
5. **I made the system easy to extend.**
   - A YAML file defines each variable.
   - When you add a variable, the API, the filters and the exports use it automatically. You do not change the code.
6. **I shipped the system.**
   - A 3D map shows each level, from city to parcel.
   - The system runs on AWS, and 38 tests check it.

### Result
- The city population is within 0.2% of the published estimate.
- 99.8% of block-group values are inside the Census 90% margin of error.
- The validation run hides 20% of blocks from the model. On those blocks, the correlation with the 2020 Census is 0.83. A simple land-area method gets 0.68.
- A full rebuild takes about 3 minutes on a laptop.
- A build for all US states costs about $15 of compute.
- The Alzheimer's dementia data point gives the expected number of cases in each area, with a margin of error.
- On each parcel, count confidence is high. Composition confidence is lower, so the app shows the household mix as a range.

---

## 7. Action told from the map

The 3D map is the main deliverable. Start the Action with what the map had to do, explain each part behind it, and finish with the map. That gives the interviewer one thread: "this is what I built, and this is what makes it work."

### Written version

**Situation**
Health agencies need population estimates for very small areas to target programs for dementia, diabetes and food insecurity. The Census only publishes detailed tables down to the block group (about 1,500 people) and nothing at parcel level. Its survey records are only located to areas of about 100,000 people.

**Task**
Build an interactive 3D map of Portland, Maine. Users can zoom from the whole city down to a single parcel, click any area, and see who lives there, with a margin of error on every number. It uses only public data and has a costed plan to scale to every state.

**Action**

1. **I started from what the map needed.** Five levels (city, tract, block group, block, parcel), a margin of error on every value, and every click answering in a fraction of a second. Those three requirements shaped the rest of the work.
2. **I built the data pipeline.**
   - One command fetches, clips and caches 9 public sources in about 2 minutes: Census survey records, ACS tables, Census geography, 2020 blocks, Maine parcels and E911 addresses.
   - Variables are defined in a YAML file, so a new variable reaches the map without code changes.
3. **I built the synthetic households.**
   - I weighted about 1,860 real survey households to match 62 Census targets in each of 61 block groups.
   - The standard method, IPF, missed the totals by 20–25%. It couldn't move weight between households that differed only in size.
   - I replaced it with my own penalized maximum-entropy fit, which lets each target miss by about its own margin of error.
4. **I placed them on parcels.**
   - E911 unit counts, calibrated to 2020 block counts, set how many homes each of about 31,000 parcels holds.
   - Households are matched to parcels by building type. About 80% match exactly.
5. **I made the numbers trustworthy.**
   - I ran the whole model 102 times to separate survey error from placement randomness. That's where the margin of error on every value comes from.
   - Along the way I caught two problems that looked like success: a 2.3% city-wide undercount hidden inside good block-group fits, and margins about 20 times too wide (±10,000 people, fixed to ±506).
6. **I made it fast enough for the map.**
   - I precomputed every estimate into one long table of about 1.3 million rows, stored as Parquet and served by DuckDB behind FastAPI.
   - Loading a parcel layer takes 0.04 seconds, and a click lookup takes 0.02 seconds.
7. **I built the map.**
   - A 3D map in deck.gl and MapLibre that switches level as you zoom.
   - Clicking an area opens a panel with an age-sex pyramid, error bars, and comparisons to the block group, county and state.
   - Filters, address search, a low-confidence toggle, CSV/GeoJSON export, and an Alzheimer's dementia estimate for any area.
8. **I shipped it.**
   - Deployed on AWS (ECS Fargate), with 38 tests that run on a fake town.
   - National build costed from measured runs: about $15 of compute.

**Result**
- **A live map** from city to parcel, with a margin of error on every number.
- **Accurate:** city population within 0.2% of the Census; 99.8% of block-group values inside the Census margin.
- **Validated:** on blocks the model never saw, correlation with the 2020 Census is 0.83, against 0.68 for a land-area baseline.
- **Fast and cheap:** clicks answer in about 0.02 seconds, a full rebuild takes 3 minutes, a national build costs about $15.

### Spoken version (about 2 minutes)

**S:** "Health agencies plan programs like dementia care block by block. But Census data stops at neighborhoods of about 1,500 people, and there's nothing at the building level."

**T:** "So I built an interactive 3D map of Portland, Maine. You can zoom from the whole city down to a single parcel, click it, and see who likely lives there, with a margin of error on every number."

**A:** "I worked backward from the map. It needed five levels from city to parcel, a margin on every value, and instant answers.

To get there, I first built a pipeline that pulls nine public datasets with one command.

Then I created the households. I took real anonymized survey records and weighted them to match Census tables. The standard method missed the totals by 20 to 25 percent, so I diagnosed why and wrote my own fit.

Next I placed each household in a real building, using city address data and matching on building type.

To get margins of error, I ran the whole model 102 times. That's also how I caught two bugs that looked like success: a hidden 2.3 percent undercount, and margins 20 times too wide.

To make the map instant, I precomputed everything into one table behind a small API. A click answers in about 20 milliseconds.

Finally I built the map itself, with zoom levels, a detail panel with error bars, filters, export and a dementia estimate. Then I deployed it on AWS."

**R:** "It's live. City population is within 0.2 percent of the Census, and on blocks the model never saw it beats a simpler baseline, 0.83 to 0.68. A national version would cost about 15 dollars of compute."

### Why this flow works
- **Steps 1 and 7 bookend the Action**, so the map stays the main point. Everything in between answers "how does the map know this?"
- **Each middle step is something the map needs:** data, households, buildings, margins, speed.
- **If they want depth,** they'll pick a step, usually the fit, the runs or the bugs. Prepare one more layer of detail for each.

---

## 8. Action, technical version

Same flow, but each step names the method, the reason for it, and a number.

1. **Requirements came from the map.**
   - Seven levels: parcel, block, block group, tract, city, county and state.
   - Every value carries a 90% margin of error and a confidence grade.
   - Clicks answer in tens of milliseconds.
   - Totals add up across levels, so every synthetic household sits on exactly one parcel.
2. **Data pipeline (Python 3.13, uv, pandas, GeoPandas, PyArrow).**
   - One command fetches, clips and caches 9 public sources in about 2 minutes: PUMS microdata for PUMA 23-01000, ACS 5-year block-group tables, TIGER geography, 2020 block counts, the Maine parcel layer, E911 address points.
   - National ACS files are streamed and filtered in memory instead of written to disk.
   - A YAML catalog defines each variable: its ACS table, its PUMS recode, and whether it's an exact control. Adding a variable needs no code.
3. **Fit: penalized maximum-entropy calibration, P-MEDM-style, in NumPy.**
   - **The problem:** reweight 1,859 seed households to 62 targets in each of 61 block groups. Household and person totals are fitted together, through a matrix A that records how much each household adds to each target (see [section 11](#11-the-fit-explained-with-a-small-example)).
   - **Why I replaced IPF:** IPF missed totals by 20–25%. It rescales within one margin at a time, so it can't move weight between households that differ only in size.
   - **The objective:** minimize γ·KL(w ‖ w⁰) + Σ (Aw − t)² / 2s².
     - The first term keeps the weights close to the seed weights.
     - The second term lets each target miss by about its own ACS standard error, so noisy cells pull less than precise ones.
   - **The solver:** the dual, with Newton's method and a backtracking line search.
     - The weights take the form w = w⁰·exp(Aᵀλ/γ).
     - The miss on each cell is −s²λ.
   - **Rounding:** randomized rounding turns the weights into whole households.
4. **Placement: from block groups to parcels.**
   - **Capacity:** E911 unit counts give housing units per parcel, calibrated to 2020 block household counts with largest-remainder rounding. That covers 31,079 parcels in 1,065 blocks.
   - **Matching by building-type class:** 80.4% exact, 14.4% nearest class, 5.2% overflow.
   - **The assumption:** within a block group and building type, any matching household is equally likely to live on any matching parcel. Documented as a limit.
5. **Uncertainty: 102 runs and the law of total variance.**
   - **Placement variance:** the main run plus 20 extra placement draws. The estimate shown is the mean of these 21 draws, so a single house shows something like 0.94 households, not a random 0 or 1.
   - **Survey variance:** 80 replicate runs using PUMS successive-difference replicate weights.
     - Each run perturbs its targets by N(0, (se/2)²).
     - Survey variance is 4/80 · Σ(rep − main)².
     - Replicates share placement draw 0 with the main run (common random numbers), so their spread measures only survey error.
   - **Total variance** = placement variance + survey variance.
   - **Below block group:** survey variance is scaled as (Ŷₐ/Ŷ_g)²·V_g.
   - **Confidence grades:** CV under 12% high, 12–40% medium, over 40% low (Esri ACS reliability thresholds).
   - **Two bugs caught with this setup:**
     - **2.3% city-wide undercount.** Every block group fit within its margin, but each small miss went the same way, so they summed. Fix: household and group-quarters population totals became exact controls (`exact: true` in the schema).
     - **City margin of about ±10,000 people.** The replicate runs were also perturbing those exact controls. Holding them fixed brought it to ±506.
6. **Serving layer (Parquet/GeoParquet, DuckDB, FastAPI).**
   - The summarizer writes one long table of about 1.3 million rows: area × level × variable × category → estimate, margin of error, grade.
   - At startup DuckDB loads the Parquet into in-memory tables and indexes them; each request runs on its own cursor for thread safety.
   - The API, filters and exports read the schema, so new variables appear without code changes.
   - A parcel layer loads in 0.04 s, a detail lookup in 0.02 s.
7. **Data points (risk models on top of the population).**
   - **The model:** logit p = logit(baseline) + Σ log OR. Expected cases = Σ n_cell · p_cell.
   - **Speed:** person counts per cell, area and run are precomputed with bincounts, so a new model evaluates without re-running the population. Its margin comes from the same runs.
   - **Built:** an Alzheimer's dementia model from Dhana et al. 2023. Users can define their own models in the app.
8. **The map (TypeScript, Vite, deck.gl, MapLibre).** Level switches by zoom; click panel with age-sex pyramid, error bars and comparisons; filters, address search, low-confidence toggle, CSV/GeoJSON export, 4 colour schemes. See [section 14](#14-the-map-every-decision).
9. **Quality and deployment.**
   - 38 pytest tests run offline on a synthetic test town.
   - An automatically generated validation report scores each value as |synthetic − published| / MOE90.
   - Decision records cover choices like the IPF replacement.
   - Docker image on ECS Express Mode: Fargate ARM64, 1 vCPU, 2 GB. Saved risk models are stored in S3.

### Spoken version (technical, about 2 minutes)

"I worked backward from the map. It needed seven levels from parcel to state, a 90% margin on every value, and clicks that answer in milliseconds.

For the fit, I reweighted about 1,860 PUMS households to 62 ACS targets in each of 61 block groups. IPF missed by 20 to 25 percent, because it rescales one margin at a time and can't separate households that differ only in size. So I wrote a P-MEDM-style penalized maximum-entropy fit. It minimizes KL divergence from the seed weights, plus a penalty that lets each target miss by about its own standard error. I solve it through its dual with Newton's method.

For placement, I used E911 unit counts, calibrated to 2020 block totals, as capacity on about 31,000 parcels, and matched households by building type. 80 percent match exactly.

For uncertainty, I run the model 102 times. Twenty-one placement draws give placement variance, and their mean is the estimate. Eighty successive-difference replicate runs give survey variance, and they share placement draws with the main run so the two sources stay separate. Total variance is the sum. That setup also exposed two bugs: a 2.3 percent undercount from small same-direction misses, and margins 20 times too wide because replicates were perturbing what should be fixed controls.

Everything is precomputed into a 1.3-million-row table that DuckDB holds in memory behind FastAPI, so a click answers in about 20 milliseconds. On top of that sits a deck.gl map, plus a logistic risk-model layer, currently Alzheimer's dementia, that turns the population into expected cases with margins. It runs on ECS Fargate.

On held-out blocks it reaches a correlation of 0.83 with the 2020 Census, against 0.68 for a land-area baseline."

### Deeper questions
- **"Why the dual?"** One dual variable per target (62) instead of one weight per household (1,859). The problem is smooth and convex, so Newton converges fast.
- **"Why se/2 for the replicate noise?"** With the SDR factor 4/80, perturbing each target by half its standard error reproduces the ACS sampling variance. It's an approximation: conservative at city level (±506 vs ACS ±52), and it agrees for people 65+ (±749 vs ±772).
- **"What doesn't the margin include?"** Uncertainty in the risk models' odds ratios, and Bernoulli variance for individual cases. That's the next thing to add.

---

## 9. System design: full walkthrough

Tell it in the same order every time. The system has two halves: an **offline build** that does all the heavy work, and an **online service** that only reads the results. Draw that split first, then walk left to right.

### The system in one sentence
"A batch pipeline turns public Census data into a synthetic population and precomputes every estimate with its margin of error. A small read-only API and a 3D map then serve those results instantly."

### The shape

```mermaid
flowchart LR
  subgraph build["Offline build: batch, about 3 minutes"]
    direction LR
    I["Ingest<br/>9 public datasets"] --> F["Fit<br/>weight households"] --> P["Place<br/>put on parcels"] --> R["Repeat<br/>102 runs"]
  end
  subgraph serve["Online service: read-only"]
    direction LR
    T["Estimates table<br/>1.3M rows, Parquet"] --> A["API<br/>DuckDB + FastAPI"] --> M["3D map<br/>deck.gl + MapLibre"]
  end
  R --> T
```

**The key design decision:** nothing heavy happens when a user clicks. Every number is computed ahead of time, so the service just looks up rows.

### The stages
Give each one as: **what it takes in → what it does → what it produces → why.**

1. **Ingest**
   - **Takes in:** survey microdata (PUMS), neighborhood tables (ACS), Census geography, 2020 block counts, Maine parcels, E911 addresses.
   - **Does:** downloads all 9 sources, clips them to Portland and caches them, with one command. Large national files are filtered as they stream in.
   - **Produces:** clean local inputs.
   - **Why:** builds are repeatable and fast to re-run.
2. **Fit: build the households**
   - **Takes in:** about 1,860 anonymized survey households, plus 62 targets for each of 61 block groups.
   - **Does:** gives each household a weight (how many copies of it to make) so the totals match the Census tables.
   - **Key decision:** IPF missed by 20–25% because it adjusts one table at a time and can't tell apart households that differ only in size. The penalized maximum-entropy fit stays close to the survey weights and lets each target miss by about its own margin of error, so it trusts precise Census numbers more than noisy ones.
   - **Produces:** whole-number households per block group, after random rounding.
3. **Place: put households in buildings**
   - **Takes in:** households per block group, plus parcels with unit counts.
   - **Does:** E911 addresses give homes per parcel, adjusted to 2020 block counts. Each household goes to a parcel with a matching building type. 80% match exactly; the rest go to the nearest type.
   - **Produces:** every household on exactly one parcel, so totals add up at every level.
4. **Repeat: measure uncertainty**
   - **21 placement runs** change only which building each household lands in. Their average is the estimate; their spread is placement error.
   - **80 survey runs** use the Census replicate weights and vary the targets. Their spread is survey error.
   - **1 validation run** hides 20% of blocks to test the model.
   - **Why:** keeping the two error sources apart lets you add them into one honest margin.
5. **Summarize**
   - **Does:** adds up every run at every level from parcel to state, and attaches an estimate, margin of error and confidence grade to every value.
   - **Produces:** one long table of about 1.3 million rows: *area · variable · category → estimate · margin · grade*.
   - **Why one long table:** a new variable is just new rows, and the API, filters and exports pick it up with no code changes.
6. **Serve: the API**
   - **Does:** at startup DuckDB loads the Parquet into memory and indexes it; FastAPI answers each request with a filtered lookup. No database server.
   - **Speed:** parcel layer 0.04 s, click lookup 0.02 s.
   - **Why:** the data is read-only and changes only on a rebuild, so an embedded engine is enough.
7. **Data points: risk models on top**
   - **Does:** applies a published risk model (Alzheimer's dementia, Dhana 2023) to estimate expected cases in any area.
   - **Why it's fast:** person counts per group are precomputed, so a new model runs without rebuilding the population.
8. **The map**
   - deck.gl 3D map that switches level as you zoom. Click panel with age-sex pyramid, error bars, county and state comparisons. Filters, address search, export.
9. **Deploy**
   - One Docker container on AWS ECS Fargate. 38 tests run on a fake town.

### Design principles
1. **Precompute, then serve.** Heavy statistics run in batch; the live service only reads.
2. **Schema-driven.** A YAML file defines variables; code never names them.
3. **Uncertainty is part of the data.** Every row carries a margin and a grade.
4. **Reproducible.** Fixed random seeds mean the same inputs always give the same outputs.
5. **Test the method, not just the code.** Validation on hidden blocks: 0.83 vs 0.68 for a land-area method.

### Scaling ("how would this work for the whole US?")
- **Build:** the unit of work is the PUMA (about 100,000 people). About 2,487 independent jobs, each under 4 GB. About 250 CPU-hours, roughly $15.
- **Serve:**
  - **City:** one container, as today.
  - **State:** map tiles (PMTiles) on a CDN, Parquet split by state, an API that loads only what's on screen.
  - **National:** cached tiles, several identical API copies, Postgres/PostGIS if query load needs it.
- **Real bottleneck:** parcel data. Each state publishes it differently, so either license a national set (Regrid) or write one adapter per state.

### Trade-offs
- **Files instead of a database.** Simpler and cheaper, fine for read-only data. Downside: updates mean a full rebuild.
- **Soft fit instead of exact fit.** More realistic about Census noise, but small misses can add up. Caught as a 2.3% undercount and fixed by making total population counts exact.
- **Estimates, not individuals.** Counts per parcel are reliable. Who lives there is shown as a likely range.

### How to say it (about 2 minutes)
"The system has two halves: an offline build and an online service.

The build is a batch pipeline. First it pulls nine public datasets with one command. Then it takes about 1,900 anonymized survey households and gives each a weight, so the totals match Census tables for each of Portland's 61 block groups. The standard method missed by 20 to 25 percent, so I wrote a penalized maximum-entropy fit. It stays close to the survey weights and lets each target miss by about its own margin of error.

Next it places each household on a real parcel, using E911 address counts and matching on building type.

Then it repeats the whole model 102 times, varying placement in some runs and survey error in others, so every number gets a margin of error. Finally it summarizes everything into one long table of about 1.3 million rows, from parcel up to state.

The service side is deliberately simple. The data is read-only, so DuckDB holds it in memory behind a FastAPI service, and a click answers in about 20 milliseconds. A deck.gl map sits on top, and a risk-model layer turns the population into expected dementia cases. It all runs in one container on AWS.

To scale nationally, the build splits by PUMA into about 2,500 independent jobs, roughly 15 dollars of compute. The real bottleneck is parcel data, not compute."

**Tip:** draw the diagram, then ask "Where do you want me to go deeper: the fit, the uncertainty, or the serving layer?" That keeps you in control.

---

## 10. System design: short version with context

**The problem (say this first)**
"Health agencies plan programs block by block, but the Census only publishes detailed data down to neighborhoods of about 1,500 people, and nothing for individual buildings. I built a system that estimates who lives on every residential parcel in Portland, Maine, using only public data, with a margin of error on every number."

**One line on the design**
"An offline pipeline builds the population and computes every number ahead of time. A small read-only service then shows those numbers on a 3D map."

**The flow**
1. **Ingest.** One command downloads 9 public datasets (Census survey records, neighborhood tables, block counts, Maine parcels, E911 addresses), clips them to Portland and caches them. Builds are repeatable and take about 2 minutes.
2. **Fit.** The Census survey gives about 1,900 anonymized households, but only says they live somewhere in a region of about 100,000 people. For each of Portland's 61 neighborhoods, I decide how many copies of each household to use, so the totals match that neighborhood's Census tables. The standard method missed by 20–25%, so I replaced it with a penalized maximum-entropy fit.
3. **Place.** I know how many of each household type live in a neighborhood, but not in which building. E911 data gives the number of homes per parcel. Each household goes to a parcel with a matching building type: single-family, small multi-unit or large apartment. About 80% match exactly.
4. **Repeat.** One run is one random guess, so I run the model 102 times. Some runs vary placement; others vary survey error. The average is the estimate; the spread is the margin of error. This is also how I caught two bugs that looked like good results.
5. **Serve.** Results are added up at every level from parcel to state and saved as one table of about 1.3 million rows. DuckDB holds them in memory behind FastAPI, so a click answers in about 20 milliseconds without a database server.
6. **Map.** A deck.gl 3D map shows the data from city down to parcel as you zoom. Clicking shows age-sex mix, error bars, and county and state comparisons. A risk-model layer estimates expected Alzheimer's cases. It runs in one container on AWS.

**Three design choices**
- **Precompute everything.** Heavy statistics run once in batch, so a click only looks up rows.
- **Files, not a database server.** The data only changes on a rebuild, so Parquet with DuckDB is simpler than Postgres and fast enough.
- **Uncertainty is part of the data.** Every row stores estimate, margin and grade, so the map never shows a number without its uncertainty.

**How you know it works**
"I hid 20% of blocks from the model and checked its predictions against the 2020 Census. Correlation 0.83, against 0.68 for a simple land-area method."

**Scale**
"Each Census region of about 100,000 people is an independent job, so the US splits into about 2,500 parallel jobs, roughly $15 of compute. The real bottleneck is parcel data, because each state publishes it differently."

---

## 11. The fit explained with a small example

**Seed households** are about 1,860 real, anonymized households from the Census survey for the Portland area. Each is a full household record: who lives there, their ages, whether they rent, and so on.

**Targets** are numbers the Census publishes for each block group, for example 412 renter households, 230 people aged 65+, 1,480 people in total. Each block group has 62 of them.

**Reweighting** means deciding how many copies of each survey household to put in a neighborhood, so the totals hit those 62 numbers. It's done once for each of the 61 block groups.

**Why households and people are fitted together.** Some targets count households ("renter households"); others count people ("people aged 65+"). People come in households, so you can't adjust them separately. One copy of a retired couple adds 1 household and 2 people over 65 at the same time. One weight per household has to satisfy both kinds of target.

**Matrix A is a lookup table** of how much one copy of each household adds to each target:

| Target | Retired couple (both 70, own home) | Single renter (age 30) | Family of 4 (renters) |
|---|---|---|---|
| Renter households | 0 | 1 | 1 |
| People 65+ | 2 | 0 | 0 |
| Total people | 2 | 1 | 4 |

With weights of 100 couples, 200 single renters and 50 families:
- **Renter households** = 0×100 + 1×200 + 1×50 = **250**
- **People 65+** = 2×100 + 0 + 0 = **200**
- **Total people** = 2×100 + 1×200 + 4×50 = **600**

Compare with the Census targets, adjust the weights, repeat until close. The real version is a table with 62 rows and about 1,860 columns, solved once per block group.

**In an interview:**
"For each neighborhood, I decide how many copies of each real survey household to use, so the totals match that neighborhood's 62 Census numbers. Some of those numbers count households and some count people, and you can't split a household. So I fit one weight per household that satisfies both kinds of target at once."

---

## 12. The estimation engine as a system component

**Its job:** "Given a sample of real households and published totals for an area, estimate how many of each household type live there."

**Inputs**
- A **sample**: about 1,860 anonymized survey households, shared by every block group.
- **Targets**: 62 published totals for one block group, each with its margin of error.
- A **lookup table**: how much one copy of each household adds to each target.

**Output:** one **weight** per household, meaning how many copies of it live in this block group.

**How it works:** start from the survey's own weights, then adjust them as little as possible until the totals match the targets. Precise targets are matched closely; noisy targets may miss by about their margin of error.

**Design choices**
1. **Replaced the standard algorithm when it failed.** IPF missed by 20–25%; the penalized maximum-entropy fit treats Census numbers as estimates with error, not exact truths.
2. **One unit of work per area.** Each block group is fitted on its own, so the engine is a pure function: same inputs, same weights. Easy to test, re-run and parallelize.
3. **Config-driven.** Targets come from a YAML schema. A new variable adds a row to the lookup table; the engine code doesn't change.
4. **Some totals are hard rules.** Total households and total population must match exactly. Without that rule, small misses added up to a 2.3% city-wide undercount.
5. **Re-run to measure uncertainty.** The engine runs again with Census replicate weights and perturbed targets; the spread becomes the margin of error.

**Where it sits:** `Ingest` → **`Estimation engine`** → `Placement` → `Repeat ×102` → `Estimates table` → `API` → `Map`. It turns area totals into household counts; everything after it puts households on parcels and serves results.

**Scale:** Portland is 61 independent fits in a few seconds on a laptop. Nationally, the same engine runs per PUMA: about 2,487 independent jobs, each under 4 GB, no shared state, about $15 of compute.

**How to say it (about 45 seconds):**
"At the core is an estimation engine. For each neighborhood, it takes a sample of real survey households and the Census totals for that area, and outputs how many of each household type live there. It starts from the survey's own weights and adjusts them as little as possible to match the totals. Precise totals are matched closely, and noisy ones may miss by about their margin of error.

The standard algorithm missed by 20 to 25 percent, so I replaced it with a penalized maximum-entropy fit. Each neighborhood is an independent job with deterministic output, so it's easy to test and runs in parallel. The targets are config-driven, so new variables don't need code changes. I also re-run it with Census replicate weights to get a margin of error on every number."

---

## 13. Penalized maximum entropy in one sentence

Penalized maximum entropy changes the survey weights as little as possible to match the Census totals, and allows each total to miss by about its own margin of error instead of forcing an exact match.

---

## 14. The map: every decision

Each row is a decision and the reason for it. The reason is the part interviewers care about.

### Tech choices

| Decision | Why |
|---|---|
| **deck.gl for the data layers** | It draws on the GPU, so it shows 31,000 parcels in 3D smoothly. Normal web-map layers slow down at that size. |
| **MapLibre for the basemap** | Open source, no API key or usage fees, and deck.gl sits on top of it directly. |
| **Carto Positron basemap (light grey)** | A quiet background keeps attention on the data colours instead of roads and labels. |
| **Plain TypeScript + Vite, no React** | One map with a side panel; a framework adds weight without solving a real problem. Vite gives fast builds; TypeScript catches API shape errors. |

### How data reaches the map

| Decision | Why |
|---|---|
| **Shapes and numbers load separately.** Each level's boundaries download once as simplified GeoJSON with only an ID. Numbers come from `/api/layer` as `id → estimate, error, grade`. | Changing the variable repeats only the small numbers request, not the heavy shapes. |
| **Shapes are cached in the browser** | Zooming back to a level you've seen is instant. |
| **Shapes are simplified per level** (more at city, less at parcel) | Small files with no visible loss at each zoom. |
| **Gzip on API responses** | Smaller downloads, most important for parcel layers. |
| **Requests run in parallel; stale responses are dropped** | Shapes, colour values and height values load together. If you zoom again before a response arrives, the old response can't overwrite the new view. |
| **Colour breaks computed on the server** | The server already holds all the values, so the browser doesn't sort them. |

### Levels and zoom

| Decision | Why |
|---|---|
| **Level changes with zoom:** city (below 11), tract, block group, block, parcel (15.5 and above) | Each zoom shows the level you can read there. |
| **View locked to the Portland area** (`maxBounds`) | The model only covers Portland, so users can't pan to an empty map. |
| **Opens tilted at 45°** | Shows the 3D heights straight away. |
| **Search flies to the right zoom, then opens the detail** | An address takes you to its parcel at a readable zoom, panel already open. |

### 3D and colour

| Decision | Why |
|---|---|
| **Height and colour can show two different variables** (height = population by default) | "How many people" and "what share are 65+" in one view. |
| **Maximum height set per level** (1,200 m city, 120 m parcel) | Parcel towers stay readable and city towers don't fill the screen. |
| **Extrusion can be switched off** | Flat is better for reading colours exactly or comparing neighbours. |
| **Quantile breaks** (20/40/60/80%) | Each colour covers about the same number of areas, so outliers can't push everything else into one colour. |
| **Five-class ramps checked with a palette validator** | Lightness rises steadily so order reads at a glance, steps are visible, and the lightest colour still stands out from the basemap. |
| **4 schemes:** green-blue (default), heat, "vs Portland" (diverging), spectrum | "vs Portland" colours an area blue below the city rate and red above, answering "is this area unusual?" It only appears for shares. Spectrum is kept with a note that it's hard to read for red-green colour blindness. |
| **Areas outside a filter turn grey and flat** | They stay visible for context but drop out of the comparison. |

### Uncertainty on the map

| Decision | Why |
|---|---|
| **Low-confidence areas: show, flag (faded, default) or hide** | The default never hides data, but a shaky number doesn't look as solid as a reliable one. |
| **Tooltip shows `estimate ± margin · confidence`** | Uncertainty is visible on hover, not buried in a panel. |
| **Tooltip labelled "synthetic estimate"** | It's always clear these are modelled numbers. |

### Detail panel

| Decision | Why |
|---|---|
| **Age-sex pyramid** | The standard way demographers read a population's shape. |
| **Bars with error whiskers** | Each share shows its 90% margin on the chart itself. |
| **Comparison table: block group, county, state** | Context answers "is this high?" County and state use published Census numbers, because those areas are larger than the model covers; the table labels synthetic vs published. |
| **Selected area gets a thick outline** | You always see which area the panel describes. |

### Extensibility

| Decision | Why |
|---|---|
| **Controls built from `/api/schema`** | A variable added in YAML appears in the menus with no frontend change. |
| **Data point editor previews live on the map** | The map colours by your draft risk model before you save it. |
| **Export CSV or GeoJSON for the current zoom and filters** | Analysts get exactly what they're looking at. |

### How to say it (about 45 seconds)
"The map was built around three goals: fast, readable at every zoom, and honest about uncertainty.

For speed, I load each level's shapes once and cache them, then fetch only the numbers when you change variables. deck.gl draws all 31,000 parcels on the GPU.

For readability, the level switches with zoom from city down to parcel. Height and colour can show two variables at once. Colours use quantile breaks so outliers don't wash everything out, and a 'vs Portland' scheme answers 'is this area unusual?'

For honesty, every tooltip shows the margin of error, and low-confidence areas are faded by default. The detail panel puts error bars on every share and compares the area with published county and state figures.

The controls are generated from the API schema, so new variables appear without frontend changes."

---

## 15. The backend

DuckDB doesn't query the Parquet files on each request. At startup it loads them into in-memory tables and builds indexes; requests then hit memory.

### The shape

```mermaid
flowchart LR
  B["Browser"] --> F["FastAPI<br/>routes"] --> A["Atlas<br/>query logic"] --> D["DuckDB<br/>in-memory tables"]
  A --> E["Data point engine<br/>risk models"]
```

- **FastAPI** handles HTTP: one route per feature, plus gzip and an optional password (HTTP basic auth).
- **Atlas** is the single read layer. Every query the app needs is a method on it.
- **DuckDB** holds three tables in memory: estimates, areas and the search index.

### Startup
1. Load the Parquet files into DuckDB: about 1.3 million estimate rows, the area list and the address search index.
2. Build two indexes, one by area and one by variable, matching the two ways the app looks data up.
3. Load the schema (YAML) and any saved risk models.

After that the service is read-only until the next rebuild.

### Endpoints

| Route | Returns |
|---|---|
| `/api/schema` | Variables, levels and zoom ranges. The frontend builds its menus from this. |
| `/api/layer` | One value per area for the map colours: estimate, error, confidence grade. |
| `/api/areas/{level}/{id}` | Everything for one area's detail panel. |
| `/geo/{level}.geojson` | Simplified shapes, fetched once per level. |
| `/api/search` | Address and area search. |
| `/api/export` | CSV or GeoJSON of the current view. |
| `/api/datapoints/*` | Preview, save or delete a risk model. |
| `/healthz` | Health check for AWS. |

### Five decisions
1. **Precompute, then look up.** The API never computes estimates; it filters and returns rows. Simple and fast (about 20–40 ms).
2. **DuckDB in memory instead of Postgres.** The data is read-only and small (1.3 million rows). An embedded engine means no database server to run, pay for or connect to, and it's fast at grouped queries.
3. **One long table instead of one column per variable.** Each row is *area · variable · category → estimate, error, grade*. A new variable is just new rows; the API, filters and exports handle it with no code change.
4. **Speed fixes where it mattered:**
   - **Custom JSON encoding.** FastAPI's default encoder took about 40 ms on a 17,000-parcel layer; plain `json.dumps` takes a few.
   - **Gzip level 4 instead of 9.** A parcel layer compresses in 8 ms instead of 73, for output about 8% larger.
   - **One DuckDB cursor per query**, so parallel requests don't collide.
5. **Risk models computed live but cheaply.** Person counts per group are precomputed, so a new model is a quick weighted sum. Results are cached; saved models go to S3 in production.

### How to say it (about 30 seconds)
"The backend is a FastAPI service over DuckDB. At startup it loads the precomputed results, about 1.3 million rows, into memory and indexes them. Every request is a filtered lookup, so it answers in about 20 milliseconds with no database server. All queries live in one read layer, and the data sits in one long table, so new variables need no code changes. The only live computation is the risk models, which are cheap weighted sums over precomputed counts. It runs as one container on AWS."

---

## 16. Corrections to earlier drafts

| Earlier claim | Correct |
|---|---|
| 103 runs | 102 runs: 1 main, 20 placement draws, 80 replicates, 1 validation |
| 29 tests | 38 tests, all passing |
| "Comes with a Dockerfile" | Deployed on AWS ECS Fargate |
| Health variables "ready to extend" | Alzheimer's dementia data point (Dhana 2023) is built; users can define their own models |
| DuckDB queries Parquet directly on each request | DuckDB loads Parquet into in-memory tables at startup and indexes them |
| Cause of the ±10,000 margin unknown | Replicate runs were perturbing the exact household and group-quarters totals; holding them fixed gave ±506 |
