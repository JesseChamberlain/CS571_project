import { loadData, derive } from "./data.js";
import { createStore, initialState, HOVER_KEYS } from "./store.js";
import { createSpectrum } from "./views/spectrum.js";
import { createMap } from "./views/map.js";
import { createTable } from "./views/table.js";
import { createFilters } from "./views/filters.js";
import { createDetails } from "./views/details.js";
import { esc, fmtInt } from "./util.js";
import { t, getLang, setLang, applyStatic } from "./i18n.js";

const d3 = window.d3;

async function main() {
  applyStatic();
  const loading = d3.select("body").append("div").attr("class", "loading").text(t("app.loading"));
  let db;
  try {
    db = await loadData();
  } catch (err) {
    loading.html(`Could not load <code>dashboard/data/</code>. Serve the folder over HTTP
      (see README) and run <code>scripts/export_web.py</code> first.<br><small>${esc(err.message)}</small>`);
    throw err;
  }
  loading.remove();
  // `lang` lives in the store so switching language re-renders every view. initialState()
  // leaves it out, so Reset all keeps the chosen language.
  const store = createStore({ ...initialState(db.meta), lang: getLang() });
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
    createSources(db),
    createLangToggle(store),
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

  d3.select("#btn-sources").on("click", () => document.getElementById("sources-dialog").showModal());
}

// EN | FI switch in the header.
function createLangToggle(store) {
  const buttons = d3.selectAll("#lang-toggle button")
    .on("click", function () {
      const next = this.dataset.lang;
      if (next === getLang()) return;
      setLang(next);                 // translate static markup first...
      store.set({ lang: next });     // ...then re-render every view
    });
  return {
    update() {
      buttons.classed("active", function () { return this.dataset.lang === getLang(); })
        .attr("aria-pressed", function () { return this.dataset.lang === getLang(); });
    },
  };
}

// Sources dialog body (re-rendered so it follows the language).
function createSources(db) {
  const m = db.meta;
  const el = d3.select("#sources-body");
  return {
    update() {
      const occ = m.gbif_download.total_records
        ? ` (${t("sources.occurrencesCount", { n: fmtInt(m.gbif_download.total_records), date: esc(m.gbif_download.created?.slice(0, 10)) })})`
        : "";
      el.html(`<dl>
        <dt>${t("sources.samples")}</dt><dd>${t("sources.samplesText", {
          source: esc(m.sources.samples), records: fmtInt(m.counts.biocolour_records),
          samples: fmtInt(m.counts.samples), de: m.merge_de })}</dd>
        <dt>${t("sources.occurrences")}</dt><dd>${esc(m.sources.occurrences)}${occ}.
          ${t("sources.occurrencesSince", { year: m.records_since })}</dd>
        <dt>${t("sources.checklist")}</dt><dd>${t("sources.checklistText", { source: esc(m.sources.checklist) })}</dd>
        <dt>${t("sources.provinces")}</dt><dd>${esc(m.sources.boundaries)}</dd>
        <dt>${t("sources.scope")}</dt><dd>${t("sources.scopeText", {
          n: fmtInt(m.counts.taxa), year: m.records_since,
          list: [...m.not_found_in_finland, ...m.excluded_taxa].map((n) => `<i>${esc(n)}</i>`).join(", ") })}</dd>
        <dt>${t("sources.exported")}</dt><dd>${esc(m.exported)}</dd>
      </dl>
      <p class="muted">${t("sources.note")}</p>`);
    },
  };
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
        chips.push(`<span class="chip-active">${t("filters.chipProvinces", { list: [...s.regions].map(esc).join(", ") })}
          <button data-clear="regions" title="${t("filters.clearProvinces")}">×</button></span>`);
      }
      if (s.colorRange) {
        const fams = db.families.filter((f) => f.end > s.colorRange[0] && f.start < s.colorRange[1]);
        chips.push(`<span class="chip-active">${fams.map((f) => `<span class="sw" style="background:${f.color}"></span>`).join("")}
          ${t("filters.chipColour")} <button data-clear="color" title="${t("filters.clearColour")}">×</button></span>`);
      }
      if (s.selectedSample != null) {
        const smp = db.sampleById.get(s.selectedSample);
        chips.push(`<span class="chip-active"><span class="sw" style="background:${smp.hex}"></span>${esc(smp.label)}
          <button data-clear="sample" title="${t("filters.clearSample")}">×</button></span>`);
      }
      el.html(chips.length ? chips.join("")
        : `<span class="selection-empty">${t("filters.empty")}</span>`);
      clearAll.style("visibility", chips.length ? null : "hidden");
    },
  };
}

main();
