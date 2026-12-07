// Loading, indexing and the derived (filtered) sets every view renders from.
const d3 = window.d3;
const CHROMA_BAND = 10;   // C* units per spectrum band within a hue family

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

  // Spectrum order: hue families from red round to purple, then neutrals. Within a family,
  // hue angle barely varies but lightness does, so sorting by hue made neighbours jump
  // between dark and light. Instead: chroma bands (muted -> vivid), and inside each band
  // lightness snakes (dark -> light, then light -> dark, ...) so adjacent bands meet in
  // similar colours. Mean neighbour ΔE drops from ~16 (hue sort) to ~6.
  const famRank = new Map(meta.orders.hue_family.map((f, i) => [f, i]));
  const band = (s) => Math.floor(s.C / CHROMA_BAND);
  const snakeL = (s) => (band(s) % 2 ? -s.L : s.L);
  const ordered = samples.slice().sort((a, b) =>
    famRank.get(a.hue_family) - famRank.get(b.hue_family) ||
    band(a) - band(b) || snakeL(a) - snakeL(b) ||
    a.h - b.h || a.sample_id - b.sample_id);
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

// ---------- colour selection ----------
// The colour selection is a list of [start, end] ranges in spectrum positions (sample index
// units), kept sorted and non-overlapping, so non-adjacent hue bands can be combined.
// An empty list means no colour selection.

// Sort and merge overlapping or touching ranges.
export function normalizeRanges(ranges) {
  const out = [];
  for (const [a, b] of ranges.slice().sort((p, q) => p[0] - q[0])) {
    const last = out[out.length - 1];
    if (last && a <= last[1]) last[1] = Math.max(last[1], b);
    else out.push([a, b]);
  }
  return out;
}

export function addRange(ranges, r) {
  return normalizeRanges([...ranges, r]);
}

// Remove [a, b] from the selection, splitting any range it cuts through.
export function subtractRange(ranges, [a, b]) {
  const out = [];
  for (const [s, e] of ranges) {
    if (e <= a || s >= b) { out.push([s, e]); continue; }
    if (s < a) out.push([s, a]);
    if (e > b) out.push([b, e]);
  }
  return out;
}

export function coversRange(ranges, [a, b]) {
  return ranges.some(([s, e]) => s <= a && e >= b);
}

// Is spectrum position `pos` inside the selection? (No selection: everything is.)
export function inRanges(ranges, pos) {
  return !ranges.length || ranges.some(([s, e]) => pos >= s && pos <= e);
}

// Hue families touched by the selection, in spectrum order.
export function familiesInRanges(db, ranges) {
  return db.families.filter((f) => ranges.some(([s, e]) => f.end > s && f.start < e));
}

export function meanColor(samples) {
  if (!samples.length) return "#cccccc";
  return d3.lab(d3.mean(samples, (s) => s.L), d3.mean(samples, (s) => s.a),
    d3.mean(samples, (s) => s.b)).formatHex();
}

// GBIF records since 2000 (the export drops older ones).
export function recordCount(row) {
  return row.n_records || 0;
}

// Does a taxon x province row count as "present" under the current filters?
// With the lowest threshold, checklist-only presence counts too (it has no records).
export function qualifies(row, f) {
  return recordCount(row) >= f.minRecords || (f.minRecords <= 1 && row.source === "checklist");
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
  const ranges = s.colorRanges;

  const dims = {
    group: (sm) => f.groups.has(sm.group),

    status: (sm) => db.taxonById.get(sm.taxon_id).status.some((t) => f.status.has(t)),
    records: (sm) => presentIn(sm).size > 0,
    region: (sm) => {
      if (!selRegions.length) return true;
      const p = presentIn(sm);
      return selRegions.some((c) => p.has(c));
    },
    color: (sm) => inRanges(ranges, db.order.get(sm.sample_id) + 0.5),
  };
  const GLOBAL = ["group", "status", "records"];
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

    status: countBy("status", (sm) => db.taxonById.get(sm.taxon_id).status),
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
    for (const t of st.taxa) st.records += recordCount(presence.get(t).get(code));
  }

  // Records for a sample's taxon: in the selected provinces, or all of Finland.
  const recordsFor = (sm) => {
    const p = presentIn(sm);
    let n = 0;
    for (const [code, row] of p) if (!selRegions.length || s.regions.has(code)) n += recordCount(row);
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
