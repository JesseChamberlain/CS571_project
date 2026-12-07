// Details on demand. Three modes, most specific first:
//   sample selected   -> colour, sample, taxon, provinces, similar colours (ΔE)
//   province(s) chosen -> province facts, palette and top taxa per province
//   nothing selected  -> summary of the current filtered state
import { deltaE, recordCount } from "../data.js";
import { esc, orMissing, fmtInt, fmtNum, paletteSvg, textOn } from "../util.js";
import { t, cat, getLang } from "../i18n.js";

const d3 = window.d3;
const N_SIMILAR = 8;

export function createDetails(root, db, store) {
  const body = root.select(".panel-body").append("div").attr("class", "details");
  const title = d3.select("#details-title");

  // One delegated click handler for everything rendered as HTML below.
  body.on("click", (event) => {
    const el = event.target.closest("[data-sample],[data-region],[data-taxon],[data-action]");
    if (!el) return;
    const st = store.get();
    // Clicking a similar-colour tile selects it; the panel re-renders under the pointer, so
    // clear the hover here (no pointerout will fire for the removed tile).
    if (el.dataset.sample) store.set({ selectedSample: +el.dataset.sample, hoverSample: null });
    else if (el.dataset.region) {
      const next = new Set(st.regions);
      next.has(el.dataset.region) ? next.delete(el.dataset.region) : next.add(el.dataset.region);
      store.set({ regions: next });
    } else if (el.dataset.taxon) {
      const id = +el.dataset.taxon;
      const s = lastDerived.visible.find((d) => d.taxon_id === id) || db.samples.find((d) => d.taxon_id === id);
      if (s) store.set({ selectedSample: s.sample_id });
    } else if (el.dataset.action === "clear-sample") store.set({ selectedSample: null });
    else if (el.dataset.action === "clear-regions") store.set({ regions: new Set() });
    else if (el.dataset.action === "clear-color") store.set({ colorRange: null });
  });

  // Hovering a similar-colour tile hovers that sample everywhere (map colour cards and
  // outlines, table row, spectrum marker), the same as hovering it in the table.
  const TILE = ".similar [data-sample]";
  body.on("pointerover", (event) => {
    const el = event.target.closest(TILE);
    if (el && store.get().hoverSample !== +el.dataset.sample) store.set({ hoverSample: +el.dataset.sample });
  });
  body.on("pointerout", (event) => {
    const el = event.target.closest(TILE);
    if (el && !el.contains(event.relatedTarget)) store.set({ hoverSample: null });
  });

  let lastDerived = null;

  // Mark the tile of a sample hovered in any view.
  function highlight(state) {
    body.selectAll(TILE).each(function () {
      this.classList.toggle("hovered", +this.dataset.sample === state.hoverSample);
    });
  }

  function update(state, derived) {
    lastDerived = derived;
    if (state.selectedSample != null) {
      title.text(t("details.sample"));
      body.html(sampleHtml(db.sampleById.get(state.selectedSample), state, derived));
    } else if (state.regions.size) {
      title.text(state.regions.size === 1 ? t("details.province") : t("details.nProvinces", { n: state.regions.size }));
      body.html(regionsHtml(state, derived));
    } else {
      title.text(t("details.overview"));
      body.html(overviewHtml(state, derived));
    }
    highlight(state);
  }

  // ---------- sample ----------
  function sampleHtml(s, state, derived) {
    const tx = db.taxonById.get(s.taxon_id);
    const present = derived.presence.get(s.taxon_id) || new Map();
    const hidden = !derived.visibleIds.has(s.sample_id);
    const similar = derived.filtered
      .filter((d) => d.sample_id !== s.sample_id)
      .map((d) => ({ d, e: deltaE(s, d) }))
      .sort((a, b) => a.e - b.e)
      .slice(0, N_SIMILAR);

    const regionChips = db.regionCodes.filter((c) => present.has(c)).map((c) => {
      const row = present.get(c);
      const n = recordCount(row);
      const p = db.provinceByCode.get(c);
      return `<button type="button" class="region-chip ${n === 0 ? "checklist" : ""} ${state.regions.has(c) ? "sel" : ""}"
        data-region="${esc(c)}" title="${esc(p.name_fi)}: ${n ? t("common.records", { n: fmtInt(n) }) : t("common.checklistOnly")}">${esc(c)}</button>`;
    }).join("");

    // Finnish interface leads with the Finnish name; English keeps the scientific name first.
    const names = getLang() === "fi"
      ? [tx.name_fi && `<b>${esc(tx.name_fi)}</b>`, `<i>${esc(s.sci_name)}</i>`]
      : [`<i>${esc(s.sci_name)}</i>`, tx.name_fi && esc(tx.name_fi), tx.common_names && esc(tx.common_names)];

    return `
      <div class="big-swatch" style="background:${s.hex};color:${textOn(s.hex)}">${esc(s.hex)}</div>
      <h3>${esc(s.label)}</h3>
      <div class="sub">${names.filter(Boolean).join(" · ")}</div>
      ${hidden ? `<div class="note">${t("details.hidden")}</div>` : ""}
      ${s.qc_flag ? `<div class="note">${t("details.qc", { flag: esc(s.qc_flag) })}</div>` : ""}
      ${tx.note ? `<div class="note">${esc(tx.note)}</div>` : ""}

      <div class="section"><div class="section-title">${t("details.colour")}</div>
        <dl>
          <dt>${t("details.hue")}</dt><dd>${esc(cat("hue", s.hue_family))}</dd>
          <dt>CIELAB</dt><dd>L* ${fmtNum(s.L)} · a* ${fmtNum(s.a)} · b* ${fmtNum(s.b)}</dd>
          <dt>${t("details.chroma")}</dt><dd>C* ${fmtNum(s.C)} · h° ${fmtNum(s.h)}</dd>
          <dt>Hex</dt><dd>${esc(s.hex)}</dd>
        </dl></div>

      <div class="section"><div class="section-title">${t("details.sampleSection")}</div>
        <dl>
          <dt>${t("details.mordant")}</dt><dd>${esc(cat("mordant", s.mordant_group))}${s.mordant_raw ? ` <span class="muted">(${esc(s.mordant_raw)})</span>` : ""}</dd>
          <dt>${t("details.part")}</dt><dd>${orMissing(cat("part", s.part))}${s.state ? `, ${esc(cat("state", s.state))}` : ""}</dd>
          <dt>${t("details.fiber")}</dt><dd>${orMissing(cat("fiber", s.fiber_class))}</dd>
          <dt>${t("details.ratio")}</dt><dd>${orMissing(s.plant_to_fiber_ratio)}${s.is_mixed_dye ? ` · ${t("details.mixed")}` : ""}</dd>
        </dl></div>

      <div class="section"><div class="section-title"><span>${t("details.bioRecords")}</span>
        <span>${s.n_replicates > 1 ? t("details.mergedCount", { n: s.n_replicates, de: fmtNum(s.replicate_de) }) : t("details.oneRecord")}</span></div>
        <div class="replicates">${s.replicates.map((r) => `
          <a href="${esc(r.url)}" target="_blank" rel="noopener" title="${t("details.openRecord", { id: r.sample_id })}">
            <span class="sw" style="background:${r.hex}"></span>#${r.sample_id}
            <span class="muted">${r.sample_id === s.sample_id ? t("details.shown") : `ΔE ${fmtNum(r.de)}`}</span> ↗</a>`).join("")}
        </div></div>

      <div class="section"><div class="section-title">${t("details.taxon")}</div>
        <dl>
          <dt>${t("details.group")}</dt><dd>${esc(cat("group", tx.group))} <span class="muted">(${esc(cat("rank", tx.rank))})</span></dd>
          <dt>${t("details.origin")}</dt><dd>${orMissing(cat("origin", tx.fi_origin))}</dd>
          <dt>${t("details.redList")}</dt><dd>${orMissing(tx.red_list)}${tx.red_list_year ? ` <span class="muted">(${tx.red_list_year})</span>` : ""}</dd>
          <dt>${t("details.status")}</dt><dd>${tx.status.map((v) => esc(cat("status", v))).join(", ")}</dd>
          ${tx.protection ? `<dt>${t("details.protection")}</dt><dd>${esc(tx.protection)}</dd>` : ""}
          ${tx.regionally_threatened_zones ? `<dt>${t("details.regional")}</dt><dd>${esc(tx.regionally_threatened_zones)}</dd>` : ""}
          <dt>${t("details.habitats")}</dt><dd>${orMissing(tx.habitats)}</dd>
          <dt>${t("details.recordsSince", { year: db.meta.records_since })}</dt><dd>${fmtInt(tx.n_records || 0)}${tx.last_year ? ` <span class="muted">(${t("common.latest", { year: tx.last_year })})</span>` : ""}</dd>
          <dt>${t("details.samples")}</dt><dd>${fmtInt(tx.n_samples)} <span class="muted">(${t("details.bioCount", { n: fmtInt(tx.n_biocolour_records) })})</span></dd>
        </dl></div>

      <div class="section"><div class="section-title"><span>${t("details.provinces")}</span><span>${t("common.of", { n: present.size, total: db.regionCodes.length })}</span></div>
        ${present.size ? `<div class="region-chips">${regionChips}</div>
          <div class="muted" style="margin-top:4px;font-size:11px">${t("details.provincesHelp")}</div>`
          : `<div class="muted">${t("details.notRecorded")}</div>`}
      </div>

      <div class="section"><div class="section-title"><span>${t("details.similar")}</span><span>${t("details.similarHelp")}</span></div>
        <div class="similar">${similar.map(({ d, e }) => `
          <button type="button" data-sample="${d.sample_id}" title="${esc(d.label)} (${esc(d.sci_name)}), ${esc(cat("mordant", d.mordant_group))}">
            <div class="sw" style="background:${d.hex}"></div>
            <div class="cap"><b>ΔE ${fmtNum(e.toFixed(1))}</b><i>${esc(d.sci_name)}</i></div>
          </button>`).join("")}
        </div></div>

      <div class="actions">
        ${tx.finbif_id ? `<a href="https://laji.fi/${getLang() === "fi" ? "" : "en/"}taxon/${esc(tx.finbif_id)}" target="_blank" rel="noopener">${t("details.lajiLink")}</a>` : ""}
        <button type="button" class="link" data-action="clear-sample">${t("details.clearSelection")}</button>
      </div>`;
  }

  // ---------- provinces ----------
  function regionsHtml(state, derived) {
    const codes = db.regionCodes.filter((c) => state.regions.has(c));
    const head = codes.length === 1 ? (() => {
      const p = db.provinceByCode.get(codes[0]);
      return `<h3>${esc(p.name_fi)} (${esc(p.code)})</h3>
        <div class="sub"><i>${esc(p.name_lat)}</i> · ${fmtInt(p.area_km2)} km² · ${t("details.rank", { rank: p.south_north_rank })}</div>`;
    })() : `<h3>${codes.map(esc).join(", ")}</h3>
        <div class="sub">${t("details.anyProvince")}</div>`;

    const perRegion = codes.map((c) => {
      const p = db.provinceByCode.get(c);
      // Samples in this province under global filters + colour range (independent of the others).
      const samples = derived.mapSet.filter((s) => derived.presentIn(s).has(c));
      const taxa = new Set(samples.map((s) => s.taxon_id));
      return { c, p, samples, taxa };
    });

    const taxaRows = [...d3.rollup(derived.visible, (v) => v.length, (s) => s.taxon_id)]
      .map(([id, n]) => {
        const p = derived.presence.get(id) || new Map();
        const rec = d3.sum(codes, (c) => (p.has(c) ? recordCount(p.get(c)) : 0));
        return { t: db.taxonById.get(id), n, rec };
      })
      .sort((a, b) => b.rec - a.rec)
      .slice(0, 12);

    return `${head}
      <div class="stats">
        <div><b>${fmtInt(derived.visible.length)}</b><span>${t("details.statSamples")}</span></div>
        <div><b>${fmtInt(derived.taxaVisible.size)}</b><span>${t("details.statTaxa")}</span></div>
        <div><b>${fmtInt(d3.sum(perRegion, (r) => derived.regionStats.get(r.c).records))}</b><span>${t("details.statRecords")}</span></div>
      </div>
      ${colorNote(state)}
      <div class="section"><div class="section-title">${t("details.paletteShown")}</div>${paletteSvg(derived.visible)}</div>
      ${codes.length > 1 ? `<div class="section"><div class="section-title"><span>${t("details.perProvince")}</span><span>${t("details.samplesTaxa")}</span></div>
        <table class="mini">${perRegion.map((r) => `
          <tr class="click" data-region="${esc(r.c)}" title="${t("details.deselect", { name: esc(r.p.name_fi) })}">
            <td style="width:42px"><b>${esc(r.c)}</b></td>
            <td>${paletteSvg(r.samples)}</td>
            <td class="num" style="width:70px">${fmtInt(r.samples.length)} · ${fmtInt(r.taxa.size)}</td>
          </tr>`).join("")}</table></div>` : ""}
      <div class="section"><div class="section-title"><span>${t("details.topTaxa")}</span><span>${t("details.recordsSamples")}</span></div>
        <table class="mini">${taxaRows.map(({ t: tx, n, rec }) => `
          <tr class="click" data-taxon="${tx.taxon_id}">
            <td><i>${esc(tx.name)}</i>${getLang() === "fi" && tx.name_fi ? ` ${esc(tx.name_fi)}` : ""} <span class="muted">${esc(cat("group", tx.group))}</span></td>
            <td class="num">${fmtInt(rec)} · ${n}</td>
          </tr>`).join("") || `<tr><td class="muted">${t("details.none")}</td></tr>`}</table></div>
      <div class="actions"><button type="button" class="link" data-action="clear-regions">${t("details.clearProvinces")}</button></div>`;
  }

  // ---------- overview ----------
  function overviewHtml(state, derived) {
    const v = derived.visible;
    const famCounts = d3.rollup(v, (g) => g.length, (s) => s.hue_family);
    const famBars = db.families.map((fam) => ({ label: cat("hue", fam.family), n: famCounts.get(fam.family) || 0, color: fam.color }));
    const mordCounts = d3.rollup(v, (g) => g.length, (s) => s.mordant_group);
    const mordBars = db.meta.orders.mordant_group.map((m) => ({ label: cat("mordant", m), n: mordCounts.get(m) || 0, color: "#8b8880" }));
    const maxF = d3.max(famBars, (d) => d.n) || 1;
    const maxM = d3.max(mordBars, (d) => d.n) || 1;
    const bar = (d, max) => `<div class="bar-row"><span>${esc(d.label)}</span>
      <div><div class="bar" style="width:${(100 * d.n) / max}%;background:${d.color}"></div></div><span class="v">${fmtInt(d.n)}</span></div>`;
    const regionsWith = [...derived.regionStats.values()].filter((r) => r.samples > 0).length;

    return `<div class="stats">
        <div><b>${fmtInt(v.length)}</b><span>${t("details.statSamples")}</span></div>
        <div><b>${fmtInt(derived.taxaVisible.size)}</b><span>${t("details.statTaxa")}</span></div>
        <div><b>${regionsWith}</b><span>${t("details.statProvinces")}</span></div>
      </div>
      ${colorNote(state)}
      <div class="section"><div class="section-title">${t("details.palette")}</div>${paletteSvg(v)}</div>
      <div class="section"><div class="section-title">${t("details.hueFamilies")}</div>${famBars.map((d) => bar(d, maxF)).join("")}</div>
      <div class="section"><div class="section-title">${t("details.mordants")}</div>${mordBars.map((d) => bar(d, maxM)).join("")}</div>
      <div class="section muted">${t("details.intro")}</div>`;
  }

  function colorNote(state) {
    if (!state.colorRange) return "";
    const [a, b] = state.colorRange;
    const fams = db.families.filter((f) => f.end > a && f.start < b).map((f) => cat("hue", f.family));
    return `<div class="note">${t("details.colourRange", { list: fams.map(esc).join(", ") })}
      <button type="button" class="link" data-action="clear-color">${t("details.clear")}</button></div>`;
  }

  return { update, highlight };
}
