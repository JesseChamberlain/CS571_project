// Colour spectrum: every sample is one stripe, grouped by hue family (each family's width
// is proportional to its sample count) and ordered muted -> vivid inside it (see data.js). Samples outside the global
// filters / province selection shrink to a grey (lightness-only) stub.
// Colour selection (a list of ranges, see data.js):
//   - click a family band to select it; shift/cmd/ctrl-click adds or removes bands
//   - the track below the strip has one slider per selected range: drag a slider to move it,
//     drag its edges to resize, double-click to remove. Sliders that meet merge on release.
//   - drag on empty track for a new range (replaces the selection; with shift, adds to it);
//     click empty track to clear.
import { showTip, moveTip, hideTip } from "../tooltip.js";
import { inRanges, addRange, subtractRange, coversRange, normalizeRanges } from "../data.js";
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
  const HANDLE_W = 6, MIN_W = 1;     // handle width (px); smallest range (samples)
  // While a slider is being dragged: { list, idx } holds the unmerged ranges, so the dragged
  // slider keeps its handles even when it overlaps another. Merged into the state on release.
  let drag = null;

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
  }

  // ---------- user input: track sliders ----------
  const posAt = (event) => Math.max(0, Math.min(N, x.invert(event.x)));
  const additive = (event) => event.sourceEvent && (event.sourceEvent.shiftKey ||
    event.sourceEvent.metaKey || event.sourceEvent.ctrlKey);

  // Live update while dragging (fractional, merged for filtering only).
  function pushDrag() {
    store.set({ colorRanges: normalizeRanges(drag.list.filter(([a, b]) => b - a > 0)) });
  }
  // Release: snap to whole samples, merge overlapping/touching sliders.
  function commitDrag() {
    const list = drag.list.map(([a, b]) => [Math.round(a), Math.round(b)]).filter(([a, b]) => b - a >= MIN_W);
    drag = null;
    store.set({ colorRanges: normalizeRanges(list) });
  }

  // Empty track: drag out a new range (replacing the selection, or adding with shift);
  // a plain click without dragging clears the selection.
  let newStart = 0, moved = false;
  // d3.drag ignores ctrl-drags by default; allow them (ctrl = add, like shift/cmd).
  const primaryButton = (event) => !event.button;
  trackBg.call(d3.drag().container(svg.node()).filter(primaryButton)
    .on("start", (event) => {
      newStart = posAt(event); moved = false;
      const base = additive(event) ? store.get().colorRanges.map((r) => r.slice()) : [];
      drag = { list: [...base, [newStart, newStart]], idx: base.length };
    })
    .on("drag", (event) => {
      moved = true;
      const p = posAt(event);
      drag.list[drag.idx] = [Math.min(newStart, p), Math.max(newStart, p)];
      pushDrag();
    })
    .on("end", (event) => {
      if (moved) return commitDrag();
      drag = null;
      if (!additive(event)) store.set({ colorRanges: [] });
      else update(lastState, lastDerived);   // shift-click on empty track: no change
    }));

  // Existing slider: drag the body to move it, an edge handle to resize it.
  function sliderDrag(part) {
    let offset = 0;
    return d3.drag().container(svg.node()).filter(primaryButton)
      .on("start", (event, d) => {
        const list = (drag?.list ?? store.get().colorRanges).map((r) => r.slice());
        drag = { list, idx: d.i };
        offset = posAt(event) - list[d.i][0];
      })
      .on("drag", (event) => {
        const r = drag.list[drag.idx], p = posAt(event);
        if (part === "move") {
          const w = r[1] - r[0];
          const a = Math.max(0, Math.min(N - w, p - offset));
          drag.list[drag.idx] = [a, a + w];
        } else if (part === "w") drag.list[drag.idx] = [Math.min(p, r[1] - MIN_W), r[1]];
        else drag.list[drag.idx] = [r[0], Math.max(p, r[0] + MIN_W)];
        pushDrag();
      })
      .on("end", commitDrag);
  }
  const moveDrag = sliderDrag("move"), wDrag = sliderDrag("w"), eDrag = sliderDrag("e");

  function renderSliders(list) {
    const data = list.map((r, i) => ({ r, i }));
    const g = gBrush.selectAll("g.slider").data(data, (d) => d.i)
      .join((enter) => {
        const s = enter.append("g").attr("class", "slider");
        s.append("rect").attr("class", "selection").call(moveDrag)
          .on("dblclick", (event, d) => {
            store.set({ colorRanges: normalizeRanges(store.get().colorRanges.filter((_, j) => j !== d.i)) });
          });
        s.append("rect").attr("class", "handle handle--w").attr("rx", 2).call(wDrag);
        s.append("rect").attr("class", "handle handle--e").attr("rx", 2).call(eDrag);
        return s;
      });
    // Child rects need the slider's current datum (d3 copies it only on append).
    g.each(function (d) { d3.select(this).selectAll("rect").datum(d); });
    g.select(".selection")
      .attr("x", (d) => x(d.r[0])).attr("y", trackTop)
      .attr("width", (d) => Math.max(1, x(d.r[1]) - x(d.r[0]))).attr("height", TRACK_H);
    g.select(".handle--w")
      .attr("x", (d) => x(d.r[0]) - HANDLE_W / 2).attr("y", trackTop)
      .attr("width", HANDLE_W).attr("height", TRACK_H);
    g.select(".handle--e")
      .attr("x", (d) => x(d.r[1]) - HANDLE_W / 2).attr("y", trackTop)
      .attr("width", HANDLE_W).attr("height", TRACK_H);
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

    // One outline and one track slider per selected range. Mid-drag, show the unmerged
    // list so the dragged slider and its outline follow the pointer.
    const shown = drag ? drag.list.filter(([a, b]) => b - a > 0) : ranges;
    gOutline.selectAll("rect").data(shown).join("rect")
      .attr("class", "range-outline").attr("rx", 2)
      .attr("x", (r) => x(r[0])).attr("y", stripTop - 2)
      .attr("width", (r) => Math.max(1, x(r[1]) - x(r[0]))).attr("height", stripH + 4);
    renderSliders(drag ? drag.list : ranges);
    trackLabel.text(t("spectrum.track")).attr("display", shown.length ? "none" : null);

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
