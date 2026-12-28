const S = window.SATS;
const A = S.s;
const N = A.t0.length;
const Y0 = 1957;
const LAST_M = S.meta.lastMonth;
const LAST_Y = Y0 + Math.floor(LAST_M / 12);
const R_EARTH = 6371;
const ALT0 = 150, ALT1 = 45000;     // stretched scale spans 150 km .. 45,000 km
const GEO = 35786;

// dot sizes (radius in px) - change these to make the dots bigger or smaller
const DOT_EARTH = 4;        // Earth view, stretched height scale
const DOT_EARTH_TRUE = 3.2; // Earth view, true scale

const GROUPS = S.groups.map((name, k) => ({ name, color: ["#338ced", "#a9d0fa", "#e76624", "#00a888", "#f2c94c", "#c8102e"][k] }));

const fmt = d3.format(",");
const pct = d3.format(".0%");
const kmFmt = v => fmt(Math.round(v)) + " km";
const monthName = m => `${["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"][m % 12]} ${Y0 + Math.floor(m / 12)}`;

// focus = colour group picked by a click in the legend; hoverFocus = shown while hovering a row
const state = { m: LAST_M, scale: "log", scaleT: 0, focus: null, hoverFocus: null, country: null };
// country = one country (or international organisation) picked in the list under the legend.
// Only one filter is active at a time: a group or a country, never both.
const filt = () => ({ g: state.hoverFocus ?? state.focus, c: state.hoverFocus !== null ? null : state.country });
const passes = (i, F) => (F.g === null || A.g[i] === F.g) && (F.c === null || A.st[i] === F.c);
const filtName = F => (F.g !== null ? GROUPS[F.g].name : F.c !== null ? S.states[F.c] : null);

// derived
const alt = new Float32Array(N), angR = new Float32Array(N);
for (let i = 0; i < N; i++) { alt[i] = (A.p[i] + A.a[i]) / 2; angR[i] = A.ang[i] * Math.PI / 180; }
// shown at month m from entering orbit (t0) until it comes down (t1; -1 = still up)
// elliptical: apogee more than ECC_KM above perigee, drawn as a line from lowest to highest point
const ECC_KM = 300;
const isEcc = i => A.a[i] - A.p[i] > ECC_KM;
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
  const cy = H - 22;   // the equator sits on the bottom edge
  const cx = W / 2;    // centred, between the two corner panels
  // as large as the page allows, but the circle (and the angle labels just outside it)
  // must stay clear of the bottom inner corner of each top panel
  const GAP = 40;
  const clear = el => {
    const r = el.getBoundingClientRect();
    const x = el.id === "cornerL" ? r.right - b.left : r.left - b.left;
    return Math.hypot(cx - x, cy - (r.bottom - b.top)) - GAP;
  };
  const L = document.getElementById("cornerL").getBoundingClientRect();
  const R = document.getElementById("cornerR").getBoundingClientRect();
  // the mass chart sits above the half circle, between the two panels; it gets whatever height
  // the circle leaves, but never less than BAND_MIN (the circle shrinks instead)
  const BAND_MIN = 215, TOP_GAP = 30;
  let rMax = Math.max(80, Math.min(W / 2 - 40, clear(document.getElementById("cornerL")), clear(document.getElementById("cornerR"))));
  rMax = Math.max(80, Math.min(rMax, cy - TOP_GAP - BAND_MIN));
  const band = document.getElementById("midBand").style;
  band.left = (L.right - b.left + 16) + "px";
  band.right = (b.right - R.left + 16) + "px";
  band.height = (cy - rMax - TOP_GAP) + "px";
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
    .attr("x", cx).attr("y", cy - rE * k * 0.45 + 16).attr("text-anchor", "middle").attr("fill", "#9fbbd8").attr("font-size", 13)
    .text(state.scaleT < 0.5 ? "not to scale" : "to scale");
  gBackEarth.selectAll("text.eqt").data([1]).join("text").attr("class", "eqt")
    .attr("x", cx).attr("y", cy + 14).attr("text-anchor", "middle").attr("font-size", 13).text("equator");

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
    .attr("text-anchor", "start").attr("font-size", 13).text(d => d.t);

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
    .attr("dy", "0.35em").attr("font-size", 13)
    .text(d => (d.inc === 90 ? "90° polar" : d.inc + "°"));
  gGrid.selectAll("text.side").data([
    { t: "prograde orbits (eastward) →", x: xy(rMax, 0)[0], anchor: "end" },
    { t: "← retrograde (westward)", x: xy(rMax, Math.PI)[0], anchor: "start" },
  ]).join("text").attr("class", "side")
    .attr("x", d => d.x).attr("y", cy + 14).attr("text-anchor", d => d.anchor).attr("font-size", 13).attr("fill", "#8a94a6").text(d => d.t);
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
  const rDraw = state.scaleT > 0.5 ? DOT_EARTH_TRUE : DOT_EARTH;   // drawn size (set at the top), with a dark ring
  const flushDots = () => {
    ctx.fill();
    const al = ctx.globalAlpha;
    ctx.globalAlpha = Math.min(1, al + 0.2); ctx.strokeStyle = "#0b0f17"; ctx.lineWidth = 1; ctx.stroke();
    ctx.globalAlpha = al;
  };
  const rCap = rad(ALT1);
  const pts = [], lines = [];
  let cur = -1;
  // lines carry far more ink than a dot, so they are drawn thinner and fainter
  const F = filt();
  const anyFocus = F.g !== null || F.c !== null;
  const isOn = i => passes(i, F);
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
    if (!keep) continue;   // other satellites are hidden while a filter is on
    const key = c * 2 + (keep ? 1 : 0);
    if (isEcc(i)) {
      lines.push(i);
      if (keep) {   // hover targets every few pixels along the line
        const n = Math.max(2, Math.ceil((ra - rp) / 5));
        for (let k = 0; k <= n; k++) { const [x, y] = xy(rp + (ra - rp) * k / n, a); pts.push([x, y, i]); }
      }
      continue;
    }
    if (key !== cur) { if (cur >= 0) flushDots(); cur = key; style(key); ctx.beginPath(); }
    const [x, y] = xy(rad(alt[i]), a);
    ctx.moveTo(x + rDraw, y);
    ctx.arc(x, y, rDraw, 0, 2 * Math.PI);
    if (keep) pts.push([x, y, i]);
  }
  if (cur >= 0) flushDots();
  ctx.lineWidth = 2;
  ctx.lineCap = "round";
  cur = -1;
  for (const i of lines) {
    const c = catOf(i);
    if (!isOn(i, c)) continue;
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
  const ecc = isEcc(i);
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
    <div class="tt-r"><span>Country</span><span>${S.states[A.st[i]]}${A.g[i] === 0 ? " (SpaceX)" : ""}</span></div>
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

  d3.select("#legendTitle").text(`Satellites by country: ${fmt(shownN)} total`);
  renderShowing();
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
    .classed("dim", d => rowDim(d.k))
    .attr("title", d => (state.focus === d.k ? "Click to show all again" : "Click to show only " + d.name))
    .on("click", (e, d) => { state.focus = state.focus === d.k ? null : d.k; state.country = null; ownerSel.property("value", ""); render(); })
    .on("mouseenter", (e, d) => { state.hoverFocus = d.k; renderEarth(); renderTimeline(); renderLegendDim(); })
    .on("mouseleave", () => { state.hoverFocus = null; renderEarth(); renderTimeline(); renderLegendDim(); })
    .call(r => r.select(".sw").style("background", d => d.color))
    .call(r => r.select(".nm").text(d => d.name))
    .call(r => r.select(".bar").style("width", d => (100 * d.n / max) + "%").style("background", d => d.color))
    .call(r => r.select(".n").text(d => fmt(d.n)))
    .call(r => r.select(".pc").text(d => (!shownN ? "–" : d.n > 0 && d.n / shownN < 0.005 ? "<1%" : pct(d.n / shownN))));
}
function renderLegendDim() {
  const focus = state.hoverFocus ?? state.focus;
  d3.selectAll("#legend .lg-row").classed("dim", d => rowDim(d.k));
}

// ---------- one country: list under the legend, grouped under the legend's own headings ----------
const COUNTRY_GROUP = new Int8Array(S.states.length).fill(-1);
const COUNTRY_GROUPS = S.states.map(() => new Set());
const countryN = new Int32Array(S.states.length);
for (let i = 0; i < N; i++) { COUNTRY_GROUPS[A.st[i]].add(A.g[i]); countryN[A.st[i]]++; if (A.g[i] !== 0) COUNTRY_GROUP[A.st[i]] = A.g[i]; }
COUNTRY_GROUP.forEach((v, k) => { if (v < 0) COUNTRY_GROUP[k] = [...COUNTRY_GROUPS[k]][0]; });
function rowDim(k) {
  const F = filt();
  if (F.g !== null) return k !== F.g;
  if (F.c !== null) return !COUNTRY_GROUPS[F.c].has(k);
  return false;
}
const ownerSel = d3.select("#ownerSel");
{
  const byN = (a, b) => countryN[b] - countryN[a];
  const all = d3.range(S.states.length);
  const heads = [
    { label: "USA", ks: all.filter(k => COUNTRY_GROUP[k] === 1 && !S.intl[k]) },
    { label: "China", ks: all.filter(k => COUNTRY_GROUP[k] === 2 && !S.intl[k]) },
    { label: "USSR / Russia", ks: all.filter(k => COUNTRY_GROUP[k] === 3 && !S.intl[k]) },
    { label: "Europe", ks: all.filter(k => COUNTRY_GROUP[k] === 4 && !S.intl[k]) },
    { label: "Rest of world", ks: all.filter(k => COUNTRY_GROUP[k] === 5 && !S.intl[k]) },
    { label: "International organisations", ks: all.filter(k => S.intl[k]) },
  ].filter(h => h.ks.length);
  ownerSel.append("option").attr("value", "").text(`Or pick one country (all ${S.states.length})`);
  heads.forEach(h => {
    const og = ownerSel.append("optgroup").attr("label", h.label);
    h.ks.sort(byN).forEach(k => og.append("option").attr("value", k).text(`${S.states[k]} (${fmt(countryN[k])} launched)`));
  });
}
ownerSel.on("change", function () {
  state.country = this.value === "" ? null : +this.value;
  state.focus = null;
  render();
});
// Satellites launched up to the chosen month are shown; a white line gives the median mass of
// each launch year. Follows the owner highlight.
// Launch-year bars (top centre): one bar per launch year. Above the line, that year's satellites
// still in orbit at the chosen month; below it, those that had come down by then (lighter).
// One linear scale for both halves. Stacked by country group in the legend's colours. During playback satellites move from the top
// half to the bottom as they come down. Follows the legend / country filter.
const NY = LAST_Y - Y0 + 1;
const tl = d3.select("#timeline");
const gTl = tl.append("g");
const gBars = gTl.append("g");
function renderTimeline() {
  const b = document.getElementById("tlWrap").getBoundingClientRect();
  const W = b.width, H = b.height, mg = { l: 50, r: 8, t: 18, b: 20 };
  tl.attr("viewBox", `0 0 ${W} ${H}`);
  gTl.attr("transform", `translate(${mg.l},${mg.t})`);
  const iw = W - mg.l - mg.r, ih = H - mg.t - mg.b;
  const m = state.m, F = filt();
  const fg = F.g !== null ? F.g : F.c !== null ? COUNTRY_GROUP[F.c] : null;
  const dot = k => `<span style="background:${GROUPS[k].color};display:inline-block;width:10px;height:10px;border-radius:50%;margin:0 4px 0 2px"></span>`;
  d3.select("#heatTitle").html(`Satellites launched each year: still in orbit, or come down${fg !== null ? ` · ${dot(fg)}${filtName(F)} only` : ""}`);

  // counts per launch year and group at the chosen month
  const G = GROUPS.length;
  const up = new Int32Array(NY * G), dn = new Int32Array(NY * G);
  let nUp = 0, nDn = 0;
  for (let i = 0; i < N; i++) {
    if (A.t0[i] > m || !passes(i, F)) continue;
    const c = Math.floor(A.t0[i] / 12) * G + A.g[i];
    if (A.t1[i] === -1 || A.t1[i] > m) { up[c]++; nUp++; } else { dn[c]++; nDn++; }
  }
  // the scale follows the chosen month: it fits the tallest bar on each side, so early years stay
  // readable during play
  let maxUp = 1, maxDn = 1;
  for (let yy = 0; yy < NY; yy++) {
    let a = 0, d = 0;
    for (let g = 0; g < G; g++) { a += up[yy * G + g]; d += dn[yy * G + g]; }
    maxUp = Math.max(maxUp, a); maxDn = Math.max(maxDn, d);
  }
  const x = d3.scaleLinear([0, LAST_M + 1], [0, iw]);
  const y = d3.scaleLinear([-maxDn, maxUp], [ih, 0]);
  const bw = x(12) - x(0);
  const segs = [];
  for (let yy = 0; yy < NY; yy++) {
    let a = 0, d = 0;
    for (let g = 0; g < G; g++) {   // SpaceX nearest the line, then the legend's group order
      const u = up[yy * G + g], v = dn[yy * G + g];
      if (u) { segs.push({ k: `u${yy}-${g}`, yy, g, up: true, y0: a, y1: a + u }); a += u; }
      if (v) { segs.push({ k: `d${yy}-${g}`, yy, g, up: false, y0: -d - v, y1: -d }); d += v; }
    }
  }
  gBars.selectAll("rect").data(segs, s => s.k).join("rect")
    .attr("x", s => x(s.yy * 12) + 0.5).attr("width", Math.max(1, bw - 1))
    .attr("y", s => y(s.y1)).attr("height", s => Math.max(0, y(s.y0) - y(s.y1)))
    .attr("fill", s => GROUPS[s.g].color).attr("fill-opacity", s => (s.up ? 1 : 0.45));
  gTl.selectAll("line.zero").data([1]).join("line").attr("class", "zero")
    .attr("x1", 0).attr("x2", iw).attr("y1", y(0)).attr("y2", y(0)).attr("stroke", "#eef1f5").attr("stroke-width", 1);

  gTl.selectAll("g.ya").data([1]).join("g").attr("class", "axis ya")
    .call(d3.axisLeft(y).ticks(ih < 160 ? 4 : 6).tickSize(4).tickSizeOuter(0).tickFormat(v => d3.format(",")(Math.abs(v))));
  gTl.selectAll("g.xa").data([1]).join("g").attr("class", "axis xa").attr("transform", `translate(0,${ih})`)
    .call(d3.axisBottom(x).tickSizeOuter(0)
      .tickValues([...(iw > 1000 ? [Y0] : []), ...d3.range(Math.ceil((Y0 + 1) / 5) * 5, LAST_Y - 1, 5), LAST_Y].map(v => (v - Y0) * 12 + 6))
      .tickFormat(v => Y0 + Math.floor(v / 12)));
  gTl.selectAll("text.side").data([
    { t: "▲ still in orbit", y: 12 }, { t: "▼ come down", y: ih - 6 },
  ]).join("text").attr("class", "side strong halo").attr("x", 6).attr("y", d => d.y).text(d => d.t);

  const xm = x(m + 1);
  gTl.selectAll("line.now").data([xm]).join("line").attr("class", "now")
    .attr("x1", d => d).attr("x2", d => d).attr("y1", -mg.t + 4).attr("y2", ih).attr("stroke", "#eef1f5").attr("stroke-width", 1.2).attr("stroke-dasharray", "3 2");
  gTl.selectAll("text.now").data([xm]).join("text").attr("class", "now strong halo")
    .attr("x", d => d + (d > iw * 0.6 ? -4 : 4)).attr("y", -6)
    .attr("text-anchor", d => (d > iw * 0.6 ? "end" : "start"))
    .text(`${monthName(m)}: ${fmt(nUp)} still up · ${fmt(nDn)} come down`);

  const pick = ev => { const [px] = d3.pointer(ev, gTl.node()); stop(); setMonth(Math.max(FIRST_M, Math.min(LAST_M, Math.floor(x.invert(px))))); };
  tl.on("mousedown", ev => { pick(ev); tl.on("mousemove.drag", pick); })
    .on("mouseup mouseleave", () => tl.on("mousemove.drag", null))
    .on("mousemove.tip", ev => {
      const [px, py] = d3.pointer(ev, gTl.node());
      const yy = Math.floor(x.invert(px) / 12);
      if (yy < 0 || yy >= NY || py < 0 || py > ih) return hideTip();
      let tu = 0, td = 0;
      const rows = d3.range(G).filter(g => up[yy * G + g] + dn[yy * G + g] > 0).map(g => {
        tu += up[yy * G + g]; td += dn[yy * G + g];
        return `<div class="tt-r"><span><span class="tt-k" style="background:${GROUPS[g].color}"></span>${GROUPS[g].name}</span><span>${fmt(up[yy * G + g])} up · ${fmt(dn[yy * G + g])} down</span></div>`;
      }).join("");
      if (!tu && !td) return hideTip();
      const who = filtName(F) === null ? "" : ` (${filtName(F)})`;
      showTip(`<div class="tt-h">Launched in ${Y0 + yy}${who}</div>
        <div class="tt-r"><span>Launched</span><span>${fmt(tu + td)}</span></div>
        <div class="tt-r"><span>Still in orbit at ${monthName(m)}</span><span>${fmt(tu)}</span></div>
        <div class="tt-r"><span>Come down by then</span><span>${fmt(td)}</span></div>${rows}`, ev);
    })
    .on("mouseleave.tip", hideTip);
}

// expand the bar chart over the page, and back (button or Esc). The legend is hidden behind it
// then, so the enlarged chart carries its own colour key.
d3.select("#tlKey").html(GROUPS.map(g => `<span><i style="background:${g.color}"></i>${g.name}</span>`).join("") +
  `<span class="tl-key-note">lighter = come down</span>`);
const band = d3.select("#midBand"), expBtn = d3.select("#tlExpand");
function setExpanded(on) {
  band.classed("expanded", on);
  d3.select("#tlBackdrop").classed("on", on);
  expBtn.text(on ? "✕ Close" : "⤢ Expand").attr("title", on ? "Back to the normal view (Esc)" : "Show the chart larger (Esc to close)");
  hideTip();
  renderTimeline();
}
expBtn.on("click", () => setExpanded(!band.classed("expanded")));
d3.select("#tlBackdrop").on("click", () => setExpanded(false));
window.addEventListener("keydown", ev => { if (ev.key === "Escape" && band.classed("expanded")) setExpanded(false); });

// what is filtered right now, with one button to clear it
function renderShowing() {
  const name = state.focus !== null ? GROUPS[state.focus].name : state.country !== null ? S.states[state.country] : null;
  const box = d3.select("#showing");
  d3.select("#legendHint").text(name === null ? "click a row, or pick a country below" : "");
  if (name === null) { box.html(""); box.style("display", "none"); return; }
  box.style("display", null);
  box.html(`<span>Showing only</span><span class="chip">${name}<button type="button" title="Show all again" aria-label="Show all again">✕</button></span>`);
  box.select("button").on("click", () => { state.focus = null; state.country = null; ownerSel.property("value", ""); render(); });
}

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
