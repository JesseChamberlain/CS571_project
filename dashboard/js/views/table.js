// Samples table: every sample passing filters, province and colour selections.
// Sortable columns; hover links to the other views, click selects.
import { esc, orMissing, fmtInt, GROUP_LABEL, downloadCsv } from "../util.js";

const d3 = window.d3;

export function createTable(root, db, store) {
  const scroll = root.select(".panel-body");
  const table = scroll.append("table").attr("class", "samples");
  const thead = table.append("thead").append("tr");
  const tbody = table.append("tbody");
  const empty = scroll.append("div").attr("class", "empty-state")
    .text("No samples match the current filters and selections.").style("display", "none");
  const countEl = d3.select("#table-count");

  let sort = { key: "colour", dir: 1 };
  let lastState = null, lastDerived = null, lastSelected = null;

  const columns = [
    { key: "colour", label: "Colour", value: (s) => db.order.get(s.sample_id),
      html: (s) => `<span class="swatch" style="background:${s.hex}"></span>`,
      title: () => "Sort by spectrum position" },
    { key: "label", label: "Sample", value: (s) => s.label,
      html: (s) => esc(s.label) + (s.n_replicates > 1 ? ` <span class="reps">×${s.n_replicates}</span>` : ""),
      cellTitle: (s) => (s.n_replicates > 1
        ? `${s.n_replicates} BioColour records merged (max ΔE ${s.replicate_de})` : null) },
    { key: "sci_name", label: "Taxon", value: (s) => s.sci_name, html: (s) => `<i>${esc(s.sci_name)}</i>` },
    { key: "group", label: "Group", value: (s) => s.group, html: (s) => GROUP_LABEL[s.group] || esc(s.group) },
    { key: "part", label: "Part", value: (s) => s.part, html: (s) => orMissing(s.part) },
    { key: "mordant", label: "Mordant", value: (s) => s.mordant_group, html: (s) => esc(s.mordant_group),
      cellTitle: (s) => s.mordant_raw || s.mordant_class },
    { key: "hue", label: "Hue family", value: (s) => db.meta.orders.hue_family.indexOf(s.hue_family),
      html: (s) => esc(s.hue_family) },
    { key: "provinces", label: "Prov.", num: true, value: (s, d) => d.presentIn(s).size,
      html: (s, d) => d.presentIn(s).size || '<span class="missing">0</span>',
      title: () => "Provinces where the taxon is recorded (current thresholds)" },
    { key: "records", label: "Records", num: true, value: (s, d) => d.recordsFor(s),
      html: (s, d) => fmtInt(d.recordsFor(s)),
      title: (st) => st && st.regions.size
        ? "Occurrence records of the taxon in the selected provinces"
        : "Occurrence records of the taxon in Finland (recording effort, not abundance)" },
  ];

  const headers = thead.selectAll("th").data(columns).join("th")
    .classed("num", (c) => c.num)
    .on("click", (event, c) => {
      sort = sort.key === c.key ? { key: c.key, dir: -sort.dir } : { key: c.key, dir: c.num ? -1 : 1 };
      render();
    });

  function sortedRows() {
    const col = columns.find((c) => c.key === sort.key);
    const val = (s) => col.value(s, lastDerived);
    return lastDerived.visible.slice().sort((a, b) => {
      const va = val(a), vb = val(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;          // missing values always last
      if (vb == null) return -1;
      return (va < vb ? -1 : va > vb ? 1 : 0) * sort.dir || db.order.get(a.sample_id) - db.order.get(b.sample_id);
    });
  }

  function render() {
    const state = lastState, derived = lastDerived;
    headers
      .attr("title", (c) => (c.title ? c.title(state) : null))
      .html((c) => `${esc(c.label)}<span class="arrow">${c.key === sort.key ? (sort.dir > 0 ? "▲" : "▼") : ""}</span>`);

    const rows = sortedRows();
    countEl.html(`<b>${fmtInt(rows.length)}</b> of ${fmtInt(db.samples.length)} samples · ` +
      `<b>${fmtInt(derived.taxaVisible.size)}</b> taxa`);
    empty.style("display", rows.length ? "none" : null);

    tbody.selectAll("tr").data(rows, (s) => s.sample_id)
      .join((enter) => enter.append("tr")
        .on("pointerenter", (e, s) => store.set({ hoverSample: s.sample_id }))
        .on("pointerleave", () => store.set({ hoverSample: null }))
        .on("click", (e, s) => {
          const cur = store.get().selectedSample;
          store.set({ selectedSample: cur === s.sample_id ? null : s.sample_id });
        }))
      .classed("selected", (s) => s.sample_id === state.selectedSample)
      .classed("hovered", (s) => s.sample_id === state.hoverSample)
      .order()
      .selectAll("td").data((s) => columns.map((c) => ({ c, s })))
      .join("td")
      .classed("num", (d) => d.c.num)
      .attr("title", (d) => (d.c.cellTitle ? d.c.cellTitle(d.s) : null))
      .html((d) => d.c.html(d.s, derived));

    // Bring an externally selected sample into view.
    if (state.selectedSample !== lastSelected) {
      lastSelected = state.selectedSample;
      const node = tbody.selectAll("tr.selected").node();
      if (node) node.scrollIntoView({ block: "nearest" });
    }
  }

  function update(state, derived) {
    lastState = state; lastDerived = derived;
    render();
  }

  // Hover comes from the shared state, so a sample hovered in the spectrum lights up here too.
  function highlight(state) {
    lastState = state;
    tbody.selectAll("tr").classed("hovered", (s) => s.sample_id === state.hoverSample);
  }

  // Download what's on screen, e.g. to tabulate and compare provinces by hand (T9).
  d3.select("#btn-csv").on("click", () => {
    if (!lastDerived) return;
    const st = lastState;
    const rows = sortedRows().map((s) => {
      const p = lastDerived.presentIn(s);
      return {
        sample_id: s.sample_id, label: s.label, sci_name: s.sci_name, common_name: s.common_name,
        group: s.group, part: s.part, mordant_group: s.mordant_group, mordant_raw: s.mordant_raw,
        fiber: s.fiber_class, hue_family: s.hue_family, hex: s.hex, L: s.L, a: s.a, b: s.b, C: s.C, h: s.h,
        provinces: [...p.keys()].join(" "), n_provinces: p.size, records: lastDerived.recordsFor(s),
        selected_provinces: [...st.regions].join(" "),
        biocolour_ids: s.replicates.map((r) => r.sample_id).join(" "), detail_url: s.detail_url,
      };
    });
    const tag = st.regions.size ? [...st.regions].join("-") : "all";
    downloadCsv(`natural-dyes-${tag}.csv`, rows);
  });

  return { update, highlight };
}
