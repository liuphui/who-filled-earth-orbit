const S = window.SATS;
const A = S.s;
const N = A.t0.length;
const Y0 = 1957;
const LAST_M = S.meta.lastMonth;
const LAST_Y = Y0 + Math.floor(LAST_M / 12);
const R_EARTH = 6371;
const ALT0 = 150, ALT1 = 45000;     // stretched scale spans 150 km .. 45,000 km
const GEO = 35786;

// owner palette (dark surface). Blue, light blue, orange, aqua and light yellow pass the all-pairs
// colour-blind and normal-vision checks (the light blue and yellow differ from blue / orange by
// lightness). Grey = context "rest of world".
const GROUPS = S.groups.map((name, k) => ({ name, color: ["#338ced", "#a9d0fa", "#e76624", "#00a888", "#f2c94c", "#5d6573"][k] }));

const fmt = d3.format(",");
const pct = d3.format(".0%");
const kmFmt = v => fmt(Math.round(v)) + " km";
const monthName = m => `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m % 12]} ${Y0 + Math.floor(m / 12)}`;

// focus = owner group highlighted by a click in the legend; hoverFocus = highlighted while hovering
const state = { m: LAST_M, scale: "log", scaleT: 0, focus: null, hoverFocus: null };

// derived
const alt = new Float32Array(N), angR = new Float32Array(N);
for (let i = 0; i < N; i++) { alt[i] = (A.p[i] + A.a[i]) / 2; angR[i] = A.ang[i] * Math.PI / 180; }
// shown at month m from entering orbit (t0) until it comes down (t1; -1 = still up)
const shown = (i, m) => A.t0[i] <= m && (A.t1[i] === -1 || A.t1[i] > m);
const catOf = i => A.g[i];
const cats = () => GROUPS;

// ---------- tooltip ----------
const tip = d3.select("#tooltip");
function showTip(html, ev) {
  tip.html(html).style("opacity", 1);
  const r = tip.node().getBoundingClientRect();
  let x = ev.clientX + 14, y = ev.clientY + 14;
  if (x + r.width > innerWidth - 6) x = ev.clientX - r.width - 14;
  if (y + r.height > innerHeight - 6) y = ev.clientY - r.height - 14;
  tip.style("left", x + "px").style("top", y + "px");
}
const hideTip = () => tip.style("opacity", 0);

// ---------- controls ----------
// the slider and Play step one month at a time (month index from Jan 1957)
const FIRST_M = d3.min(A.t0);   // Oct 1957, Sputnik 1
const slider = d3.select("#yearSlider").attr("min", FIRST_M).attr("max", LAST_M).property("value", LAST_M)
  .on("input", function () { stop(); setMonth(+this.value); });
function setMonth(m) {
  state.m = Math.max(FIRST_M, Math.min(LAST_M, Math.round(m)));
  slider.property("value", state.m);
  render();
}
let timer = null;
const playBtn = d3.select("#playBtn").on("click", () => (timer ? stop() : play()));
// play speeds: ms per tick and months per tick
const SPEEDS = { "0.5": [80, 1], "1": [40, 1] };
let speed = "1";
function play() {
  if (state.m >= LAST_M) setMonth(FIRST_M);
  playBtn.text("❚❚ Pause");
  const [ms, step] = SPEEDS[speed];
  timer = d3.interval(() => (state.m >= LAST_M ? stop() : setMonth(Math.min(LAST_M, state.m + step))), ms);
}
d3.selectAll("#speedSeg button").on("click", function () {
  speed = this.dataset.v;
  d3.selectAll("#speedSeg button").classed("on", function () { return this.dataset.v === speed; });
  if (timer) { timer.stop(); timer = null; play(); }   // keep playing at the new speed
});
function stop() { if (timer) timer.stop(); timer = null; playBtn.text("▶ Play"); }

d3.selectAll("#scaleSeg button").on("click", function () {
  const v = this.dataset.v;
  if (v === state.scale) return;
  state.scale = v;
  d3.selectAll("#scaleSeg button").classed("on", function () { return this.dataset.v === v; });
  const from = state.scaleT, to = v === "true" ? 1 : 0;
  const t = d3.timer(el => {
    const k = Math.min(1, el / 700);
    state.scaleT = from + (to - from) * d3.easeCubicInOut(k);
    renderEarth();
    if (k >= 1) t.stop();
  });
});
// =====================================================================
// Earth view
// =====================================================================
const wrap = document.getElementById("earthWrap");
const back = d3.select("#back"), front = d3.select("#front");
const canvas = document.getElementById("dots");
const ctx = canvas.getContext("2d");
let geom = null, quad = null, visible = [];
let vt = d3.zoomIdentity;   // zoom / pan transform

// Half circle above the equator, as large as the panel allows; a margin is kept on the left for
// the vertical height labels and on the right for the angle labels.
function layout() {
  const b = wrap.getBoundingClientRect();
  const W = b.width, H = b.height;
  const cy = H - 22;   // sit on the bottom edge, just above the mass chart
  const LEFT = 50, RIGHT = 34;
  const rMax = Math.max(80, Math.min(H - 12 - 22, (W - LEFT - RIGHT) / 2));
  const cx = LEFT + rMax + (W - LEFT - RIGHT - 2 * rMax) / 2;
  geom = { W, H, cx, cy, rMax };
  const dpr = window.devicePixelRatio || 1;
  canvas.width = W * dpr; canvas.height = H * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  back.attr("viewBox", `0 0 ${W} ${H}`);
  front.attr("viewBox", `0 0 ${W} ${H}`);
}

// radius for a height, blended between the stretched (t=0) and true (t=1) scales
function rEarth() {
  const t = state.scaleT, R = geom.rMax;
  return (1 - t) * R * 0.2 + t * R * R_EARTH / (R_EARTH + ALT1);
}
function rad(h) {
  const t = state.scaleT, R = geom.rMax;
  const rE0 = R * 0.2;
  const hl = Math.max(ALT0, Math.min(ALT1 * 1.6, h));
  const rl = rE0 + (R - rE0) * Math.log(hl / ALT0) / Math.log(ALT1 / ALT0);
  const rt = R * (R_EARTH + h) / (R_EARTH + ALT1);
  return (1 - t) * rl + t * rt;
}
const xy = (r, a) => [vt.applyX(geom.cx + r * Math.cos(a)), vt.applyY(geom.cy - r * Math.sin(a))];
const ctr = () => vt.apply([geom.cx, geom.cy]);

const gBackEarth = back.append("g");
const gGrid = back.append("g");
const gHover = front.append("g").attr("pointer-events", "none");
const defs = back.append("defs");
const eg = defs.append("radialGradient").attr("id", "earthGrad").attr("cx", "38%").attr("cy", "35%").attr("r", "75%");
eg.append("stop").attr("offset", "0%").attr("stop-color", "#2c5d8a");
eg.append("stop").attr("offset", "100%").attr("stop-color", "#0e2238");

function renderGrid() {
  const { rMax } = geom;
  const [cx, cy] = ctr(), k = vt.k;
  const rE = rEarth();
  // Earth: upper half, cut along the equator
  gBackEarth.selectAll("path.earth").data([1]).join("path").attr("class", "earth")
    .attr("transform", `translate(${cx},${cy})`)
    .attr("d", d3.arc()({ innerRadius: 0, outerRadius: rE * k, startAngle: -Math.PI / 2, endAngle: Math.PI / 2 }))
    .attr("fill", "url(#earthGrad)").attr("stroke", "#4b7bab").attr("stroke-width", 0.8);
  gBackEarth.selectAll("line.eq").data([1]).join("line").attr("class", "eq")
    .attr("x1", xy(rMax + 10, Math.PI)[0]).attr("x2", xy(rMax + 10, 0)[0]).attr("y1", cy).attr("y2", cy)
    .attr("stroke", "#3a4659");
  gBackEarth.selectAll("text.el").data(rE * k > 40 ? [1] : []).join("text").attr("class", "el")
    .attr("x", cx).attr("y", cy - rE * k * 0.45).attr("text-anchor", "middle").attr("fill", "#cfe0f2").attr("font-size", 14).text("Earth");
  gBackEarth.selectAll("text.el2").data(rE * k > 40 ? [1] : []).join("text").attr("class", "el2")
    .attr("x", cx).attr("y", cy - rE * k * 0.45 + 15).attr("text-anchor", "middle").attr("fill", "#9fbbd8").attr("font-size", 12.5)
    .text(state.scaleT < 0.5 ? "not to scale" : "to scale");
  gBackEarth.selectAll("text.eqt").data([1]).join("text").attr("class", "eqt")
    .attr("x", cx).attr("y", cy + 14).attr("text-anchor", "middle").attr("font-size", 12.5).text("equator");

  // height rings (half circles)
  const rings = [{ h: 300 }, { h: 500 }, { h: 1000 }, { h: 2000, t: "2,000 km: top of low orbit" }, { h: 5000 }, { h: 10000 }, { h: 20000 }, { h: GEO, t: "35,786 km: geostationary" }]
    .map(d => ({ ...d, r: rad(d.h), t: d.t || kmFmt(d.h) }));
  const half = r => `M${xy(r, Math.PI)}A${r * k},${r * k} 0 0 1 ${xy(r, 0)}`;
  gGrid.selectAll("path.ring").data(rings).join("path").attr("class", "ring").attr("d", d => half(d.r))
    .attr("fill", "none").attr("stroke", d => (d.h === 2000 || d.h === GEO ? "#3a4659" : "#222b3b")).attr("stroke-width", 1);
  // labels standing on the equator line, left side (retrograde equatorial orbits are rare)
  let lastX = Infinity;
  const shown = rings.filter(d => { const x = xy(d.r, Math.PI)[0]; if (lastX - x < 16) return false; lastX = x; return true; });
  gGrid.selectAll("text.rl").data(shown).join("text").attr("class", "rl halo")
    .attr("transform", d => { const [x, y] = xy(d.r, Math.PI); return `translate(${x + 3},${y - 6}) rotate(-90)`; })
    .attr("text-anchor", "start").attr("font-size", 12.5).text(d => d.t);

  // inclination guides
  const guides = [0, 30, 60, 90, 120, 150, 180].map(inc => ({ inc, a: inc * Math.PI / 180 }));
  gGrid.selectAll("line.gd").data(guides.filter(g => g.inc % 180)).join("line").attr("class", "gd")
    .attr("x1", d => xy(rE + 2, d.a)[0]).attr("y1", d => xy(rE + 2, d.a)[1])
    .attr("x2", d => xy(rMax + 6, d.a)[0]).attr("y2", d => xy(rMax + 6, d.a)[1])
    .attr("stroke", "#1b2331").attr("stroke-width", 1);
  gGrid.selectAll("text.gt").data(guides).join("text").attr("class", "gt")
    // 90 deg sits just inside the top of the circle, beside its guide, so no space is kept above it
    .attr("x", d => (d.inc === 90 ? xy(rMax, d.a)[0] + 6 : xy(rMax + (d.inc % 180 ? 16 : 6), d.a)[0]))
    .attr("y", d => (d.inc === 90 ? xy(rMax, d.a)[1] + 14 : xy(rMax + 16, d.a)[1] - (d.inc % 180 ? 0 : 10)))
    .attr("text-anchor", d => (d.inc === 0 ? "start" : d.inc === 180 ? "end" : d.inc === 90 ? "start" : d.inc < 80 ? "start" : "end"))
    .attr("dy", "0.35em").attr("font-size", 12.5)
    .text(d => (d.inc === 90 ? "90° polar" : d.inc + "°"));
  gGrid.selectAll("text.side").data([
    { t: "prograde orbits (eastward) →", x: xy(rMax, 0)[0], anchor: "end" },
    { t: "← retrograde (westward)", x: xy(rMax, Math.PI)[0], anchor: "start" },
  ]).join("text").attr("class", "side")
    .attr("x", d => d.x).attr("y", cy + 14).attr("text-anchor", d => d.anchor).attr("font-size", 12.5).attr("fill", "#8a94a6").text(d => d.t);
}

function renderEarth() {
  if (!geom) return;
  renderGrid();
  const { W, H } = geom;
  ctx.clearRect(0, 0, W, H);
  const m = state.m;
  const focus = state.hoverFocus ?? state.focus;
  const C = cats();
  visible = [];
  for (let i = 0; i < N; i++) if (shown(i, m)) visible.push(i);
  // Each satellite spans its lowest (perigee) to highest (apogee) point. Near-circular orbits
  // collapse to a dot; elliptical ones are drawn as a radial line. Drawn in catalogue order
  // (roughly launch order), not group by group, so no group is systematically hidden under
  // another; consecutive same-colour runs share one path.
  const rDot = state.scaleT > 0.5 ? 1.6 : 2.0;
  const rCap = rad(ALT1);
  const pts = [], lines = [];
  let cur = -1;
  // lines carry far more ink than a dot, so they are drawn thinner and fainter
  const anyFocus = focus !== null;
  const isOn = (i, c) => focus === null || c === focus;
  const style = (key, line) => {
    const c = key >> 1, on = key & 1;
    ctx.globalAlpha = (!anyFocus ? 0.72 : on ? 0.9 : 0.07) * (line ? 0.6 : 1);
    ctx.fillStyle = ctx.strokeStyle = C[c].color;
  };
  for (const i of visible) {
    const c = catOf(i);
    const a = angR[i];
    const rp = rad(A.p[i]), ra = Math.min(rCap, rad(A.a[i]));
    const keep = isOn(i, c);
    const key = c * 2 + (keep ? 1 : 0);
    if (ra - rp > rDot * 1.5) {
      lines.push(i);
      if (keep) {   // hover targets every few pixels along the line
        const n = Math.max(2, Math.ceil((ra - rp) / 5));
        for (let k = 0; k <= n; k++) { const [x, y] = xy(rp + (ra - rp) * k / n, a); pts.push([x, y, i]); }
      }
      continue;
    }
    if (key !== cur) { if (cur >= 0) ctx.fill(); cur = key; style(key); ctx.beginPath(); }
    const [x, y] = xy(rad(alt[i]), a);
    ctx.moveTo(x + rDot, y);
    ctx.arc(x, y, rDot, 0, 2 * Math.PI);
    if (keep) pts.push([x, y, i]);
  }
  if (cur >= 0) ctx.fill();
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  cur = -1;
  for (const i of lines) {
    const c = catOf(i);
    const key = c * 2 + (isOn(i, c) ? 1 : 0);
    if (key !== cur) { if (cur >= 0) ctx.stroke(); cur = key; style(key, true); ctx.beginPath(); }
    const a = angR[i];
    const [x0, y0] = xy(rad(A.p[i]), a), [x1, y1] = xy(Math.min(rCap, rad(A.a[i])), a);
    ctx.moveTo(x0, y0); ctx.lineTo(x1, y1);
  }
  if (cur >= 0) ctx.stroke();
  ctx.globalAlpha = 1;
  quad = d3.quadtree(pts, d => d[0], d => d[1]);
}

const zoom = d3.zoom().scaleExtent([1, 16]).filter(ev => !ev.button && ev.type !== "dblclick")
  .on("zoom", ev => {
    vt = ev.transform;
    d3.select("#zoomReset").style("visibility", vt.k > 1.01 || vt.x || vt.y ? "visible" : "hidden");
    gHover.selectAll("*").remove(); hideTip();
    renderEarth();
  });
front.call(zoom).on("dblclick", () => front.transition().duration(400).call(zoom.transform, d3.zoomIdentity));
d3.select("#zoomReset").on("click", () => front.transition().duration(400).call(zoom.transform, d3.zoomIdentity));

front.on("mousemove", ev => {
  if (!quad) return;
  const [mx, my] = d3.pointer(ev, front.node());
  const hit = quad.find(mx, my, 8);
  if (!hit) { gHover.selectAll("*").remove(); hideTip(); return; }
  const i = hit[2];
  const a = angR[i];
  const rp = rad(A.p[i]), ra = Math.min(rad(ALT1), rad(A.a[i]));
  const ecc = ra - rp > (state.scaleT > 0.5 ? 1.6 : 2.0) * 1.5;
  gHover.selectAll("line").data(ecc ? [1] : []).join("line")
    .attr("x1", xy(rp, a)[0]).attr("y1", xy(rp, a)[1])
    .attr("x2", xy(ra, a)[0]).attr("y2", xy(ra, a)[1])
    .attr("stroke", "#fff").attr("stroke-width", 2);
  const [hx, hy] = ecc ? xy(ra, a) : xy(rad(alt[i]), a);
  gHover.selectAll("circle").data([hit]).join("circle")
    .attr("cx", hx).attr("cy", hy).attr("r", 6).attr("fill", "none").attr("stroke", "#fff").attr("stroke-width", 1.5);
  const g = cats()[catOf(i)];
  const live = A.t1[i] === -1;
  showTip(`<div class="tt-h"><span class="tt-k" style="background:${g.color}"></span>${A.name[i]}</div>
    <div class="tt-r"><span>Owner</span><span>${S.states[A.st[i]]}${A.g[i] === 0 ? " (SpaceX)" : ""}</span></div>
    <div class="tt-r"><span>Entered orbit</span><span>${monthName(A.t0[i])}</span></div>
    ${live ? "" : `<div class="tt-r"><span>Came down</span><span>${monthName(A.t1[i])}</span></div>`}
    <div class="tt-r"><span>Height</span><span>${A.p[i] === A.a[i] ? kmFmt(A.p[i]) : kmFmt(A.p[i]) + " – " + kmFmt(A.a[i])}</span></div>
    <div class="tt-r"><span>Inclination</span><span>${A.inc[i]}°</span></div>
    ${A.a[i] - A.p[i] > 300 ? `<div class="tt-n">Elliptical orbit: the line runs from its lowest to its highest point${A.a[i] > ALT1 ? " (cut off at 45,000 km)" : ""}.</div>` : ""}
    <div class="tt-n">Orbit as listed in the catalogue (usually from early operations).</div>`, ev);
}).on("mouseleave", () => { gHover.selectAll("*").remove(); hideTip(); });

// =====================================================================
// side panel
// =====================================================================
function renderSide() {
  const m = state.m;
  const C = cats();
  const cnt = C.map(() => 0);
  let shownN = 0;
  for (let i = 0; i < N; i++) if (shown(i, m)) { cnt[catOf(i)]++; shownN++; }

  d3.select("#legendTitle").text(`Satellites by owner: ${fmt(shownN)} total`);
  d3.select("#legendHint").text(state.focus === null ? "click to highlight" : "click again to clear");
  const max = d3.max(cnt) || 1;
  // rows ranked by share (largest first); colour stays with the group, rows slide to their new place
  const rows = C.map((c, k) => ({ ...c, k, n: cnt[k] }));
  const rank = rows.slice().sort((p, q) => q.n - p.n || p.k - q.k);
  rank.forEach((r, j) => { r.rank = j; });
  const ROW_H = 24;
  d3.select("#legend").style("height", rows.length * ROW_H + "px");
  const focus = state.hoverFocus ?? state.focus;
  d3.select("#legend").selectAll("div.lg-row").data(rows, d => d.k).join(enter => {
    const r = enter.append("div").attr("class", "lg-row");
    r.append("span").attr("class", "sw");
    r.append("span").attr("class", "nm");
    r.append("span").append("div").attr("class", "bar");
    r.append("span").attr("class", "n");
    r.append("span").attr("class", "pc");
    return r;
  })
    .style("top", d => d.rank * ROW_H + "px")
    .classed("dim", d => focus !== null && d.k !== focus)
    .attr("title", d => (state.focus === d.k ? "Click to clear the highlight" : "Click to highlight " + d.name))
    .on("click", (e, d) => { state.focus = state.focus === d.k ? null : d.k; render(); })
    .on("mouseenter", (e, d) => { state.hoverFocus = d.k; renderEarth(); renderTimeline(); renderLegendDim(); })
    .on("mouseleave", () => { state.hoverFocus = null; renderEarth(); renderTimeline(); renderLegendDim(); })
    .call(r => r.select(".sw").style("background", d => d.color))
    .call(r => r.select(".nm").text(d => d.name))
    .call(r => r.select(".bar").style("width", d => (100 * d.n / max) + "%").style("background", d => d.color))
    .call(r => r.select(".n").text(d => fmt(d.n)))
    .call(r => r.select(".pc").text(d => (shownN ? pct(d.n / shownN) : "–")));
}
function renderLegendDim() {
  const focus = state.hoverFocus ?? state.focus;
  d3.selectAll("#legend .lg-row").classed("dim", d => focus !== null && d.k !== focus);
}

// mass scatter: one dot per satellite, x = launch month, y = launch mass (log), colour = owner.
// Satellites launched up to the chosen month are shown; a white line gives the median mass of
// each launch year. Follows the owner highlight.
const KG0 = 0.5, KG1 = 150000;
const xJit = new Float32Array(N);
{ const rng = d3.randomLcg(1957); for (let i = 0; i < N; i++) xJit[i] = rng(); }   // spread within the month
function medianByYear(focus) {
  const v = d3.range(LAST_Y - Y0 + 1).map(() => []);
  for (let i = 0; i < N; i++) if (A.kg[i] > 0 && (focus === null || A.g[i] === focus)) v[Math.floor(A.t0[i] / 12)].push(A.kg[i]);
  return v.map((a, k) => ({ y: Y0 + k, med: a.length >= 5 ? d3.median(a) : null, n: a.length }));
}
const medCache = new Map();
const medFor = f => { if (!medCache.has(f)) medCache.set(f, medianByYear(f)); return medCache.get(f); };

const tl = d3.select("#timeline");
const gTl = tl.append("g");
const tlCanvas = document.getElementById("heat");
const tlCtx = tlCanvas.getContext("2d");
let tlQuad = null;
function renderTimeline() {
  const b = document.getElementById("tlWrap").getBoundingClientRect();
  const W = b.width, H = b.height, mg = { l: 50, r: 8, t: 22, b: 20 };
  tl.attr("viewBox", `0 0 ${W} ${H}`);
  gTl.attr("transform", `translate(${mg.l},${mg.t})`);
  const iw = W - mg.l - mg.r, ih = H - mg.t - mg.b;
  const m = state.m, focus = state.hoverFocus ?? state.focus;
  const dot = k => `<span style="background:${GROUPS[k].color};display:inline-block;width:10px;height:10px;border-radius:50%;margin:0 4px 0 2px"></span>`;
  d3.select("#heatTitle").html(`How heavy are they? Launch mass of each satellite${
    focus !== null ? ` · ${dot(focus)}${GROUPS[focus].name} only` : ""}`);

  const x = d3.scaleLinear([0, LAST_M + 1], [0, iw]);
  const y = d3.scaleLog([KG0, KG1], [ih, 0]).clamp(true);
  const dpr = window.devicePixelRatio || 1;
  tlCanvas.width = W * dpr; tlCanvas.height = H * dpr;
  tlCtx.setTransform(dpr, 0, 0, dpr, 0, 0);
  tlCtx.clearRect(0, 0, W, H);
  tlCtx.save();
  tlCtx.translate(mg.l, mg.t);
  const pts = [];
  // others first (faded), then the highlighted owner on top; dots in launch order otherwise
  for (const pass of focus === null ? [0] : [0, 1]) {
    for (let g = 0; g < GROUPS.length; g++) {
      const on = focus === null || g === focus;
      if ((pass === 1) !== (focus !== null && on)) continue;
      tlCtx.fillStyle = GROUPS[g].color;
      tlCtx.globalAlpha = focus === null ? 0.55 : on ? 0.85 : 0.06;
      tlCtx.beginPath();
      for (let i = 0; i < N; i++) {
        if (A.g[i] !== g || A.t0[i] > m || A.kg[i] <= 0) continue;
        const px = x(A.t0[i] + xJit[i]), py = y(A.kg[i]);
        tlCtx.moveTo(px + 1.6, py);
        tlCtx.arc(px, py, 1.6, 0, 2 * Math.PI);
        if (on) pts.push([px, py, i]);
      }
      tlCtx.fill();
    }
  }
  tlCtx.restore();
  tlQuad = d3.quadtree(pts, d => d[0], d => d[1]);

  // median mass per launch year, up to the chosen month
  const med = medFor(focus).filter(d => d.med !== null && d.y * 12 - Y0 * 12 <= m);
  const line = d3.line().x(d => x((d.y - Y0) * 12 + 6)).y(d => y(d.med)).defined(d => d.med !== null);
  gTl.selectAll("path.med-halo").data([med]).join("path").attr("class", "med-halo")
    .attr("d", line).attr("fill", "none").attr("stroke", "#0b0f17").attr("stroke-width", 5).attr("stroke-opacity", 0.8);
  gTl.selectAll("path.med").data([med]).join("path").attr("class", "med")
    .attr("d", line).attr("fill", "none").attr("stroke", "#ffffff").attr("stroke-width", 2);

  gTl.selectAll("g.ya").data([1]).join("g").attr("class", "axis ya")
    .call(d3.axisLeft(y).tickValues([1, 10, 100, 1000, 10000, 100000]).tickSize(4).tickSizeOuter(0)
      .tickFormat(v => (v >= 1000 ? fmt(v / 1000) + " t" : v + " kg")));
  gTl.selectAll("g.xa").data([1]).join("g").attr("class", "axis xa").attr("transform", `translate(0,${ih})`)
    .call(d3.axisBottom(x).tickSizeOuter(0)
      .tickValues([Y0, ...d3.range(Math.ceil((Y0 + 1) / 5) * 5, LAST_Y - 1, 5), LAST_Y].map(v => (v - Y0) * 12 + 6))
      .tickFormat(v => Y0 + Math.floor(v / 12)));
  const xm = x(m + 1);
  gTl.selectAll("line.now").data([xm]).join("line").attr("class", "now")
    .attr("x1", d => d).attr("x2", d => d).attr("y1", -mg.t + 4).attr("y2", ih).attr("stroke", "#eef1f5").attr("stroke-width", 1.2).attr("stroke-dasharray", "3 2");
  gTl.selectAll("text.now").data([xm]).join("text").attr("class", "now strong halo")
    .attr("x", d => d + (d > iw - 60 ? -4 : 4)).attr("y", -8)
    .attr("text-anchor", d => (d > iw - 60 ? "end" : "start")).text(monthName(m));

  const pick = ev => {
    const [px] = d3.pointer(ev, gTl.node());
    stop(); setMonth(Math.floor(x.invert(px)));
  };
  tl.on("mousedown", ev => { pick(ev); tl.on("mousemove.drag", pick); })
    .on("mouseup mouseleave", () => tl.on("mousemove.drag", null))
    .on("mousemove.tip", ev => {
      const [px, py] = d3.pointer(ev, gTl.node());
      const hit = tlQuad && tlQuad.find(px, py, 8);
      if (hit) {
        const i = hit[2];
        return showTip(`<div class="tt-h"><span class="tt-k" style="background:${GROUPS[A.g[i]].color}"></span>${A.name[i]}</div>
          <div class="tt-r"><span>Owner</span><span>${S.states[A.st[i]]}</span></div>
          <div class="tt-r"><span>Launched</span><span>${monthName(A.t0[i])}</span></div>
          <div class="tt-r"><span>Launch mass</span><span>${A.kg[i] >= 1000 ? d3.format(",.1f")(A.kg[i] / 1000) + " t" : fmt(A.kg[i]) + " kg"}</span></div>`, ev);
      }
      const yy = Y0 + Math.floor(x.invert(px) / 12);
      const d = medFor(focus).find(e => e.y === yy);
      if (!d || !d.n || py < 0 || py > ih) return hideTip();
      const who = focus === null ? "" : ` (${GROUPS[focus].name})`;
      showTip(`<div class="tt-h">Launched in ${yy}${who}</div>
        <div class="tt-r"><span>Satellites</span><span>${fmt(d.n)}</span></div>
        <div class="tt-r"><span>Median mass</span><span>${d.med === null ? "–" : fmt(Math.round(d.med)) + " kg"}</span></div>`, ev);
    })
    .on("mouseleave.tip", hideTip);

  const key = d3.select("#heatKey");
  key.selectAll("span.fk").data([
    { html: `<i style="background:#9aa3b2;border-radius:50%"></i><span>one satellite</span>` },
    { html: `<i style="background:#fff;height:2px;width:16px;border-radius:0"></i><span>median of each launch year</span>` },
  ]).join("span").attr("class", "fk").html(d => d.html);
}

d3.select("#foot").html(
  `Source: ${S.meta.source}, updated ${S.meta.updated}. Each satellite is drawn at its catalogue orbit (usually from early operations). ` +
  `Working and dead satellites are both shown; a satellite leaves the view when it comes down. Lines are cut off at 45,000 km; ${fmt(N)} satellites in total, a few above 50,000 km not shown.`);

function render() {
  d3.select("#yearLabel").text(monthName(state.m));
  renderSide();
  renderEarth();
  renderTimeline();
}

layout();
render();
layout();   // again, now that the sidebar is filled (its size sets the Earth view)
render();
let rz;
window.addEventListener("resize", () => { clearTimeout(rz); rz = setTimeout(() => { layout(); render(); }, 120); });
