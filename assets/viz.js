/*
 * Small SVG chart helpers shared by the lessons. Classic script; exposes window.Viz.
 * Every chart redraws to its container's width, and colors come from course.css tokens.
 */
(function () {
  var NS = "http://www.w3.org/2000/svg";

  function el(name, attrs, parent) {
    var node = document.createElementNS(NS, name);
    for (var k in attrs) node.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(node);
    return node;
  }
  function text(parent, x, y, str, attrs) {
    var t = el("text", Object.assign({ x: x, y: y, fill: "var(--ink-2)", "font-size": 12 }, attrs || {}), parent);
    t.textContent = str;
    return t;
  }
  function pct(x, digits) { return (x * 100).toFixed(digits == null ? 1 : digits) + "%"; }

  // ---------- tooltip ----------
  var tipNode;
  function tip() {
    if (!tipNode) {
      tipNode = document.createElement("div");
      tipNode.className = "tip";
      tipNode.setAttribute("role", "status");
      document.body.appendChild(tipNode);
    }
    return tipNode;
  }
  function hover(target, html) {
    target.style.cursor = "default";
    target.setAttribute("tabindex", "0");
    function show(e) {
      var t = tip();
      t.innerHTML = typeof html === "function" ? html() : html;
      var r = target.getBoundingClientRect();
      var x = e && e.clientX != null ? e.clientX : r.left + r.width / 2;
      var y = e && e.clientY != null ? e.clientY : r.top;
      t.style.left = Math.min(x + 12, window.innerWidth - 270) + "px";
      t.style.top = (y + 14) + "px";
      t.classList.add("on");
    }
    function hide() { tip().classList.remove("on"); }
    target.addEventListener("mousemove", show);
    target.addEventListener("focus", show);
    target.addEventListener("mouseleave", hide);
    target.addEventListener("blur", hide);
  }

  // Redraw on resize without piling up listeners.
  function responsive(container, draw) {
    var last = 0;
    function run() {
      var w = container.clientWidth;
      if (w === last) return;
      last = w;
      container.innerHTML = "";
      draw(w);
    }
    run();
    window.addEventListener("resize", run);
    return function redraw() { last = 0; run(); };
  }

  // ---------- forest plot (log x axis) ----------
  function forestPlot(container, rows, opts) {
    opts = opts || {};
    return responsive(container, function (W) {
      var narrow = W < 520;
      var left = narrow ? 150 : 200, right = 56, top = 10, rowH = 30;
      var groups = [];
      rows.forEach(function (r) { if (groups.indexOf(r.group) < 0) groups.push(r.group); });
      var H = top + rows.length * rowH + groups.length * 18 + 34;
      var svg = el("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": opts.label || "Forest plot of odds ratios" }, container);
      var lo = 0.5, hi = 20;
      var x = function (v) { return left + (Math.log(v) - Math.log(lo)) / (Math.log(hi) - Math.log(lo)) * (W - left - right); };
      var plotBottom = H - 28;

      [0.5, 1, 2, 5, 10, 20].forEach(function (t) {
        el("line", { x1: x(t), x2: x(t), y1: top, y2: plotBottom, stroke: t === 1 ? "var(--axis)" : "var(--grid)", "stroke-width": 1 }, svg);
        text(svg, x(t), plotBottom + 16, String(t), { "text-anchor": "middle", fill: "var(--muted)", "font-size": 11, "font-variant-numeric": "tabular-nums" });
      });

      var y = top;
      groups.forEach(function (g) {
        text(svg, 0, y + 12, g.toUpperCase(), { fill: "var(--muted)", "font-size": 10.5, "font-weight": 600, "letter-spacing": ".06em" });
        y += 18;
        rows.filter(function (r) { return r.group === g; }).forEach(function (r) {
          var cy = y + rowH / 2;
          text(svg, 10, cy + 4, r.label, { fill: "var(--ink)", "font-size": narrow ? 12 : 13 });
          el("line", { x1: x(r.lo), x2: x(r.hi), y1: cy, y2: cy, stroke: "var(--series-1)", "stroke-width": 2, "stroke-linecap": "round" }, svg);
          el("circle", { cx: x(r.or), cy: cy, r: 5, fill: "var(--series-1)", stroke: "var(--surface)", "stroke-width": 2 }, svg);
          text(svg, W - right + 8, cy + 4, r.or.toFixed(2), { fill: "var(--ink)", "font-size": 12, "font-variant-numeric": "tabular-nums" });
          var hit = el("rect", { x: 0, y: y, width: W, height: rowH, fill: "transparent" }, svg);
          hover(hit, "<strong>" + r.label + "</strong><br>OR " + r.or + " (95% CI " + r.lo + "–" + r.hi + ")");
          y += rowH;
        });
      });
      text(svg, x(lo), H - 0, opts.axisLabel || "Odds ratio (log scale)", { fill: "var(--muted)", "font-size": 11 });
    });
  }

  // ---------- two 100% stacked bars: share of people vs share of cases ----------
  var AGE_VARS = ["var(--age-1)", "var(--age-2)", "var(--age-3)", "var(--age-4)", "var(--age-5)"];
  var AGE_INK = ["var(--age-ink-1)", "var(--age-ink-2)", "var(--age-ink-3)", "var(--age-ink-4)", "var(--age-ink-5)"];

  function shareBars(container, getResult) {
    return responsive(container, function (W) {
      var res = getResult();
      var left = W < 520 ? 0 : 150, labelTop = W < 520 ? 16 : 0;
      var barH = 24, gap = 2, rowGap = W < 520 ? 22 : 18;
      var H = 2 * (barH + labelTop) + rowGap;
      var svg = el("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "Share of people and share of AD cases by age band" }, container);
      var rows = [
        { label: "Share of people 65+", key: "peopleShare" },
        { label: "Share of people with AD", key: "caseShare" }
      ];
      rows.forEach(function (row, ri) {
        var y = ri * (barH + labelTop + rowGap) + labelTop;
        text(svg, 0, left ? y + 16 : y - 5, row.label, { fill: "var(--ink)", "font-size": 13 });
        var avail = W - left - gap * 4, x = left;
        res.byAge.forEach(function (b, i) {
          var w = Math.max(0, b[row.key] * avail);
          var isFirst = i === 0, isLast = i === 4;
          var rect = el("rect", { x: x, y: y, width: w, height: barH, fill: AGE_VARS[i], rx: (isFirst || isLast) ? 4 : 0 }, svg);
          if (w > 40) text(svg, x + w / 2, y + 16, pct(b[row.key], 0), { "text-anchor": "middle", fill: AGE_INK[i], "font-size": 12, "font-weight": 600 });
          hover(rect, "<strong>Age " + b.band + "</strong><br>" + pct(b.peopleShare) + " of people 65+<br>" + pct(b.caseShare) + " of people with AD<br>Risk in this band: " + pct(b.risk));
          x += w + gap;
        });
      });
    });
  }

  // ---------- dumbbell: paper estimate (with CI) vs our rebuild ----------
  function dumbbell(container, places, modelFor) {
    return responsive(container, function (W) {
      var narrow = W < 520;
      var left = narrow ? 118 : 150, right = 12, top = 6, rowH = 26, sectionGap = 22;
      var kinds = ["state", "county"];
      var H = top + places.length * rowH + kinds.length * sectionGap + 30;
      var svg = el("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": "Paper estimate versus rebuilt estimate for each place" }, container);
      var lo = 0.09, hi = 0.19;
      var x = function (v) { return left + (v - lo) / (hi - lo) * (W - left - right); };
      var plotBottom = H - 24;
      for (var t = 0.10; t <= 0.181; t += 0.02) {
        el("line", { x1: x(t), x2: x(t), y1: top, y2: plotBottom, stroke: "var(--grid)", "stroke-width": 1 }, svg);
        text(svg, x(t), plotBottom + 16, Math.round(t * 100) + "%", { "text-anchor": "middle", fill: "var(--muted)", "font-size": 11 });
      }
      var y = top;
      kinds.forEach(function (k) {
        text(svg, 0, y + 14, k === "state" ? "STATES" : "COUNTIES", { fill: "var(--muted)", "font-size": 10.5, "font-weight": 600, "letter-spacing": ".06em" });
        y += sectionGap;
        places.filter(function (p) { return p.kind === k; }).forEach(function (p) {
          var cy = y + rowH / 2, m = modelFor(p);
          text(svg, 0, cy + 4, p.name, { fill: "var(--ink)", "font-size": narrow ? 11.5 : 13 });
          el("line", { x1: x(p.lo / 100), x2: x(p.hi / 100), y1: cy, y2: cy, stroke: "var(--series-1)", "stroke-width": 2, "stroke-opacity": 0.35, "stroke-linecap": "round" }, svg);
          el("line", { x1: x(m), x2: x(p.paper / 100), y1: cy, y2: cy, stroke: "var(--axis)", "stroke-width": 2 }, svg);
          el("circle", { cx: x(p.paper / 100), cy: cy, r: 5, fill: "var(--series-1)", stroke: "var(--surface)", "stroke-width": 2 }, svg);
          el("circle", { cx: x(m), cy: cy, r: 5, fill: "var(--series-2)", stroke: "var(--surface)", "stroke-width": 2 }, svg);
          var hit = el("rect", { x: 0, y: y, width: W, height: rowH, fill: "transparent" }, svg);
          hover(hit, "<strong>" + p.name + "</strong><br>Paper: " + p.paper.toFixed(1) + "% (95% CI " + p.lo + "–" + p.hi + ")<br>Our rebuild: " + pct(m) + "<br>Gap: " + ((m * 100) - p.paper).toFixed(1) + " points");
          y += rowH;
        });
      });
    });
  }

  // ---------- scatter: 65+ population (log x) vs prevalence, with lines of equal case counts ----------
  // groups: [{ key, label, color }] in fixed slot order; groupOf(p) returns a key.
  // labelled: names to direct-label. isoCounts: case counts (thousands) to draw as curves.
  function scatter(container, places, o) {
    return responsive(container, function (W) {
      var narrow = W < 520;
      var left = 40, right = 14, top = 12, bottom = 40, H = narrow ? 340 : 400;
      var svg = el("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": o.label }, container);
      var x = function (v) { return left + (Math.log10(v) - Math.log10(o.xMin)) / (Math.log10(o.xMax) - Math.log10(o.xMin)) * (W - left - right); };
      var y = function (v) { return top + (o.yMax - v) / (o.yMax - o.yMin) * (H - top - bottom); };
      // grid
      o.xTicks.forEach(function (t) {
        el("line", { x1: x(t), x2: x(t), y1: top, y2: H - bottom, stroke: "var(--grid)" }, svg);
        text(svg, x(t), H - bottom + 16, t >= 1000 ? (t / 1000) + "M" : t + "K", { "text-anchor": "middle", fill: "var(--muted)", "font-size": 11 });
      });
      for (var t = o.yMin; t <= o.yMax + 1e-9; t += o.yStep) {
        el("line", { x1: left, x2: W - right, y1: y(t), y2: y(t), stroke: "var(--grid)" }, svg);
        text(svg, left - 6, y(t) + 4, t + "%", { "text-anchor": "end", fill: "var(--muted)", "font-size": 11 });
      }
      text(svg, W - right, H - 4, o.xLabel, { "text-anchor": "end", fill: "var(--muted)", "font-size": 11 });
      // iso-count curves: prevalence = cases / pop
      var clip = "clip" + Math.random().toString(36).slice(2);
      var cp = el("clipPath", { id: clip }, el("defs", {}, svg));
      el("rect", { x: left, y: top, width: W - left - right, height: H - top - bottom }, cp);
      o.isoCounts.forEach(function (c) {
        var d = "", n = 60;
        for (var i = 0; i <= n; i++) {
          var pop = Math.pow(10, Math.log10(o.xMin) + i / n * (Math.log10(o.xMax) - Math.log10(o.xMin)));
          d += (i ? "L" : "M") + x(pop).toFixed(1) + "," + y(c / pop * 100).toFixed(1);
        }
        el("path", { d: d, fill: "none", stroke: "var(--axis)", "stroke-width": 1, "clip-path": "url(#" + clip + ")" }, svg);
        var popAtTop = c / (o.yMax - o.yStep * 0.3) * 100;
        if (popAtTop > o.xMin && popAtTop < o.xMax) text(svg, x(popAtTop) + 4, y(o.yMax - o.yStep * 0.3) + 4, (c >= 1000 ? c / 1000 + "M" : c + "K") + (narrow ? "" : " people with AD"), { fill: "var(--muted)", "font-size": 10.5 });
      });
      // points
      places.forEach(function (p) {
        var g = o.groups.filter(function (g) { return g.key === o.groupOf(p); })[0];
        var cx = x(p.pop65), cy = y(p.paper);
        el("circle", { cx: cx, cy: cy, r: 5.5, fill: g.color, stroke: "var(--surface)", "stroke-width": 2 }, svg);
        if (o.labelled.indexOf(p.name) >= 0) {
          var anchorEnd = cx > W * 0.72;
          text(svg, cx + (anchorEnd ? -9 : 9), cy + 4, p.name.replace(/,.*$/, ""), { fill: "var(--ink)", "font-size": 11.5, "text-anchor": anchorEnd ? "end" : "start" });
        }
        var hit = el("circle", { cx: cx, cy: cy, r: 11, fill: "transparent" }, svg);
        hover(hit, "<strong>" + p.name + "</strong><br>Prevalence " + p.paper.toFixed(1) + "%<br>People 65+: " + Math.round(p.pop65).toLocaleString() + "K<br>People with AD: " + p.cases.toLocaleString() + "K<br><span style='color:var(--ink-2)'>" + g.label + "</span>");
      });
    });
  }

  // ---------- one stacked 100% bar per row (e.g. race/ethnicity mix) ----------
  // segs: [{ key, label, color, ink }]; rows: [{ name, values: {key: share}, note }]
  function stackRows(container, rows, segs, o) {
    o = o || {};
    return responsive(container, function (W) {
      var narrow = W < 520;
      var left = narrow ? 112 : 150, noteW = o.noteLabel ? 54 : 0, rowH = 26, barH = 18, gap = 2, top = o.noteLabel ? 18 : 0;
      var H = top + rows.length * rowH;
      var svg = el("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": o.label || "" }, container);
      if (o.noteLabel) text(svg, W, 12, o.noteLabel, { "text-anchor": "end", fill: "var(--muted)", "font-size": 11 });
      rows.forEach(function (r, i) {
        var yy = top + i * rowH + (rowH - barH) / 2;
        text(svg, 0, yy + 13, r.name, { fill: "var(--ink)", "font-size": narrow ? 11.5 : 13 });
        var avail = W - left - noteW - gap * (segs.length - 1), xx = left;
        segs.forEach(function (s, si) {
          var v = r.values[s.key], w = Math.max(0, v * avail);
          var rect = el("rect", { x: xx, y: yy, width: w, height: barH, fill: s.color, rx: (si === 0 || si === segs.length - 1) ? 4 : 0 }, svg);
          if (w > 36) text(svg, xx + 6, yy + 13, Math.round(v * 100) + "%", { fill: s.ink, "font-size": 11, "font-weight": 600 });
          hover(rect, "<strong>" + r.name + "</strong><br>" + s.label + ": " + (v * 100).toFixed(1) + "%");
          xx += w + gap;
        });
        if (o.noteLabel) text(svg, W, yy + 13, r.note, { "text-anchor": "end", fill: "var(--ink)", "font-size": 12, "font-variant-numeric": "tabular-nums" });
      });
    });
  }

  // ---------- interval rows: a wide pale band (e.g. paper CI) plus a thin line (e.g. a sensitivity range) ----------
  // rows: [{ name, band:[lo,hi], line:[lo,hi], dot, tip }] in percent
  function intervalRows(container, rows, o) {
    return responsive(container, function (W) {
      var narrow = W < 520;
      var left = narrow ? 112 : 150, right = 12, rowH = 26, top = 4;
      var H = top + rows.length * rowH + 26;
      var svg = el("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": o.label }, container);
      var x = function (v) { return left + (v - o.min) / (o.max - o.min) * (W - left - right); };
      for (var t = o.min; t <= o.max + 1e-9; t += o.step) {
        el("line", { x1: x(t), x2: x(t), y1: top, y2: H - 22, stroke: "var(--grid)" }, svg);
        text(svg, x(t), H - 6, t + "%", { "text-anchor": "middle", fill: "var(--muted)", "font-size": 11 });
      }
      rows.forEach(function (r, i) {
        var cy = top + i * rowH + rowH / 2;
        text(svg, 0, cy + 4, r.name, { fill: "var(--ink)", "font-size": narrow ? 11.5 : 13 });
        el("rect", { x: x(r.band[0]), y: cy - 7, width: x(r.band[1]) - x(r.band[0]), height: 14, rx: 4, fill: "var(--series-1)", "fill-opacity": 0.22 }, svg);
        el("line", { x1: x(r.line[0]), x2: x(r.line[1]), y1: cy, y2: cy, stroke: "var(--series-2)", "stroke-width": 2, "stroke-linecap": "round" }, svg);
        el("circle", { cx: x(r.dot), cy: cy, r: 4.5, fill: "var(--series-1)", stroke: "var(--surface)", "stroke-width": 2 }, svg);
        var hit = el("rect", { x: 0, y: cy - rowH / 2, width: W, height: rowH, fill: "transparent" }, svg);
        hover(hit, r.tip);
      });
    });
  }

  // ---------- a single line, value vs x, with a reference marker and a live marker ----------
  function lineChart(container, o) {
    return responsive(container, function (W) {
      var left = 40, right = 16, top = 12, bottom = 42, H = 228;
      var svg = el("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": o.label }, container);
      var pts = o.points(), cur = o.current();
      var x = function (v) { return left + (v - o.xMin) / (o.xMax - o.xMin) * (W - left - right); };
      var y = function (v) { return top + (o.yMax - v) / (o.yMax - o.yMin) * (H - top - bottom); };
      for (var t = o.yMin; t <= o.yMax + 1e-9; t += o.yStep) {
        el("line", { x1: left, x2: W - right, y1: y(t), y2: y(t), stroke: "var(--grid)" }, svg);
        text(svg, left - 6, y(t) + 4, t + "%", { "text-anchor": "end", fill: "var(--muted)", "font-size": 11 });
      }
      for (var s = o.xMin; s <= o.xMax; s += 1) text(svg, x(s), H - bottom + 16, String(s), { "text-anchor": "middle", fill: "var(--muted)", "font-size": 11 });
      text(svg, W - right, H - 4, o.xLabel, { "text-anchor": "end", fill: "var(--muted)", "font-size": 11 });
      el("line", { x1: x(o.refX), x2: x(o.refX), y1: top, y2: H - bottom, stroke: "var(--axis)" }, svg);
      text(svg, x(o.refX) + 5, top + 10, o.refLabel, { fill: "var(--ink-2)", "font-size": 11 });
      el("path", { d: pts.map(function (p, i) { return (i ? "L" : "M") + x(p[0]).toFixed(1) + "," + y(p[1]).toFixed(1); }).join(""), fill: "none", stroke: "var(--series-1)", "stroke-width": 2, "stroke-linejoin": "round", "stroke-linecap": "round" }, svg);
      el("circle", { cx: x(cur[0]), cy: y(cur[1]), r: 6, fill: "var(--series-1)", stroke: "var(--surface)", "stroke-width": 2 }, svg);
      text(svg, x(cur[0]) + (x(cur[0]) > W * 0.75 ? -10 : 10), y(cur[1]) - 8, cur[1].toFixed(1) + "%", { fill: "var(--ink)", "font-size": 12, "font-weight": 600, "text-anchor": x(cur[0]) > W * 0.75 ? "end" : "start" });
    });
  }

  // ---------- simple horizontal bars, value at the tip, optional reference line ----------
  // rows: [{ name, value, color, tip }]
  function barRows(container, rows, o) {
    return responsive(container, function (W) {
      var narrow = W < 520;
      var left = narrow ? 120 : 170, right = 44, rowH = 28, barH = 16, top = o.refLabel ? 18 : 2;
      var H = top + rows.length * rowH;
      var svg = el("svg", { width: W, height: H, viewBox: "0 0 " + W + " " + H, role: "img", "aria-label": o.label }, container);
      var x = function (v) { return left + v / o.max * (W - left - right); };
      // reference line first, so bars and labels sit on top of it
      if (o.ref != null) {
        el("line", { x1: x(o.ref), x2: x(o.ref), y1: top - 4, y2: H, stroke: "var(--ink-2)", "stroke-width": 1 }, svg);
        text(svg, x(o.ref), 11, o.refLabel, { "text-anchor": "middle", fill: "var(--ink-2)", "font-size": 11 });
      }
      rows.forEach(function (r, i) {
        var yy = top + i * rowH + (rowH - barH) / 2;
        text(svg, 0, yy + 12, r.name, { fill: "var(--ink)", "font-size": narrow ? 11.5 : 13 });
        var w = x(r.value) - left;
        // square at the baseline, 4px rounded at the data end
        el("path", { d: "M" + left + "," + yy + "h" + (w - 4) + "a4,4 0 0 1 4,4v" + (barH - 8) + "a4,4 0 0 1 -4,4h" + (-(w - 4)) + "z", fill: r.color }, svg);
        text(svg, x(r.value) + 6, yy + 12, o.format(r.value), { fill: "var(--ink)", "font-size": 12, "font-variant-numeric": "tabular-nums", stroke: "var(--surface)", "stroke-width": 4, "paint-order": "stroke" });
        var hit = el("rect", { x: 0, y: top + i * rowH, width: W, height: rowH, fill: "transparent" }, svg);
        if (r.tip) hover(hit, r.tip);
      });
    });
  }

  window.Viz = { el: el, text: text, pct: pct, hover: hover, responsive: responsive, forestPlot: forestPlot, shareBars: shareBars, dumbbell: dumbbell, scatter: scatter, stackRows: stackRows, intervalRows: intervalRows, lineChart: lineChart, barRows: barRows };
})();
