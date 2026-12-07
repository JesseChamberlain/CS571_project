// Colour spectrum: every sample is one stripe, grouped by hue family (each family's width
// is proportional to its sample count) and ordered muted -> vivid inside it (see data.js). Samples outside the global
// filters / province selection shrink to a grey (lightness-only) stub. A brush on the
// track below the strip selects one colour range; clicking a family band selects it, and
// shift/cmd/ctrl-click adds or removes bands (they don't need to be adjacent).
import { showTip, moveTip, hideTip } from "../tooltip.js";
import { inRanges, addRange, subtractRange, coversRange } from "../data.js";
import { esc, sampleTip, textOn, fmtInt } from "../util.js";
import { t, cat } from "../i18n.js";

const d3 = window.d3;

export function createSpectrum(root, db, store) {
  const body = root.select(".panel-body");
  const svg = body.append("svg").attr("class", "spectrum");
  const gBand = svg.append("g").attr("class", "band");
  const gStrip = svg.append("g").attr("class", "strip");
  const gMarkers = svg.append("g").attr("class", "marker");
  const gOutline = svg.append("g").attr("class", "range-outlines");
  const gTrack = svg.append("g").attr("class", "track");
  const trackBg = gTrack.append("rect").attr("class", "track-bg").attr("rx", 4);
  const trackLabel = gTrack.append("text").attr("class", "track-label");
  const gBrush = gTrack.append("g").attr("class", "brush");

  const N = db.samples.length;
  const m = { l: 12, r: 12, t: 10, b: 8 };
  const BAND_H = 24, GAP = 6, TRACK_H = 24;
  let W = 0, H = 0, x = d3.scaleLinear(), stripTop = 0, stripH = 0, trackTop = 0;
  let lastState = null, lastDerived = null;

  const brush = d3.brushX().on("brush end", brushed);

  function layout() {
    const r = body.node().getBoundingClientRect();
    if (r.width < m.l + m.r + 10 || r.height < 60) return;   // hidden or collapsed
    W = r.width; H = r.height;
    x = d3.scaleLinear([0, N], [m.l, W - m.r]);
    stripTop = m.t + BAND_H + GAP;
    trackTop = H - m.b - TRACK_H;
    stripH = Math.max(30, trackTop - GAP - stripTop);

    trackBg.attr("x", m.l).attr("y", trackTop).attr("width", W - m.l - m.r).attr("height", TRACK_H);
    trackLabel.attr("x", W / 2).attr("y", trackTop + TRACK_H / 2 + 4).attr("text-anchor", "middle");
    brush.extent([[m.l, trackTop], [W - m.r, trackTop + TRACK_H]]);
    gBrush.call(brush);
    gBrush.selectAll(".handle").attr("rx", 2);
  }

  // ---------- user input ----------
  function brushed(event) {
    if (!event.sourceEvent) return;          // programmatic move: state already set
    let range = null;
    if (event.selection) {
      const [a, b] = event.selection.map(x.invert);
      range = event.type === "end" ? [Math.round(a), Math.round(b)] : [a, b];
      if (range[1] - range[0] < 0.5) range = null;
    }
    if (event.type === "end" && range) gBrush.call(brush.move, range.map(x));
    // Dragging the track always gives a single range (replacing any band combination).
    store.set({ colorRanges: range ? [range] : [] });
  }

  function sampleAt(event) {
    const [px] = d3.pointer(event, svg.node());
    const i = Math.floor(x.invert(px));
    return i >= 0 && i < N ? db.samples[i] : null;
  }

  gStrip
    .on("pointermove", (event) => {
      const s = sampleAt(event);
      if (!s) return;
      if (store.get().hoverSample !== s.sample_id) {
        store.set({ hoverSample: s.sample_id });
        showTip(event, sampleTip(s, db.taxonById.get(s.taxon_id)) +
          `<div class="dim">${t("common.clickSelect")}</div>`);
      } else moveTip(event);
    })
    .on("pointerleave", () => { store.set({ hoverSample: null }); hideTip(); })
    .on("click", (event) => {
      const s = sampleAt(event);
      if (!s) return;
      const cur = store.get().selectedSample;
      store.set({ selectedSample: cur === s.sample_id ? null : s.sample_id });
    });

  // ---------- render ----------
  function update(state, derived) {
    lastState = state; lastDerived = derived;
    if (!W) layout();
    if (!W) return;              // not laid out yet; the ResizeObserver will re-render
    const active = derived.spectrumActive;
    const ranges = state.colorRanges;
    const inRange = (i) => inRanges(ranges, i + 0.5);
    const stubH = Math.max(6, stripH * 0.22);

    // Family bands
    const activeByFam = d3.rollup(db.samples.filter((s) => active.has(s.sample_id)),
      (v) => v.length, (s) => s.hue_family);
    const bands = gBand.selectAll("g.fam").data(db.families, (d) => d.family)
      .join((enter) => {
        const g = enter.append("g").attr("class", "fam");
        g.append("rect").attr("rx", 3);
        g.append("text").attr("text-anchor", "middle");
        return g;
      });
    bands.select("rect")
      .attr("x", (d) => x(d.start) + 0.5).attr("y", m.t)
      .attr("width", (d) => Math.max(1, x(d.end) - x(d.start) - 1)).attr("height", BAND_H)
      .attr("fill", (d) => d.color)
      .attr("opacity", (d) => (activeByFam.get(d.family) ? 1 : 0.35))
      .on("click", (event, d) => {
        const cur = store.get().colorRanges;
        const band = [d.start, d.end];
        let next;
        if (event.shiftKey || event.metaKey || event.ctrlKey) {
          // Toggle this band in the current selection.
          next = coversRange(cur, band) ? subtractRange(cur, band) : addRange(cur, band);
        } else {
          // Plain click: select only this band, or clear if it's already the whole selection.
          const only = cur.length === 1 && cur[0][0] === band[0] && cur[0][1] === band[1];
          next = only ? [] : [band];
        }
        store.set({ colorRanges: next });
      })
      .on("pointerenter", (event, d) => showTip(event,
        `<b>${esc(cat("hue", d.family))}</b><br>${t("spectrum.bandShown", { shown: fmtInt(activeByFam.get(d.family) || 0), total: fmtInt(d.n) })}` +
        (d.family === "neutral" ? "" : `<br><span class="dim">${t("spectrum.hueAngle", { from: Math.round(d.hmin), to: Math.round(d.hmax) })}</span>`) +
        `<br><span class="dim">${t("spectrum.ordered")}</span>` +
        `<br><span class="dim">${t("spectrum.bandClick")}</span>`))
      .on("pointermove", moveTip)
      .on("pointerleave", hideTip);
    bands.select("text")
      .attr("x", (d) => (x(d.start) + x(d.end)) / 2).attr("y", m.t + BAND_H / 2 + 4)
      .attr("fill", (d) => textOn(d.color))
      .text((d) => {
        const w = x(d.end) - x(d.start);
        const name = cat("hue", d.family);
        const label = `${name} ${activeByFam.get(d.family) || 0}/${d.n}`;
        if (w > label.length * 6.2) return label;
        return w > name.length * 6.5 ? name : "";
      });

    // Stripes
    const bw = Math.max(1, x(1) - x(0));
    gStrip.selectAll("rect").data(db.samples, (d) => d.sample_id)
      .join((enter) => enter.append("rect").attr("y", stripTop).attr("height", stripH)
        .attr("fill", (d) => d.hex).attr("fill-opacity", 1))
      .attr("x", (d, i) => x(i))
      .attr("width", bw + 0.4)
      .transition().duration(250)
      .attr("y", (d) => (active.has(d.sample_id) ? stripTop : stripTop + stripH - stubH))
      .attr("height", (d) => (active.has(d.sample_id) ? stripH : stubH))
      .attr("fill", (d) => (active.has(d.sample_id) ? d.hex : d3.lab(d.L, 0, 0).formatHex()))
      .attr("fill-opacity", (d, i) => {
        if (!active.has(d.sample_id)) return 0.45;
        return inRange(i) ? 1 : 0.3;
      });

    // One outline per selected range. The brush can only show a single range, so it is
    // hidden when several bands are combined.
    gOutline.selectAll("rect").data(ranges).join("rect")
      .attr("class", "range-outline").attr("rx", 2)
      .attr("x", (r) => x(r[0])).attr("y", stripTop - 2)
      .attr("width", (r) => Math.max(1, x(r[1]) - x(r[0]))).attr("height", stripH + 4);
    const cur = d3.brushSelection(gBrush.node());
    const want = ranges.length === 1 ? ranges[0].map(x) : null;
    if (!sameRange(cur, want)) gBrush.call(brush.move, want);
    trackLabel.text(t("spectrum.track")).attr("display", ranges.length ? "none" : null);

    highlight(state);
  }

  function highlight(state) {
    if (!lastDerived) return;
    const marks = [];
    if (state.selectedSample != null) marks.push({ id: state.selectedSample, kind: "selected" });
    if (state.hoverSample != null && state.hoverSample !== state.selectedSample) {
      marks.push({ id: state.hoverSample, kind: "hover" });
    }
    const bw = Math.max(1, x(1) - x(0));
    gMarkers.selectAll("g").data(marks, (d) => d.kind)
      .join((enter) => {
        const g = enter.append("g");
        g.append("path");
        g.append("rect").attr("fill", "none");
        return g;
      })
      .each(function (d) {
        const i = db.order.get(d.id);
        const cx = x(i) + bw / 2;
        const g = d3.select(this);
        g.select("path")
          .attr("d", `M${cx - 5},${stripTop - 9} L${cx + 5},${stripTop - 9} L${cx},${stripTop - 2} Z`)
          .attr("fill", d.kind === "selected" ? "#1d1d1f" : "#8b8880");
        g.select("rect")
          .attr("x", x(i) - 1).attr("y", stripTop).attr("width", bw + 2).attr("height", stripH)
          .attr("stroke", d.kind === "selected" ? "#1d1d1f" : "#8b8880").attr("stroke-width", 1.5);
      });

    // Province hover on the map: fade stripes whose taxon isn't recorded there.
    const code = state.hoverRegion;
    gStrip.selectAll("rect")
      .attr("opacity", (d) => (code && !lastDerived.presentIn(d).has(code) ? 0.15 : null));
  }

  new ResizeObserver(() => {
    layout();
    if (lastState) update(lastState, lastDerived);
  }).observe(body.node());

  return { update, highlight };
}

function sameRange(a, b) {
  if (!a && !b) return true;
  if (!a || !b) return false;
  return Math.abs(a[0] - b[0]) < 0.5 && Math.abs(a[1] - b[1]) < 0.5;
}
