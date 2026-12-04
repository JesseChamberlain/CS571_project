// Samples table: every sample passing filters, province and colour selections.
// Sortable columns; hover links to the other views, click selects.
import { esc, orMissing, fmtInt, fmtNum, downloadCsv } from "../util.js";
import { t, cat, getLang } from "../i18n.js";

const d3 = window.d3;

export function createTable(root, db, store) {
  const scroll = root.select(".panel-body");
  const table = scroll.append("table").attr("class", "samples");
  const thead = table.append("thead").append("tr");
  const tbody = table.append("tbody");
  const empty = scroll.append("div").attr("class", "empty-state").style("display", "none");
  const countEl = d3.select("#table-count");

  let sort = { key: "colour", dir: 1 };
  let lastState = null, lastDerived = null, lastSelected = null;

  // Text columns sort by what's displayed (translated), so the order matches the language.
  const columns = [
    { key: "colour", label: "table.colour", value: (s) => db.order.get(s.sample_id),
      html: (s) => `<span class="swatch" style="background:${s.hex}"></span>`,
      title: () => t("table.colourTitle") },
    { key: "label", label: "table.sample", value: (s) => s.label,
      html: (s) => esc(s.label) + (s.n_replicates > 1 ? ` <span class="reps">×${s.n_replicates}</span>` : ""),
      cellTitle: (s) => (s.n_replicates > 1
        ? t("table.merged", { n: s.n_replicates, de: fmtNum(s.replicate_de) }) : null) },
    { key: "sci_name", label: "table.taxon", value: (s) => s.sci_name, html: (s) => `<i>${esc(s.sci_name)}</i>`,
      cellTitle: (s) => (getLang() === "fi" ? db.taxonById.get(s.taxon_id).name_fi || null : null) },
    { key: "group", label: "table.group", value: (s) => cat("group", s.group), html: (s) => esc(cat("group", s.group)) },
    { key: "part", label: "table.part", value: (s) => cat("part", s.part), html: (s) => orMissing(cat("part", s.part)) },
    { key: "mordant", label: "table.mordant", value: (s) => cat("mordant", s.mordant_group),
      html: (s) => esc(cat("mordant", s.mordant_group)),
      cellTitle: (s) => s.mordant_raw || null },
    { key: "hue", label: "table.hue", value: (s) => db.meta.orders.hue_family.indexOf(s.hue_family),
      html: (s) => esc(cat("hue", s.hue_family)) },
    { key: "provinces", label: "table.prov", num: true, value: (s, d) => d.presentIn(s).size,
      html: (s, d) => d.presentIn(s).size || '<span class="missing">0</span>',
      title: () => t("table.provTitle") },
    { key: "records", label: "table.records", num: true, value: (s, d) => d.recordsFor(s),
      html: (s, d) => fmtInt(d.recordsFor(s)),
      title: (st) => (st && st.regions.size ? t("table.recordsSelTitle") : t("table.recordsAllTitle")) },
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
    const collator = new Intl.Collator(getLang(), { sensitivity: "base", numeric: true });
    const cmp = (va, vb) => (typeof va === "string" ? collator.compare(va, vb) : va < vb ? -1 : va > vb ? 1 : 0);
    return lastDerived.visible.slice().sort((a, b) => {
      const va = val(a), vb = val(b);
      if (va == null && vb == null) return 0;
      if (va == null) return 1;          // missing values always last
      if (vb == null) return -1;
      return cmp(va, vb) * sort.dir || db.order.get(a.sample_id) - db.order.get(b.sample_id);
    });
  }

  function render() {
    const state = lastState, derived = lastDerived;
    headers
      .attr("title", (c) => (c.title ? c.title(state) : null))
      .html((c) => `${esc(t(c.label))}<span class="arrow">${c.key === sort.key ? (sort.dir > 0 ? "▲" : "▼") : ""}</span>`);

    const rows = sortedRows();
    countEl.html(t("table.count", {
      n: fmtInt(rows.length), total: fmtInt(db.samples.length), taxa: fmtInt(derived.taxaVisible.size) }));
    empty.text(t("table.empty")).style("display", rows.length ? "none" : null);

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
