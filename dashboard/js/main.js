import { loadData, derive } from "./data.js";
import { createStore, initialState, HOVER_KEYS } from "./store.js";
import { createSpectrum } from "./views/spectrum.js";
import { createMap } from "./views/map.js";
import { createTable } from "./views/table.js";
import { createFilters } from "./views/filters.js";
import { createDetails } from "./views/details.js";
import { esc, fmtInt } from "./util.js";

const d3 = window.d3;

async function main() {
  const loading = d3.select("body").append("div").attr("class", "loading").text("Loading data…");
  let db;
  try {
    db = await loadData();
  } catch (err) {
    loading.html(`Could not load <code>dashboard/data/</code>. Serve the folder over HTTP
      (see README) and run <code>scripts/export_web.py</code> first.<br><small>${esc(err.message)}</small>`);
    throw err;
  }
  loading.remove();
  const store = createStore(initialState(db.meta));
  // Handles for poking at the dashboard from the browser console while developing.
  window.__db = db;
  window.__store = store;
  const views = [
    createFilters(d3.select("#filters"), db, store),
    createSpectrum(d3.select("#spectrum"), db, store),
    createTable(d3.select("#table"), db, store),
    createMap(d3.select("#map"), db, store),
    createDetails(d3.select("#details"), db, store),
    createSelection(db, store),
  ];

  let derived = derive(db, store.get());
  const renderAll = (s) => views.forEach((v) => v.update(s, derived));

  store.subscribe((s, prev) => {
    const changed = Object.keys(s).filter((k) => s[k] !== prev[k]);
    if (changed.every((k) => HOVER_KEYS.has(k))) {
      views.forEach((v) => v.highlight && v.highlight(s, derived));
      return;
    }
    derived = derive(db, s);
    renderAll(s);
  });
  renderAll(store.get());

  d3.select("#btn-reset").on("click", () => store.set(initialState(db.meta)));

  // Esc peels off one layer at a time: sample, colour range, provinces.
  d3.select(window).on("keydown", (event) => {
    if (event.key !== "Escape" || document.querySelector("dialog[open]")) return;
    const s = store.get();
    if (s.selectedSample != null) store.set({ selectedSample: null });
    else if (s.colorRange) store.set({ colorRange: null });
    else if (s.regions.size) store.set({ regions: new Set() });
  });

  const m = db.meta;
  d3.select("#sources-body").html(`<dl>
      <dt>Dye samples</dt><dd>${esc(m.sources.samples)}. ${fmtInt(m.counts.biocolour_records)} records,
        merged to ${fmtInt(m.counts.samples)} samples where the same recipe gave the same colour
        (ΔE*ab ≤ ${m.merge_de}).</dd>
      <dt>Occurrences</dt><dd>${esc(m.sources.occurrences)}${m.gbif_download.total_records
        ? ` (${fmtInt(m.gbif_download.total_records)} records, ${esc(m.gbif_download.created?.slice(0, 10))})` : ""}.
        Only records from ${m.records_since} onward are counted.</dd>
      <dt>Checklist</dt><dd>${esc(m.sources.checklist)}: Finnish names, origin, Red List, protection, habitats, province status</dd>
      <dt>Provinces</dt><dd>${esc(m.sources.boundaries)}</dd>
      <dt>Scope</dt><dd>${fmtInt(m.counts.taxa)} taxa with GBIF records in Finland since ${m.records_since}. Not included:
        ${[...m.not_found_in_finland, ...m.excluded_taxa].map((n) => `<i>${esc(n)}</i>`).join(", ")}</dd>
      <dt>Exported</dt><dd>${esc(m.exported)}</dd>
    </dl>
    <p class="muted">Record counts measure recording effort, not abundance. An unshaded province means
      "not recorded", not "absent".</p>`);
  d3.select("#btn-sources").on("click", () => document.getElementById("sources-dialog").showModal());
}

// "Selected" section of the Global Filters panel: removable chips for each active selection.
function createSelection(db, store) {
  const el = d3.select("#selection");
  const clearAll = d3.select("#btn-clear-selection")
    .on("click", () => store.set({ regions: new Set(), colorRange: null, selectedSample: null }));
  el.on("click", (event) => {
    const b = event.target.closest("button[data-clear]");
    if (!b) return;
    const k = b.dataset.clear;
    if (k === "sample") store.set({ selectedSample: null });
    if (k === "color") store.set({ colorRange: null });
    if (k === "regions") store.set({ regions: new Set() });
  });
  return {
    update(s) {
      const chips = [];
      if (s.regions.size) {
        chips.push(`<span class="chip-active">Provinces: ${[...s.regions].map(esc).join(", ")}
          <button data-clear="regions" title="Clear provinces">×</button></span>`);
      }
      if (s.colorRange) {
        const fams = db.families.filter((f) => f.end > s.colorRange[0] && f.start < s.colorRange[1]);
        chips.push(`<span class="chip-active">${fams.map((f) => `<span class="sw" style="background:${f.color}"></span>`).join("")}
          Colour range <button data-clear="color" title="Clear colour range">×</button></span>`);
      }
      if (s.selectedSample != null) {
        const smp = db.sampleById.get(s.selectedSample);
        chips.push(`<span class="chip-active"><span class="sw" style="background:${smp.hex}"></span>${esc(smp.label)}
          <button data-clear="sample" title="Clear sample">×</button></span>`);
      }
      el.html(chips.length ? chips.join("")
        : `<span class="selection-empty">Click a province, colour band or sample to select it.</span>`);
      clearAll.style("visibility", chips.length ? null : "hidden");
    },
  };
}

main();
