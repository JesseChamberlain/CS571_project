// Global filters. Option counts are crossfilter-style: each filter's counts reflect every
// other active filter and selection, but not itself. Double-click an option to keep only it.
// Layout: records threshold across the top, then taxa group (left) and conservation status (right).
import { fmtInt, GROUP_LABEL } from "../util.js";
import { defaultFilters } from "../store.js";

const d3 = window.d3;

const RECORD_OPTIONS = [
  { value: 1, label: "Any" },
  { value: 10, label: "≥10" },
  { value: 100, label: "≥100" },
  { value: 1000, label: "≥1k" },
  { value: 10000, label: "≥10k" },
];

export function createFilters(root, db, store) {
  const body = root.select(".panel-body");
  const o = db.meta.orders;

  // Records threshold (applies to taxon x province presence).
  const rec = body.append("div").attr("class", "filter-group");
  const recHead = rec.append("div").attr("class", "fg-head");
  recHead.append("span").text("Records per province");
  recHead.append("button").attr("type", "button").attr("class", "link").text("reset")
    .on("click", () => setFilter("minRecords", defaultFilters(db.meta).minRecords));
  const seg = rec.append("div").attr("class", "segmented");
  const recBtns = seg.selectAll("button").data(RECORD_OPTIONS).join("button").attr("type", "button")
    .text((d) => d.label)
    .attr("title", (d) => (d.value === 1
      ? `At least one record since ${db.meta.records_since}, or checklist presence`
      : `At least ${fmtInt(d.value)} occurrence records since ${db.meta.records_since}`))
    .on("click", (e, d) => setFilter("minRecords", d.value));

  const cols = body.append("div").attr("class", "filter-columns");
  const left = cols.append("div").attr("class", "filter-col");
  const right = cols.append("div").attr("class", "filter-col");

  const sets = [
    { key: "groups", title: "Taxa group", col: left, options: o.group, label: (v) => GROUP_LABEL[v] || v, counts: "group" },

    { key: "status", title: "Conservation status", col: right, options: o.status, label: (v) => v, counts: "status",
      help: (v) => ({
        "Least concern": "Finnish Red List: LC, or not assessed (NA aliens, DD, or not in the checklist)",
        "Near threatened or worse": "Finnish Red List: NT, VU, EN or CR",
        Protected: "Legally protected (nationally or regionally)",
        Invasive: "Listed invasive species: harvesting is encouraged",
      })[v] },
  ];

  for (const set of sets) {
    const group = set.col.append("div").attr("class", "filter-group set");
    const head = group.append("div").attr("class", "fg-head");
    head.append("span").text(set.title);
    head.append("button").attr("type", "button").attr("class", "link").text("all")
      .on("click", () => setFilter(set.key, new Set(set.options)));

    const rows = group.append("div").attr("class", "toggles")
      .selectAll("label").data(set.options.map((v) => ({ set, v })))
      .join("label").attr("class", "toggle")
      .attr("title", (d) => (set.help ? `${set.help(d.v)}\nDouble-click to show only this` : "Double-click to show only this"));
    rows.append("input").attr("type", "checkbox").attr("role", "switch")
      .on("change", function (e, d) {
        const cur = new Set(store.get().filters[set.key]);
        this.checked ? cur.add(d.v) : cur.delete(d.v);
        setFilter(set.key, cur);
      });
    rows.append("span").attr("class", "switch").attr("aria-hidden", "true");
    rows.append("span").attr("class", "name").text((d) => set.label(d.v));
    rows.append("span").attr("class", "n");
    rows.on("dblclick", (e, d) => { e.preventDefault(); setFilter(set.key, new Set([d.v])); });
  }
  const toggles = body.selectAll("label.toggle");

  function setFilter(key, value) {
    store.set({ filters: { ...store.get().filters, [key]: value } });
  }

  function update(state, derived) {
    const f = state.filters;
    toggles
      .classed("on", (d) => f[d.set.key].has(d.v))
      .each(function (d) {
        d3.select(this).select("input").property("checked", f[d.set.key].has(d.v));
        const n = derived.optionCounts[d.set.counts].get(d.v) || 0;
        d3.select(this).classed("empty", n === 0).select(".n").text(fmtInt(n));
      });
    recBtns.classed("active", (d) => d.value === f.minRecords);
  }

  return { update };
}
