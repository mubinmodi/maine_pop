/*
 * The CHAP model from Dhana et al. 2023 (Table 1), plus the places from Tables 2 and 3.
 * Classic script (not a module) so lessons work when opened straight from disk.
 * Exposes window.CHAP.
 */
(function () {
  // Table 1: generalized additive quasibinomial model, likelihood score ~ demographics.
  // Intercept is from the table note. Education is per 1 SD (3.5 years).
  var COEF = {
    intercept: -3.455,
    age: [0, 0.577, 1.126, 1.8, 2.693], // 65-69, 70-74, 75-79, 80-84, 85+
    women: 0.123,
    black: 0.915,
    hispanic: 0.548,
    educationPerSD: -0.398
  };

  var AGE_BANDS = ["65–69", "70–74", "75–79", "80–84", "85+"];

  // Odds ratios with 95% CI, exactly as printed in Table 1.
  var TABLE1 = [
    { group: "Age", label: "70–74 vs 65–69", or: 1.78, lo: 1.64, hi: 1.93 },
    { group: "Age", label: "75–79 vs 65–69", or: 3.08, lo: 2.85, hi: 3.33 },
    { group: "Age", label: "80–84 vs 65–69", or: 6.05, lo: 5.59, hi: 6.55 },
    { group: "Age", label: "85+ vs 65–69", or: 14.78, lo: 13.63, hi: 16.04 },
    { group: "Sex", label: "Women vs men", or: 1.13, lo: 1.08, hi: 1.18 },
    { group: "Race/ethnicity", label: "Black vs White", or: 2.5, lo: 2.37, hi: 2.63 },
    { group: "Race/ethnicity", label: "Hispanic vs White", or: 1.73, lo: 1.4, hi: 2.13 },
    { group: "Education", label: "+1 SD (3.5 yrs) schooling", or: 0.67, lo: 0.66, hi: 0.69 }
  ];

  // US 2020 Census counts for ages 65-84 (Census brief C2020BR-07, Table 1).
  // Used only for the *shape* of the 65-84 age distribution; the 85+ share is a slider.
  var US_AGE_65_84 = [18288727, 14823238, 9955322, 6388779];

  function invLogit(x) { return 1 / (1 + Math.exp(-x)); }

  /*
   * Prevalence for a population described by its marginals:
   *   p85      share of the 65+ population aged 85+
   *   women    share who are women
   *   black    share who are Black
   *   hispanic share who are Hispanic (everyone else is treated as White, as in the paper)
   * Assumes the four traits are independent (the paper used the real joint cell counts),
   * and holds education at the CHAP mean.
   * opts (optional), for "what if" checks:
   *   hispanicOR  replace the Hispanic odds ratio (Table 1 CI is 1.40 to 2.13)
   *   eduYears    the population's real average schooling; shifts everyone's log-odds by
   *               educationPerSD × (eduYears − 12) / 3.5, relative to the paper's 12-year assumption
   */
  function prevalence(pop, opts) {
    opts = opts || {};
    var hispBeta = opts.hispanicOR ? Math.log(opts.hispanicOR) : COEF.hispanic;
    var eduShift = opts.eduYears != null ? COEF.educationPerSD * (opts.eduYears - 12) / 3.5 : 0;
    var total65to84 = US_AGE_65_84.reduce(function (a, b) { return a + b; }, 0);
    var ageShares = US_AGE_65_84.map(function (n) { return (1 - pop.p85) * n / total65to84; });
    ageShares.push(pop.p85);

    var sexes = [[0, 1 - pop.women], [COEF.women, pop.women]];
    var races = [[0, 1 - pop.black - pop.hispanic], [COEF.black, pop.black], [hispBeta, pop.hispanic]];

    var byAge = ageShares.map(function (share, i) {
      var cases = 0;
      sexes.forEach(function (s) {
        races.forEach(function (r) {
          cases += share * s[1] * r[1] * invLogit(COEF.intercept + COEF.age[i] + s[0] + r[0] + eduShift);
        });
      });
      return { band: AGE_BANDS[i], peopleShare: share, cases: cases, risk: cases / share };
    });

    var prev = byAge.reduce(function (a, b) { return a + b.cases; }, 0);
    byAge.forEach(function (b) { b.caseShare = b.cases / prev; });
    return { prev: prev, byAge: byAge };
  }

  // One cell: the modelled probability for a single kind of person.
  function cellRisk(ageIndex, isWoman, race) {
    var r = race === "black" ? COEF.black : race === "hispanic" ? COEF.hispanic : 0;
    return invLogit(COEF.intercept + COEF.age[ageIndex] + (isWoman ? COEF.women : 0) + r);
  }

  // Every row of Tables 2 and 3. Demographics are shares of the 65+ population.
  // pop65 and cases are in thousands. lists: which top-10 list(s) the row appears in
  // ("rate" = highest prevalence, "count" = most people with AD).
  function P(name, kind, lists, pop65, paper, lo, hi, cases, p85, women, black, hispanic) {
    return { name: name, kind: kind, lists: lists, pop65: pop65, paper: paper, lo: lo, hi: hi, cases: cases,
      p85: p85 / 100, women: women / 100, black: black / 100, hispanic: hispanic / 100 };
  }
  var PLACES = [
    P("Maryland", "state", ["rate"], 987.4, 12.9, 12.2, 13.5, 127.2, 12.2, 56.7, 25.4, 3.7),
    P("New York", "state", ["rate", "count"], 3369.6, 12.7, 11.9, 13.4, 426.5, 13.7, 56.7, 12.3, 11.7),
    P("Mississippi", "state", ["rate"], 500.0, 12.5, 11.9, 13.1, 62.5, 10.7, 56.4, 27.9, 1.2),
    P("Florida", "state", ["rate", "count"], 4638.1, 12.5, 11.6, 13.4, 579.9, 12.9, 54.9, 9.1, 15.7),
    P("Louisiana", "state", ["rate"], 763.8, 12.4, 11.8, 13.0, 94.7, 10.9, 56.0, 25.3, 2.8),
    P("New Jersey", "state", ["rate"], 1510.0, 12.3, 11.5, 13.0, 185.3, 13.3, 56.6, 10.3, 10.9),
    P("California", "state", ["rate", "count"], 5976.2, 12.0, 11.1, 13.0, 719.7, 12.7, 55.4, 5.4, 21.1),
    P("Illinois", "state", ["rate", "count"], 2089.2, 12.0, 11.3, 12.7, 250.6, 12.8, 56.1, 11.8, 7.4),
    P("Georgia", "state", ["rate", "count"], 1574.7, 12.0, 11.4, 12.6, 188.3, 9.9, 56.4, 24.5, 3.1),
    P("Connecticut", "state", ["rate"], 646.0, 11.9, 11.2, 12.6, 76.8, 14.0, 56.1, 7.1, 6.7),
    P("Texas", "state", ["count"], 3873.7, 11.9, 10.9, 12.8, 459.3, 10.7, 55.2, 9.6, 23.7),
    P("Pennsylvania", "state", ["count"], 2447.7, 11.5, 10.9, 12.1, 282.1, 13.4, 55.9, 7.4, 2.6),
    P("North Carolina", "state", ["count"], 1814.5, 11.6, 11.0, 12.2, 210.5, 10.7, 56.2, 17.4, 2.4),
    P("Ohio", "state", ["count"], 2097.6, 11.3, 10.7, 11.8, 236.2, 12.2, 55.8, 9.3, 1.4),
    P("Michigan", "state", ["count"], 1812.4, 11.2, 10.6, 11.8, 202.8, 11.7, 55.1, 10.4, 1.9),

    P("Miami-Dade, FL", "county", ["rate", "count"], 459.9, 16.6, 14.6, 18.7, 76.6, 14.1, 58.4, 12.8, 70.4),
    P("Baltimore city, MD", "county", ["rate"], 87.8, 16.6, 15.9, 17.3, 14.6, 12.0, 59.6, 64.9, 1.8),
    P("Bronx, NY", "county", ["rate"], 192.6, 16.6, 15.1, 18.1, 31.9, 14.0, 60.3, 30.1, 46.9),
    P("Prince George's, MD", "county", ["rate"], 129.9, 16.1, 15.3, 16.8, 20.8, 9.8, 58.7, 68.4, 6.0),
    P("Hinds, MS", "county", ["rate"], 35.3, 15.5, 14.8, 16.1, 5.5, 11.4, 58.5, 59.7, 0.3),
    P("Orleans Parish, LA", "county", ["rate"], 63.2, 15.4, 14.7, 16.1, 9.7, 10.7, 56.9, 59.3, 3.4),
    P("Dougherty, GA", "county", ["rate"], 14.7, 15.3, 14.7, 16.0, 2.3, 11.7, 58.4, 55.9, 1.1),
    P("Orangeburg, SC", "county", ["rate"], 18.0, 15.2, 14.5, 15.8, 2.7, 10.8, 57.0, 52.9, 0.9),
    P("Imperial, CA", "county", ["rate"], 24.5, 15.0, 13.1, 17.0, 3.7, 13.4, 55.2, 1.5, 74.7),
    P("El Paso, TX", "county", ["rate"], 107.9, 15.0, 13.0, 17.1, 16.2, 12.6, 57.2, 2.2, 78.6),
    P("Los Angeles, CA", "county", ["count"], 1444.5, 13.2, 12.1, 14.3, 190.3, 13.4, 56.4, 8.8, 30.8),
    P("Cook, IL", "county", ["count"], 792.1, 13.6, 12.8, 14.4, 107.6, 13.1, 57.5, 23.4, 13.1),
    P("Maricopa, AZ", "county", ["count"], 729.8, 11.1, 10.4, 11.8, 81.0, 11.5, 54.9, 3.5, 12.0),
    P("Harris, TX", "county", ["count"], 532.1, 12.2, 11.2, 13.1, 64.8, 9.9, 55.5, 18.0, 24.3),
    P("San Diego, CA", "county", ["count"], 496.4, 11.8, 10.9, 12.6, 58.4, 13.0, 55.3, 3.7, 18.1),
    P("Orange, CA", "county", ["count"], 497.7, 11.6, 10.8, 12.4, 57.8, 13.1, 55.5, 1.4, 16.0),
    P("Kings, NY", "county", ["count"], 376.4, 15.0, 14.1, 15.9, 56.5, 13.7, 58.9, 33.4, 14.9),
    P("Queens, NY", "county", ["count"], 377.3, 13.7, 12.8, 14.6, 51.7, 13.7, 57.3, 18.0, 19.6),
    P("Palm Beach, FL", "county", ["count"], 374.6, 13.8, 13.0, 14.6, 51.6, 17.4, 55.6, 9.3, 10.7)
  ];

  window.CHAP = {
    COEF: COEF, AGE_BANDS: AGE_BANDS, TABLE1: TABLE1, US_AGE_65_84: US_AGE_65_84, PLACES: PLACES,
    invLogit: invLogit, prevalence: prevalence, cellRisk: cellRisk
  };
})();
