// Loading, indexing and the derived (filtered) sets every view renders from.
const d3 = window.d3;

export async function loadData(base = "data/") {
  const [provinces, taxa, samples, taxonRegions, meta] = await Promise.all([
    d3.json(base + "provinces.geojson"),
    d3.json(base + "taxa.json"),
    d3.json(base + "samples.json"),
    d3.json(base + "taxon_regions.json"),
    d3.json(base + "meta.json"),
  ]);

  const taxonById = new Map(taxa.map((t) => [t.taxon_id, t]));
  const provinceByCode = new Map(provinces.features.map((f) => [f.properties.code, f.properties]));
  // taxon_id -> region_code -> row (every presence row, before display thresholds)
  const presenceAll = d3.index(taxonRegions, (d) => d.taxon_id, (d) => d.region_code);

  // Spectrum order: hue families from red round to purple, then neutrals (by lightness).
  // Within a family samples run by hue angle, then lightness.
  const famRank = new Map(meta.orders.hue_family.map((f, i) => [f, i]));
  const ordered = samples.slice().sort((a, b) =>
    famRank.get(a.hue_family) - famRank.get(b.hue_family) ||
    (a.hue_family === "neutral" ? a.L - b.L : a.h - b.h) ||
    a.L - b.L || a.sample_id - b.sample_id);
  const order = new Map(ordered.map((s, i) => [s.sample_id, i]));

  const families = [];
  for (const [family, group] of d3.group(ordered, (s) => s.hue_family)) {
    families.push({
      family,
      start: order.get(group[0].sample_id),
      end: order.get(group[group.length - 1].sample_id) + 1,
      n: group.length,
      color: meanColor(group),
      hmin: d3.min(group, (s) => s.h),
      hmax: d3.max(group, (s) => s.h),
    });
  }

  return {
    provinces, taxa, taxonById, provinceByCode, presenceAll, meta,
    samples: ordered,                       // spectrum order everywhere
    sampleById: new Map(samples.map((s) => [s.sample_id, s])),
    order, families,
    regionCodes: provinces.features
      .map((f) => f.properties)
      .sort((a, b) => a.south_north_rank - b.south_north_rank)
      .map((p) => p.code),
  };
}

export function meanColor(samples) {
  if (!samples.length) return "#cccccc";
  return d3.lab(d3.mean(samples, (s) => s.L), d3.mean(samples, (s) => s.a),
    d3.mean(samples, (s) => s.b)).formatHex();
}

// Record count used for display thresholds and the Records columns.
export function recordCount(row, f) {
  return (f.recentOnly ? row.n_records_since_2000 : row.n_records) || 0;
}

// Does a taxon x province row count as "present" under the current filters?
// With the lowest threshold, checklist-only presence counts too (it has no records or years).
export function qualifies(row, f) {
  const n = recordCount(row, f);
  return n >= f.minRecords ||
    (f.minRecords <= 1 && !f.recentOnly && row.source === "checklist");
}

export function derive(db, s) {
  const f = s.filters;

  // taxon_id -> Map(region_code -> row), qualifying rows only
  const presence = new Map();
  for (const [taxonId, regions] of db.presenceAll) {
    const m = new Map();
    for (const [code, row] of regions) if (qualifies(row, f)) m.set(code, row);
    presence.set(taxonId, m);
  }
  const presentIn = (sample) => presence.get(sample.taxon_id) || new Map();

  const selRegions = [...s.regions];
  const range = s.colorRange;

  const dims = {
    group: (sm) => f.groups.has(sm.group),
    mordant: (sm) => f.mordants.has(sm.mordant_group),
    status: (sm) => db.taxonById.get(sm.taxon_id).status.some((t) => f.status.has(t)),
    records: (sm) => {
      const t = db.taxonById.get(sm.taxon_id);
      if (!t.in_finland) return f.includeNotInFinland;
      return presentIn(sm).size > 0;
    },
    region: (sm) => {
      if (!selRegions.length) return true;
      const p = presentIn(sm);
      return s.regionMode === "and"
        ? selRegions.every((c) => p.has(c))
        : selRegions.some((c) => p.has(c));
    },
    color: (sm) => {
      if (!range) return true;
      const mid = db.order.get(sm.sample_id) + 0.5;
      return mid >= range[0] && mid <= range[1];
    },
  };
  const GLOBAL = ["group", "mordant", "status", "records"];
  const passes = (sm, names) => names.every((n) => dims[n](sm));

  const filtered = db.samples.filter((sm) => passes(sm, GLOBAL));               // F
  const spectrumActive = new Set(filtered.filter(dims.region).map((d) => d.sample_id)); // F ∩ R
  const mapSet = filtered.filter(dims.color);                                    // F ∩ C
  const visible = mapSet.filter(dims.region);                                    // F ∩ R ∩ C
  const visibleIds = new Set(visible.map((d) => d.sample_id));

  // Crossfilter-style option counts: each filter's counts ignore that filter itself.
  const ALL = [...GLOBAL, "region", "color"];
  const countBy = (dim, key) => {
    const others = ALL.filter((n) => n !== dim);
    const counts = new Map();
    for (const sm of db.samples) {
      if (!passes(sm, others)) continue;
      for (const k of [].concat(key(sm))) counts.set(k, (counts.get(k) || 0) + 1);
    }
    return counts;
  };
  const optionCounts = {
    group: countBy("group", (sm) => sm.group),
    mordant: countBy("mordant", (sm) => sm.mordant_group),
    status: countBy("status", (sm) => db.taxonById.get(sm.taxon_id).status),
    notInFinland: db.samples.filter((sm) => !db.taxonById.get(sm.taxon_id).in_finland &&
      passes(sm, ["group", "mordant", "status", "color"])).length,
  };

  // Per-province aggregates for the map (ignores the province selection itself).
  const regionStats = new Map(db.regionCodes.map((c) => [c, { samples: 0, taxa: new Set(), records: 0 }]));
  for (const sm of mapSet) {
    for (const code of presentIn(sm).keys()) {
      const st = regionStats.get(code);
      if (!st) continue;
      st.samples += 1;
      st.taxa.add(sm.taxon_id);
    }
  }
  for (const [code, st] of regionStats) {
    for (const t of st.taxa) st.records += recordCount(presence.get(t).get(code), f);
  }

  // Records for a sample's taxon: in the selected provinces, or all of Finland.
  const recordsFor = (sm) => {
    const p = presentIn(sm);
    let n = 0;
    for (const [code, row] of p) if (!selRegions.length || s.regions.has(code)) n += recordCount(row, f);
    return n;
  };

  return {
    presence, presentIn, filtered, spectrumActive, mapSet, visible, visibleIds,
    optionCounts, regionStats, recordsFor,
    taxaVisible: new Set(visible.map((d) => d.taxon_id)),
  };
}

// CIE76 colour difference (Euclidean distance in CIELAB).
export function deltaE(a, b) {
  return Math.hypot(a.L - b.L, a.a - b.a, a.b - b.b);
}
