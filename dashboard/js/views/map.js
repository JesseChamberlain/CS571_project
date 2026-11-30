// Province map. Default: a grey choropleth of the filtered set (samples, taxa or records).
// With a colour range: the same choropleth, tinted with the range's mean colour.
// With a selected sample: where that sample's taxon is recorded, in the sample's colour
// (hatched where presence comes from the checklist only). Click provinces to select them.
import { showTip, moveTip, hideTip } from "../tooltip.js";
import { meanColor, recordCount } from "../data.js";
import { esc, fmtInt } from "../util.js";

const d3 = window.d3;
const BASE = "#efeee9";
const NONE = "#e4e2dc";
const RAMP_START = "#dedcd4";
const METRIC_LABEL = { samples: "Samples", taxa: "Taxa", records: "Records (log scale)" };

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
  const gLabels = svg.append("g");
  const gLegend = svg.append("g").attr("class", "legend").attr("transform", "translate(14,14)");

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

  const labels = gLabels.selectAll("text").data(features, (d) => d.properties.code)
    .join("text").attr("class", "label").text((d) => d.properties.code);

  function layout() {
    const r = body.node().getBoundingClientRect();
    if (!r.width || !r.height) return;
    // Leave room at the top-left for the legend (the empty area west of Lapland).
    projection.fitExtent([[16, 16], [r.width - 16, r.height - 16]], db.provinces);
    regions.attr("d", path);
    labels.attr("transform", (d) => {
      const [lx, ly] = projection([d.properties.label_x, d.properties.label_y]);
      return `translate(${lx},${ly})`;
    });
  }

  function regionTip(p) {
    const st = lastDerived?.regionStats.get(p.code);
    const s = lastState;
    let html = `<b>${esc(p.name_fi)}</b> (${esc(p.code)})<br><span class="dim"><i>${esc(p.name_lat)}</i> · ${fmtInt(p.area_km2)} km²</span>`;
    if (st) {
      html += `<br>${fmtInt(st.samples)} samples · ${fmtInt(st.taxa.size)} taxa<br>${fmtInt(st.records)} records`;
    }
    const sel = s?.selectedSample != null ? db.sampleById.get(s.selectedSample) : null;
    if (sel) {
      const row = db.presenceAll.get(sel.taxon_id)?.get(p.code);
      html += `<hr style="border:0;border-top:1px solid #555;margin:5px 0"><i>${esc(sel.sci_name)}</i>: `;
      html += row
        ? `${fmtInt(row.n_records)} records${row.first_year ? ` (${row.first_year}–${row.last_year})` : ""}` +
          (row.source === "checklist" ? "<br><span class=\"dim\">checklist presence only</span>" : "")
        : "not recorded";
    }
    html += `<br><span class="dim">Click to ${s?.regions.has(p.code) ? "deselect" : "select"}</span>`;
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
    const metric = state.mapMetric;
    const value = (code) => {
      const st = derived.regionStats.get(code);
      return metric === "taxa" ? st.taxa.size : st[metric];
    };
    const values = db.regionCodes.map(value).filter((v) => v > 0);
    const max = d3.max(values) || 1;
    // Most taxa occur in most provinces, so a 0-based scale is nearly uniform. Stretch the
    // ramp over the observed range instead; the legend shows the actual min and max.
    const min = Math.min(d3.min(values) ?? 0, max - 1);
    // Grey by default; tinted with the selected colours when a colour range is active.
    let end = "#2f2f2c";
    if (state.colorRange && derived.mapSet.length) {
      const c = d3.lab(meanColor(derived.mapSet));
      c.l = Math.min(c.l, 48);
      end = c.formatHex();
    }
    const interp = d3.interpolateLab(RAMP_START, end);
    const scale = metric === "records"
      ? d3.scaleSequentialLog(interp).domain([Math.max(1, min), Math.max(10, max)]).clamp(true)
      : d3.scaleSequential(interp).domain([min, max]).clamp(true);
    regions.attr("fill", (d) => {
      const v = value(d.properties.code);
      return v > 0 ? scale(v) : NONE;
    });
    legendRamp(METRIC_LABEL[metric] + (state.colorRange ? " · colour range" : ""), scale,
      scale.domain()[0], scale.domain()[1]);
  }

  function renderTaxon(state, derived, sample) {
    const present = derived.presence.get(sample.taxon_id) || new Map();
    const f = state.filters;
    const counts = [...present.values()].map((r) => recordCount(r, f));
    const max = d3.max(counts) || 1;
    const op = d3.scaleLog([1, Math.max(2, max)], [0.35, 1]).clamp(true);
    hatchLine.attr("stroke", sample.hex);
    regions.attr("fill", (d) => {
      const row = present.get(d.properties.code);
      if (!row) return NONE;
      if (recordCount(row, f) === 0) return "url(#hatch)";
      return d3.interpolateLab(BASE, sample.hex)(op(recordCount(row, f)));
    });
    legendTaxon(sample, present.size);
  }

  function legendRamp(title, scale, lo, hi) {
    gLegend.selectAll("*").remove();
    gLegend.append("text").attr("class", "title").attr("y", 0).text(title);
    const w = 150;
    const stops = d3.range(0, 1.0001, 0.1);
    const domain = scale.domain();
    const isLog = typeof scale.base === "function";
    gradient.selectAll("stop").data(stops).join("stop")
      .attr("offset", (t) => `${t * 100}%`)
      .attr("stop-color", (t) => scale(isLog
        ? Math.exp(Math.log(domain[0]) + t * (Math.log(domain[1]) - Math.log(domain[0])))
        : domain[0] + t * (domain[1] - domain[0])));
    gLegend.append("rect").attr("y", 8).attr("width", w).attr("height", 10).attr("rx", 2)
      .attr("fill", "url(#legend-grad)").attr("stroke", "#cfccc3");
    gLegend.append("text").attr("y", 32).text(fmtInt(lo));
    gLegend.append("text").attr("x", w).attr("y", 32).attr("text-anchor", "end").text(fmtInt(hi));
  }

  function legendTaxon(sample, n) {
    gLegend.selectAll("*").remove();
    gLegend.append("text").attr("class", "title").text(`Where ${sample.sci_name} is recorded`);
    gLegend.append("text").attr("y", 15).text(`${n} of ${db.regionCodes.length} provinces`);
    const items = [
      { label: "records (more = darker)", fill: sample.hex },
      { label: "checklist only", fill: "url(#hatch)" },
      { label: "not recorded", fill: NONE },
    ];
    const g = gLegend.selectAll("g.item").data(items).join("g").attr("class", "item")
      .attr("transform", (d, i) => `translate(0,${26 + i * 17})`);
    g.append("rect").attr("width", 14).attr("height", 12).attr("rx", 2)
      .attr("fill", (d) => d.fill).attr("stroke", "#cfccc3");
    g.append("text").attr("x", 20).attr("y", 10).text((d) => d.label);
  }

  function highlight(state) {
    const linkedSample = state.hoverSample != null && state.hoverSample !== state.selectedSample
      ? db.sampleById.get(state.hoverSample) : null;
    const linked = linkedSample ? lastDerived.presentIn(linkedSample) : new Map();
    regions
      .classed("selected", (d) => state.regions.has(d.properties.code))
      .classed("hover", (d) => state.hoverRegion === d.properties.code)
      .classed("linked", (d) => linked.has(d.properties.code))
      .style("stroke", (d) => (linked.has(d.properties.code) && !state.regions.has(d.properties.code)
        ? linkedSample.hex : null));
    regions.filter(".linked").raise();
    regions.filter(".hover").raise();
    regions.filter(".selected").raise();
  }

  new ResizeObserver(() => { if (lastState) update(lastState, lastDerived); }).observe(body.node());

  // Header controls
  const metricSel = d3.select("#map-metric").on("change", (e) => store.set({ mapMetric: e.target.value }));
  const modeBtns = d3.selectAll("#region-mode button")
    .on("click", (e) => store.set({ regionMode: e.currentTarget.dataset.mode }));
  d3.select("#btn-clear-regions").on("click", () => store.set({ regions: new Set() }));
  const baseUpdate = update;
  function updateWithControls(state, derived) {
    metricSel.property("value", state.mapMetric);
    modeBtns.classed("active", function () { return this.dataset.mode === state.regionMode; });
    baseUpdate(state, derived);
  }

  return { update: updateWithControls, highlight };
}
