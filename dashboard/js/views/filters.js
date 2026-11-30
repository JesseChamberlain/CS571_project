// Global filters. Option counts are crossfilter-style: each filter's counts reflect every
// other active filter and selection, but not itself. Double-click a chip to keep only it.
import { esc, fmtInt, GROUP_LABEL } from "../util.js";
import { defaultFilters } from "../store.js";

const d3 = window.d3;

const RECORD_OPTIONS = [
  { value: 1, label: "Any", title: "At least one record, or checklist presence" },
  { value: 20, label: "≥20" },
  { value: 50, label: "≥50" },
  { value: 100, label: "≥100" },
];

export function createFilters(root, db, store) {
  const body = root.select(".panel-body");
  const o = db.meta.orders;

  const sets = [
    { key: "groups", title: "Taxa group", options: o.group, label: (v) => GROUP_LABEL[v] || v, counts: "group" },
    { key: "mordants", title: "Mordant", options: o.mordant_group, label: (v) => v, counts: "mordant",
      help: (v) => Object.entries(db.meta.mordant_groups).filter(([, g]) => g === v).map(([k]) => k).join(", ") },
    { key: "status", title: "Conservation status", options: o.status, label: (v) => v, counts: "status",
      help: (v) => ({
        "Least concern": "Finnish Red List: LC",
        "Near threatened or worse": "Finnish Red List: NT, VU, EN or CR",
        Protected: "Legally protected (nationally or regionally)",
        Invasive: "Listed invasive species: harvesting is encouraged",
        "Not assessed": "Red List NA (aliens), DD, or not in the checklist",
      })[v] },
  ];

  const groups = body.selectAll("div.filter-group.set").data(sets).join("div")
    .attr("class", "filter-group set");
  const head = groups.append("div").attr("class", "fg-head");
  head.append("span").text((d) => d.title);
  head.append("button").attr("type", "button").attr("class", "link").text("all")
    .on("click", (e, d) => setFilter(d.key, new Set(d.options)));

  const chips = groups.append("div").attr("class", "chips")
    .selectAll("label").data((d) => d.options.map((v) => ({ set: d, v })))
    .join("label").attr("class", "chip")
    .attr("title", (d) => (d.set.help ? `${d.set.help(d.v)}\nDouble-click to show only this` : "Double-click to show only this"));
  chips.append("input").attr("type", "checkbox")
    .on("change", function (e, d) {
      const cur = new Set(store.get().filters[d.set.key]);
      this.checked ? cur.add(d.v) : cur.delete(d.v);
      setFilter(d.set.key, cur);
    });
  chips.append("span").text((d) => d.set.label(d.v));
  chips.append("span").attr("class", "n");
  chips.on("dblclick", (e, d) => { e.preventDefault(); setFilter(d.set.key, new Set([d.v])); });

  // Records threshold (applies to taxon x province presence).
  const rec = body.append("div").attr("class", "filter-group");
  const recHead = rec.append("div").attr("class", "fg-head");
  recHead.append("span").text("Records per province");
  recHead.append("button").attr("type", "button").attr("class", "link").text("reset")
    .on("click", () => {
      const d = defaultFilters(db.meta);
      store.set({ filters: { ...store.get().filters, minRecords: d.minRecords, recentOnly: d.recentOnly,
        includeNotInFinland: d.includeNotInFinland } });
    });
  const seg = rec.append("div").attr("class", "segmented");
  const recBtns = seg.selectAll("button").data(RECORD_OPTIONS).join("button").attr("type", "button")
    .text((d) => d.label).attr("title", (d) => d.title || `At least ${d.value} occurrence records`)
    .on("click", (e, d) => setFilter("minRecords", d.value));
  const recent = rec.append("label").attr("class", "check")
    .attr("title", "Count only occurrence records from 2000 onward (checklist-only presence is dropped)");
  const recentBox = recent.append("input").attr("type", "checkbox")
    .on("change", function () { setFilter("recentOnly", this.checked); });
  recent.append("span").text("Records since 2000 only");
  const nif = rec.append("label").attr("class", "check")
    .attr("title", "Taxa with no Finnish occurrence records or checklist presence (e.g. imported dyestuffs)");
  const nifBox = nif.append("input").attr("type", "checkbox")
    .on("change", function () { setFilter("includeNotInFinland", this.checked); });
  const nifText = nif.append("span");

  function setFilter(key, value) {
    store.set({ filters: { ...store.get().filters, [key]: value } });
  }

  function update(state, derived) {
    const f = state.filters;
    chips
      .classed("on", (d) => f[d.set.key].has(d.v))
      .each(function (d) {
        d3.select(this).select("input").property("checked", f[d.set.key].has(d.v));
        const n = derived.optionCounts[d.set.counts].get(d.v) || 0;
        d3.select(this).classed("empty", n === 0).select(".n").text(fmtInt(n));
      });
    recBtns.classed("active", (d) => d.value === f.minRecords);
    recentBox.property("checked", f.recentOnly);
    nifBox.property("checked", f.includeNotInFinland);
    nifText.html(`Include taxa not recorded in Finland <span class="muted">(${esc(derived.optionCounts.notInFinland)} samples)</span>`);
  }

  return { update };
}
