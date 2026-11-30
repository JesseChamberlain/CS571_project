// Minimal shared state. Every view reads from it and writes to it through `set`;
// nothing talks to another view directly. Treat values as immutable (new Set, new object).

export function createStore(initial) {
  let state = initial;
  const listeners = new Set();
  return {
    get: () => state,
    set(patch) {
      const prev = state;
      const next = typeof patch === "function" ? patch(state) : patch;
      if (Object.keys(next).every((k) => Object.is(prev[k], next[k]))) return;
      state = { ...state, ...next };
      listeners.forEach((fn) => fn(state, prev));
    },
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
  };
}

export function initialState(meta) {
  return {
    filters: defaultFilters(meta),
    regions: new Set(),
    regionMode: "or",          // "or": in any selected province, "and": in all of them
    colorRange: null,          // [start, end] in spectrum positions (sample index units)
    selectedSample: null,      // sample_id
    hoverSample: null,
    hoverRegion: null,
    mapMetric: "samples",      // samples | taxa | records
  };
}

export function defaultFilters(meta) {
  return {
    groups: new Set(meta.orders.group),
    mordants: new Set(meta.orders.mordant_group),
    status: new Set(meta.orders.status),
    minRecords: 1,             // 1 also accepts checklist-only presence
    recentOnly: false,         // count only records since 2000
    includeNotInFinland: true, // taxa with no Finnish presence at all
  };
}

// Keys whose change only needs a highlight pass, not a full re-render.
export const HOVER_KEYS = new Set(["hoverSample", "hoverRegion"]);
