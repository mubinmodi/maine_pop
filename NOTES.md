# Notes

## User preferences
- Wants visualizations. **No quizzes** (stated in the first request). Use explorables, sliders and "predict, then reveal by moving a slider" instead of graded questions.
- Comfortable with the statistics (logistic regression, ORs, CIs). Don't explain what an odds ratio is.
- Goal is general understanding, not presenting or reproducing.

## Course plan (draft, revise as we go)
1. **From one Chicago cohort to every county**: the pipeline and the Table 1 model. Explorable calculator. *(written: lessons/0001)*
2. **Reading the maps**: prevalence vs number of people; why Maryland tops one list and California the other; the county map (Figures 1 and 2, Tables 2 and 3).
3. **What could make the numbers wrong**: one cohort for the whole country, no lifestyle or cardiovascular factors, Asian and AIAN assumed equal to White, n = 132 Hispanic, education fixed at 12 years.
4. **Where this fits**: claims vs surveys vs model-based estimates; how the Alzheimer's Association used these numbers.

## One-page guide
- The user asked for "everything in 1 page", so `dhana-2023-in-one-page.html` covers all four planned lessons in a single scroll. Future lessons should go deeper than it, not repeat it.

## Working notes
- Hispanic OR CI (1.40–2.13) alone reproduces most of the wide CIs for Hispanic-majority counties (Miami-Dade, El Paso, Imperial). Black-majority counties barely move.
- Mayeda 2016 incidence per 1,000 person-years: African American 26.6, AIAN 22.2, Latino 19.6, Pacific Islander 19.6, White 19.3, Asian American 15.2 (verified via the Kaiser Permanente Division of Research page).
- Verified: Table 1 coefficients, with the US 2020 age shape for ages 65 to 84 (Census brief C2020BR-07) and independent marginals, reproduce Tables 2 and 3 to within about 0.7 points. The calculator in assets/chap-model.js relies on this.
- Education is held at the CHAP mean (z = 0). The paper used 12 years for everyone, a logit shift of only about +0.03.
- The likelihood score came from 2,794 CHAP participants who had clinical evaluations (Rajan 2020, Neurology).
- No LibKey connector in this session; citations use DOIs directly.
