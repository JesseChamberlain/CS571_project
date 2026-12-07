// Province map. Default: a grey choropleth of how many dye taxa matching the filters are
// recorded in each province. With a colour range: the same, tinted with the range's mean colour.
// With a selected sample: where that sample's taxon is recorded, in the sample's colour
// (hatched where presence comes from the checklist only). Click provinces to select them.
// Selected, hovered and sample-linked provinces get white-cased outlines; swatches west of
// the coast compare the selected and hovered sample colours.
import { showTip, moveTip, hideTip } from "../tooltip.js";
import { meanColor, recordCount } from "../data.js";
import { esc, fmtInt } from "../util.js";
import { t } from "../i18n.js";

const d3 = window.d3;
const BASE = "#efeee9";
const NONE = "#e4e2dc";
const RAMP_START = "#dedcd4";
// Screen-pixel offsets for labels whose province is too narrow to hold a badge; these get a
// short leader line back to the province's label point.
const LABEL_OFFSET = { LK: [22, -6] };
const OUTLINE_ORDER = { linked: 0, hover: 1, selected: 2 };   // later draws on top
const SWATCH = { w: 44, h: 30 };

export function createMap(root, db, store) {
  const body = root.select(".panel-body");
  const svg = body.append("svg").attr("class", "map");
  const defs = svg.append("defs");
  const hatch = defs.append("pattern").attr("id", "hatch")
    .attr("patternUnits", "userSpaceOnUse").attr("width", 6).attr("height", 6)
    .attr("patternTransform", "rotate(45)");
  hatch.append("rect").attr("width", 6).attr("height", 6).attr("fill", BASE);
  const hatchLine = hatch.append("line").attr("x1", 0).attr("y1", 0).attr("x2", 0).attr("y2", 6)
    .attr("stroke-width", 3);
  const gradient = defs.append("linearGradient").attr("id", "legend-grad");

  const gRegions = svg.append("g");
  // Highlight outlines live on their own layers: every white casing first, then every
  // coloured line, so an outline stays visible on any fill and casings never cover lines.
  const gCasing = svg.append("g").attr("class", "outline-casing");
  const gOutline = svg.append("g").attr("class", "outline");
  const gLabels = svg.append("g");
  const gLegend = svg.append("g").attr("class", "legend").attr("transform", "translate(14,14)");
  // Selected vs hovered sample colours, stacked so they can be compared directly.
  const gCompare = svg.append("g").attr("class", "legend compare");
  let compareBox = { x: 14, y: 110, w: 180 };
  const caption = d3.select("#map-caption");

  const features = db.provinces.features;
  const projection = d3.geoIdentity().reflectY(true);
  const path = d3.geoPath(projection);
  let lastState = null, lastDerived = null;

  const regions = gRegions.selectAll("path").data(features, (d) => d.properties.code)
    .join("path").attr("class", "region")
    .on("click", (event, d) => {
      const code = d.properties.code;
      const next = new Set(store.get().regions);
      next.has(code) ? next.delete(code) : next.add(code);
      store.set({ regions: next });
    })
    .on("pointerenter", (event, d) => {
      store.set({ hoverRegion: d.properties.code });
      showTip(event, regionTip(d.properties));
    })
    .on("pointermove", moveTip)
    .on("pointerleave", () => { store.set({ hoverRegion: null }); hideTip(); });

  const labels = gLabels.selectAll("g").data(features, (d) => d.properties.code)
    .join("g").attr("class", "label");
  labels.filter((d) => LABEL_OFFSET[d.properties.code]).append("line").attr("class", "leader")
    .attr("x1", 0).attr("y1", 0)
    .attr("x2", (d) => -LABEL_OFFSET[d.properties.code][0])
    .attr("y2", (d) => -LABEL_OFFSET[d.properties.code][1]);
  labels.append("rect").attr("class", "badge").attr("rx", 4);
  labels.append("text").text((d) => d.properties.code);

  // Fit each badge to its text (font size comes from CSS, so measure after rendering).
  function sizeBadges() {
    labels.each(function () {
      const b = this.querySelector("text").getBBox();
      if (!b.width) return;
      d3.select(this).select("rect")
        .attr("x", b.x - 4).attr("y", b.y - 1)
        .attr("width", b.width + 8).attr("height", b.height + 2);
    });
  }

  function layout() {
    const r = body.node().getBoundingClientRect();
    if (!r.width || !r.height) return;
    // Leave room at the top-left for the legend (the empty area west of Lapland).
    projection.fitExtent([[16, 16], [r.width - 16, r.height - 16]], db.provinces);
    regions.attr("d", path);
    labels.attr("transform", (d) => {
      const [lx, ly] = projection([d.properties.label_x, d.properties.label_y]);
      const [dx, dy] = LABEL_OFFSET[d.properties.code] || [0, 0];
      return `translate(${lx + dx},${ly + dy})`;
    });
    sizeBadges();
    // Compare swatches go in the open water west of PeP, below the legend.
    const pep = path.bounds(features.find((f) => f.properties.code === "PeP"));
    compareBox = { x: 14, y: Math.max(110, pep[0][1] + 8), w: pep[0][0] - 14 - 12 };
  }

  function renderCompare(state) {
    const pick = (id) => (id != null ? db.sampleById.get(id) : null);
    const sel = pick(state.selectedSample);
    const hov = state.hoverSample !== state.selectedSample ? pick(state.hoverSample) : null;
    const items = [sel && { kind: "selected", title: t("map.selected"), s: sel },
      hov && { kind: "hovered", title: t("map.hovered"), s: hov }].filter(Boolean);

    gCompare.attr("transform", `translate(${compareBox.x},${compareBox.y})`);
    const g = gCompare.selectAll("g.item").data(items, (d) => d.kind)
      .join((enter) => {
        const e = enter.append("g").attr("class", "item");
        e.append("rect").attr("class", "cmp-swatch").attr("width", SWATCH.w).attr("height", SWATCH.h);
        e.append("text").attr("class", "kind").attr("x", SWATCH.w + 8).attr("y", 12);
        e.append("text").attr("class", "name").attr("x", SWATCH.w + 8).attr("y", 25);
        return e;
      })
      .attr("transform", (d, i) => `translate(0,${i * SWATCH.h})`);
    g.select(".cmp-swatch").attr("fill", (d) => d.s.hex);
    g.select(".kind").text((d) => `${d.title.toUpperCase()} · ${d.s.hex}`);
    const maxText = compareBox.w - SWATCH.w - 8;
    g.select(".name").each(function (d) { fitText(this, d.s.label, maxText); });
    // One frame around the stack, so the two swatches read as a single comparison.
    gCompare.selectAll("rect.frame").data(items.length ? [items.length] : []).join("rect")
      .attr("class", "frame").attr("width", SWATCH.w).attr("height", (n) => n * SWATCH.h).attr("rx", 2)
      .raise();
  }

  // Set text, trimming with an ellipsis until it fits maxWidth (hidden if there's no room).
  function fitText(node, text, maxWidth) {
    node.textContent = maxWidth > 30 ? text : "";
    if (maxWidth <= 30) return;
    let s = text;
    while (s.length > 1 && node.getComputedTextLength() > maxWidth) {
      s = s.slice(0, -1);
      node.textContent = `${s.trimEnd()}…`;
    }
  }

  function regionTip(p) {
    const st = lastDerived?.regionStats.get(p.code);
    const s = lastState;
    let html = `<b>${esc(p.name_fi)}</b> (${esc(p.code)})<br><span class="dim"><i>${esc(p.name_lat)}</i> · ${fmtInt(p.area_km2)} km²</span>`;
    if (st) {
      html += `<br>${t("map.tipCounts", { taxa: fmtInt(st.taxa.size), samples: fmtInt(st.samples) })}`;
    }
    const sel = s?.selectedSample != null ? db.sampleById.get(s.selectedSample) : null;
    if (sel) {
      const row = db.presenceAll.get(sel.taxon_id)?.get(p.code);
      html += `<hr style="border:0;border-top:1px solid #555;margin:5px 0"><i>${esc(sel.sci_name)}</i>: `;
      html += row
        ? `${t("common.records", { n: fmtInt(row.n_records) })}${row.last_year ? ` (${t("common.latest", { year: row.last_year })})` : ""}` +
          (row.source === "checklist" ? `<br><span class="dim">${t("common.checklistOnly")}</span>` : "")
        : t("common.notRecorded");
    }
    html += `<br><span class="dim">${t(s?.regions.has(p.code) ? "common.clickDeselect" : "common.clickSelect")}</span>`;
    return html;
  }

  function update(state, derived) {
    lastState = state; lastDerived = derived;
    layout();
    const sel = state.selectedSample != null ? db.sampleById.get(state.selectedSample) : null;
    if (sel) renderTaxon(state, derived, sel);
    else renderChoropleth(state, derived);
    labels.classed("selected", (d) => state.regions.has(d.properties.code));
    highlight(state);
  }

  function renderChoropleth(state, derived) {
    const value = (code) => derived.regionStats.get(code).taxa.size;
    const values = db.regionCodes.map(value).filter((v) => v > 0);
    const max = d3.max(values) || 1;
    // Most taxa occur in most provinces, so a 0-based scale is nearly uniform. Stretch the
    // ramp over the observed range instead; the legend shows the actual min and max.
    const min = Math.min(d3.min(values) ?? 0, max - 1);
    // Grey by default; tinted with the selected colours when a colour range is active.
    let end = "#2f2f2c";
    if (state.colorRanges.length && derived.mapSet.length) {
      const c = d3.lab(meanColor(derived.mapSet));
      c.l = Math.min(c.l, 48);
      end = c.formatHex();
    }
    const scale = d3.scaleSequential(d3.interpolateLab(RAMP_START, end)).domain([min, max]).clamp(true);
    regions.attr("fill", (d) => {
      const v = value(d.properties.code);
      return v > 0 ? scale(v) : NONE;
    });
    caption.text(t(state.colorRanges.length ? "map.captionColour" : "map.captionFilters"));
    legendRamp(t("map.legendRamp"), scale, min, max);
  }

  function renderTaxon(state, derived, sample) {
    const present = derived.presence.get(sample.taxon_id) || new Map();
    const counts = [...present.values()].map(recordCount);
    const max = d3.max(counts) || 1;
    const op = d3.scaleLog([1, Math.max(2, max)], [0.35, 1]).clamp(true);
    hatchLine.attr("stroke", sample.hex);
    regions.attr("fill", (d) => {
      const row = present.get(d.properties.code);
      if (!row) return NONE;
      if (recordCount(row) === 0) return "url(#hatch)";
      return d3.interpolateLab(BASE, sample.hex)(op(recordCount(row)));
    });
    caption.html(t("map.captionTaxon", { name: esc(sample.sci_name) }));
    legendTaxon(sample, present.size);
  }

  function legendRamp(title, scale, lo, hi) {
    gLegend.selectAll("*").remove();
    gLegend.append("text").attr("class", "title").attr("y", 0).text(title);
    const w = 150;
    const stops = d3.range(0, 1.0001, 0.1);
    const [d0, d1] = scale.domain();
    gradient.selectAll("stop").data(stops).join("stop")
      .attr("offset", (f) => `${f * 100}%`)
      .attr("stop-color", (f) => scale(d0 + f * (d1 - d0)));
    gLegend.append("rect").attr("y", 8).attr("width", w).attr("height", 10).attr("rx", 2)
      .attr("fill", "url(#legend-grad)").attr("stroke", "#cfccc3");
    gLegend.append("text").attr("y", 32).text(fmtInt(lo));
    gLegend.append("text").attr("x", w).attr("y", 32).attr("text-anchor", "end").text(fmtInt(hi));
  }

  function legendTaxon(sample, n) {
    gLegend.selectAll("*").remove();
    gLegend.append("text").attr("class", "title").text(t("map.legendProvinces", { n, total: db.regionCodes.length }));
    const items = [
      { label: t("map.legendRecords"), fill: sample.hex },
      { label: t("map.legendChecklist"), fill: "url(#hatch)" },
      { label: t("map.legendNone"), fill: NONE },
    ];
    const g = gLegend.selectAll("g.item").data(items).join("g").attr("class", "item")
      .attr("transform", (d, i) => `translate(0,${12 + i * 17})`);
    g.append("rect").attr("width", 14).attr("height", 12).attr("rx", 2)
      .attr("fill", (d) => d.fill).attr("stroke", "#cfccc3");
    g.append("text").attr("x", 20).attr("y", 10).text((d) => d.label);
  }

  function highlight(state) {
    const linkedSample = state.hoverSample != null && state.hoverSample !== state.selectedSample
      ? db.sampleById.get(state.hoverSample) : null;
    const linked = linkedSample ? lastDerived.presentIn(linkedSample) : new Map();
    const kind = (code) => (state.regions.has(code) ? "selected"
      : state.hoverRegion === code ? "hover" : linked.has(code) ? "linked" : null);
    const marked = features
      .map((d) => ({ d, kind: kind(d.properties.code) }))
      .filter((m) => m.kind)
      .sort((a, b) => OUTLINE_ORDER[a.kind] - OUTLINE_ORDER[b.kind]);
    for (const layer of [gCasing, gOutline]) {
      layer.selectAll("path").data(marked, (m) => m.d.properties.code).join("path")
        .attr("class", (m) => m.kind)
        .attr("d", (m) => path(m.d))
        .order();
    }
    gOutline.selectAll("path").style("stroke", (m) => (m.kind === "linked" ? linkedSample.hex : null));
    renderCompare(state);
  }

  new ResizeObserver(() => { if (lastState) update(lastState, lastDerived); }).observe(body.node());

  d3.select("#btn-clear-regions").on("click", () => store.set({ regions: new Set() }));

  return { update, highlight };
}
