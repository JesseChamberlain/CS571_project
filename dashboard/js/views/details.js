// Details on demand. Three modes, most specific first:
//   sample selected   -> colour, sample, taxon, provinces, similar colours (ΔE)
//   province(s) chosen -> province facts, palette and top taxa per province
//   nothing selected  -> summary of the current filtered state
import { deltaE, recordCount } from "../data.js";
import { esc, orMissing, fmtInt, paletteSvg, textOn, GROUP_LABEL } from "../util.js";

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
    if (el.dataset.sample) store.set({ selectedSample: +el.dataset.sample });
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

  let lastDerived = null;

  function update(state, derived) {
    lastDerived = derived;
    if (state.selectedSample != null) {
      title.text("Sample details");
      body.html(sampleHtml(db.sampleById.get(state.selectedSample), state, derived));
    } else if (state.regions.size) {
      title.text(state.regions.size === 1 ? "Province details" : `${state.regions.size} provinces`);
      body.html(regionsHtml(state, derived));
    } else {
      title.text("Overview");
      body.html(overviewHtml(state, derived));
    }
  }

  // ---------- sample ----------
  function sampleHtml(s, state, derived) {
    const t = db.taxonById.get(s.taxon_id);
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
        data-region="${esc(c)}" title="${esc(p.name_fi)}: ${n ? fmtInt(n) + " records" : "checklist presence only"}">${esc(c)}</button>`;
    }).join("");

    return `
      <div class="big-swatch" style="background:${s.hex};color:${textOn(s.hex)}">${esc(s.hex)}</div>
      <h3>${esc(s.label)}</h3>
      <div class="sub"><i>${esc(s.sci_name)}</i>${t.name_fi ? ` · ${esc(t.name_fi)}` : ""}${t.common_names ? ` · ${esc(t.common_names)}` : ""}</div>
      ${hidden ? '<div class="note">This sample is hidden by the current filters or selections.</div>' : ""}
      ${s.qc_flag ? `<div class="note">Quality flag: ${esc(s.qc_flag)}</div>` : ""}
      ${t.note ? `<div class="note">${esc(t.note)}</div>` : ""}

      <div class="section"><div class="section-title">Colour</div>
        <dl>
          <dt>Hue family</dt><dd>${esc(s.hue_family)}</dd>
          <dt>CIELAB</dt><dd>L* ${s.L} · a* ${s.a} · b* ${s.b}</dd>
          <dt>Chroma / hue</dt><dd>C* ${s.C} · h° ${s.h}</dd>
          <dt>Hex</dt><dd>${esc(s.hex)}</dd>
        </dl></div>

      <div class="section"><div class="section-title">Sample</div>
        <dl>
          <dt>Mordant</dt><dd>${esc(s.mordant_group)}${s.mordant_raw ? ` <span class="muted">(${esc(s.mordant_raw)})</span>` : ""}</dd>
          <dt>Part</dt><dd>${orMissing(s.part)}${s.state ? `, ${esc(s.state)}` : ""}</dd>
          <dt>Fiber</dt><dd>${orMissing(s.fiber_class)}</dd>
          <dt>Ratio</dt><dd>${orMissing(s.plant_to_fiber_ratio)}${s.is_mixed_dye ? " · mixed dye" : ""}</dd>
        </dl></div>

      <div class="section"><div class="section-title"><span>BioColour records</span>
        <span>${s.n_replicates > 1 ? `${s.n_replicates} merged · max ΔE ${s.replicate_de}` : "1 record"}</span></div>
        <div class="replicates">${s.replicates.map((r) => `
          <a href="${esc(r.url)}" target="_blank" rel="noopener" title="Open BioColour record ${r.sample_id}">
            <span class="sw" style="background:${r.hex}"></span>#${r.sample_id}
            <span class="muted">${r.sample_id === s.sample_id ? "shown" : `ΔE ${r.de}`}</span> ↗</a>`).join("")}
        </div></div>

      <div class="section"><div class="section-title">Taxon</div>
        <dl>
          <dt>Group</dt><dd>${GROUP_LABEL[t.group] || esc(t.group)} <span class="muted">(${esc(t.rank)})</span></dd>
          <dt>Origin in Finland</dt><dd>${orMissing(t.fi_origin)}</dd>
          <dt>Red List</dt><dd>${orMissing(t.red_list)}${t.red_list_year ? ` <span class="muted">(${t.red_list_year})</span>` : ""}</dd>
          <dt>Status</dt><dd>${t.status.map(esc).join(", ")}</dd>
          ${t.protection ? `<dt>Protection</dt><dd>${esc(t.protection)}</dd>` : ""}
          ${t.regionally_threatened_zones ? `<dt>Regionally threatened</dt><dd>${esc(t.regionally_threatened_zones)}</dd>` : ""}
          <dt>Habitats</dt><dd>${orMissing(t.habitats)}</dd>
          <dt>Records since ${db.meta.records_since}</dt><dd>${fmtInt(t.n_records || 0)}${t.last_year ? ` <span class="muted">(latest ${t.last_year})</span>` : ""}</dd>
          <dt>Samples</dt><dd>${fmtInt(t.n_samples)} <span class="muted">(${fmtInt(t.n_biocolour_records)} BioColour records)</span></dd>
        </dl></div>

      <div class="section"><div class="section-title"><span>Provinces</span><span>${present.size} of ${db.regionCodes.length}</span></div>
        ${present.size ? `<div class="region-chips">${regionChips}</div>
          <div class="muted" style="margin-top:4px;font-size:11px">South to north. Dashed: checklist only. Click to select.</div>`
          : '<div class="muted">Not recorded at the current records threshold.</div>'}
      </div>

      <div class="section"><div class="section-title"><span>Similar colours</span><span>ΔE*ab, current filters</span></div>
        <div class="similar">${similar.map(({ d, e }) => `
          <button type="button" data-sample="${d.sample_id}" title="${esc(d.label)} (${esc(d.sci_name)}), ${esc(d.mordant_group)}">
            <div class="sw" style="background:${d.hex}"></div>
            <div class="cap"><b>ΔE ${e.toFixed(1)}</b><i>${esc(d.sci_name)}</i></div>
          </button>`).join("")}
        </div></div>

      <div class="actions">
        ${t.finbif_id ? `<a href="https://laji.fi/en/taxon/${esc(t.finbif_id)}" target="_blank" rel="noopener">laji.fi taxon ↗</a>` : ""}
        <button type="button" class="link" data-action="clear-sample">Clear selection</button>
      </div>`;
  }

  // ---------- provinces ----------
  function regionsHtml(state, derived) {
    const codes = db.regionCodes.filter((c) => state.regions.has(c));
    const mode = state.regionMode === "and" ? "all" : "any";
    const head = codes.length === 1 ? (() => {
      const p = db.provinceByCode.get(codes[0]);
      return `<h3>${esc(p.name_fi)} (${esc(p.code)})</h3>
        <div class="sub"><i>${esc(p.name_lat)}</i> · ${fmtInt(p.area_km2)} km² · ${p.south_north_rank} of 21 south to north</div>`;
    })() : `<h3>${codes.map(esc).join(", ")}</h3>
        <div class="sub">Samples whose taxon is recorded in <b>${mode}</b> of the selected provinces</div>`;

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
        <div><b>${fmtInt(derived.visible.length)}</b><span>samples</span></div>
        <div><b>${fmtInt(derived.taxaVisible.size)}</b><span>taxa</span></div>
        <div><b>${fmtInt(d3.sum(perRegion, (r) => derived.regionStats.get(r.c).records))}</b><span>records</span></div>
      </div>
      ${colorNote(state)}
      <div class="section"><div class="section-title">Palette (shown samples)</div>${paletteSvg(derived.visible)}</div>
      ${codes.length > 1 ? `<div class="section"><div class="section-title"><span>Per province</span><span>samples · taxa</span></div>
        <table class="mini">${perRegion.map((r) => `
          <tr class="click" data-region="${esc(r.c)}" title="Click to deselect ${esc(r.p.name_fi)}">
            <td style="width:42px"><b>${esc(r.c)}</b></td>
            <td>${paletteSvg(r.samples)}</td>
            <td class="num" style="width:70px">${fmtInt(r.samples.length)} · ${fmtInt(r.taxa.size)}</td>
          </tr>`).join("")}</table></div>` : ""}
      <div class="section"><div class="section-title"><span>Most recorded taxa here</span><span>records · samples</span></div>
        <table class="mini">${taxaRows.map(({ t, n, rec }) => `
          <tr class="click" data-taxon="${t.taxon_id}">
            <td><i>${esc(t.name)}</i> <span class="muted">${esc(GROUP_LABEL[t.group] || t.group)}</span></td>
            <td class="num">${fmtInt(rec)} · ${n}</td>
          </tr>`).join("") || '<tr><td class="muted">None</td></tr>'}</table></div>
      <div class="actions"><button type="button" class="link" data-action="clear-regions">Clear provinces</button></div>`;
  }

  // ---------- overview ----------
  function overviewHtml(state, derived) {
    const v = derived.visible;
    const famCounts = d3.rollup(v, (g) => g.length, (s) => s.hue_family);
    const famBars = db.families.map((fam) => ({ label: fam.family, n: famCounts.get(fam.family) || 0, color: fam.color }));
    const mordCounts = d3.rollup(v, (g) => g.length, (s) => s.mordant_group);
    const mordBars = db.meta.orders.mordant_group.map((m) => ({ label: m, n: mordCounts.get(m) || 0, color: "#8b8880" }));
    const maxF = d3.max(famBars, (d) => d.n) || 1;
    const maxM = d3.max(mordBars, (d) => d.n) || 1;
    const bar = (d, max) => `<div class="bar-row"><span>${esc(d.label)}</span>
      <div><div class="bar" style="width:${(100 * d.n) / max}%;background:${d.color}"></div></div><span class="v">${fmtInt(d.n)}</span></div>`;
    const regionsWith = [...derived.regionStats.values()].filter((r) => r.samples > 0).length;

    return `<div class="stats">
        <div><b>${fmtInt(v.length)}</b><span>samples</span></div>
        <div><b>${fmtInt(derived.taxaVisible.size)}</b><span>taxa</span></div>
        <div><b>${regionsWith}</b><span>provinces</span></div>
      </div>
      ${colorNote(state)}
      <div class="section"><div class="section-title">Palette</div>${paletteSvg(v)}</div>
      <div class="section"><div class="section-title">Hue families</div>${famBars.map((d) => bar(d, maxF)).join("")}</div>
      <div class="section"><div class="section-title">Mordants</div>${mordBars.map((d) => bar(d, maxM)).join("")}</div>
      <div class="section muted">Click a province to see what can be found there, select a colour range on the
        spectrum to see where it can be sourced, or pick a sample for full details and similar colours.</div>`;
  }

  function colorNote(state) {
    if (!state.colorRange) return "";
    const [a, b] = state.colorRange;
    const fams = db.families.filter((f) => f.end > a && f.start < b).map((f) => f.family);
    return `<div class="note">Colour range: ${fams.map(esc).join(", ")}
      <button type="button" class="link" data-action="clear-color">clear</button></div>`;
  }

  return { update };
}
