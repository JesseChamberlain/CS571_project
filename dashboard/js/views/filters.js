// Global filters. Option counts are crossfilter-style: each filter's counts reflect every
// other active filter and selection, but not itself. Double-click an option to keep only it.
// Layout: records threshold across the top, then taxa group (left) and conservation status (right).
// Structure is built once; all text is (re)set in update() so it follows the language.
import { fmtInt } from "../util.js";
import { t, cat } from "../i18n.js";
import { defaultFilters } from "../store.js";

const d3 = window.d3;

const RECORD_OPTIONS = [
  { value: 1, label: () => t("filters.any") },
  { value: 10, label: () => "≥10" },
  { value: 100, label: () => "≥100" },
  { value: 1000, label: () => "≥1k" },
  { value: 10000, label: () => "≥10k" },
];

const STATUS_HELP = {
  "Least concern": "filters.help.lc",
  "Near threatened or worse": "filters.help.nt",
  Protected: "filters.help.protected",
  Invasive: "filters.help.invasive",
};

export function createFilters(root, db, store) {
  const body = root.select(".panel-body");
  const o = db.meta.orders;
  const year = db.meta.records_since;

  // Records threshold (applies to taxon x province presence).
  const rec = body.append("div").attr("class", "filter-group");
  const recHead = rec.append("div").attr("class", "fg-head");
  const recTitle = recHead.append("span");
  const recReset = recHead.append("button").attr("type", "button").attr("class", "link")
    .on("click", () => setFilter("minRecords", defaultFilters(db.meta).minRecords));
  const seg = rec.append("div").attr("class", "segmented");
  const recBtns = seg.selectAll("button").data(RECORD_OPTIONS).join("button").attr("type", "button")
    .on("click", (e, d) => setFilter("minRecords", d.value));

  const cols = body.append("div").attr("class", "filter-columns");
  const left = cols.append("div").attr("class", "filter-col");
  const right = cols.append("div").attr("class", "filter-col");

  const sets = [
    { key: "groups", title: "filters.taxaGroup", col: left, options: o.group, kind: "group", counts: "group" },
    { key: "status", title: "filters.conservation", col: right, options: o.status, kind: "status", counts: "status",
      help: (v) => STATUS_HELP[v] },
  ];

  for (const set of sets) {
    const group = set.col.append("div").attr("class", "filter-group set").datum(set);
    const head = group.append("div").attr("class", "fg-head");
    head.append("span").attr("class", "set-title");
    head.append("button").attr("type", "button").attr("class", "link set-all")
      .on("click", () => setFilter(set.key, new Set(set.options)));

    const rows = group.append("div").attr("class", "toggles")
      .selectAll("label").data(set.options.map((v) => ({ set, v })))
      .join("label").attr("class", "toggle");
    rows.append("input").attr("type", "checkbox").attr("role", "switch")
      .on("change", function (e, d) {
        const cur = new Set(store.get().filters[set.key]);
        this.checked ? cur.add(d.v) : cur.delete(d.v);
        setFilter(set.key, cur);
      });
    rows.append("span").attr("class", "switch").attr("aria-hidden", "true");
    rows.append("span").attr("class", "name");
    rows.append("span").attr("class", "n");
    rows.on("dblclick", (e, d) => { e.preventDefault(); setFilter(set.key, new Set([d.v])); });
  }
  const setGroups = body.selectAll("div.filter-group.set");
  const toggles = body.selectAll("label.toggle");

  function setFilter(key, value) {
    store.set({ filters: { ...store.get().filters, [key]: value } });
  }

  function update(state, derived) {
    const f = state.filters;
    recTitle.text(t("filters.records"));
    recReset.text(t("filters.reset"));
    recBtns.text((d) => d.label())
      .attr("title", (d) => (d.value === 1
        ? t("filters.anyTitle", { year })
        : t("filters.minTitle", { n: fmtInt(d.value), year })))
      .classed("active", (d) => d.value === f.minRecords);

    setGroups.select(".set-title").text((s) => t(s.title));
    setGroups.select(".set-all").text(t("filters.all"));

    toggles
      .classed("on", (d) => f[d.set.key].has(d.v))
      .attr("title", (d) => {
        const help = d.set.help?.(d.v);
        return help ? `${t(help)}\n${t("filters.onlyThis")}` : t("filters.onlyThis");
      })
      .each(function (d) {
        const row = d3.select(this);
        row.select("input").property("checked", f[d.set.key].has(d.v));
        row.select(".name").text(cat(d.set.kind, d.v));
        const n = derived.optionCounts[d.set.counts].get(d.v) || 0;
        row.classed("empty", n === 0).select(".n").text(fmtInt(n));
      });
  }

  return { update };
}
