"""
Export the pipeline outputs as small JSON / GeoJSON files for the D3 dashboard
(step 6 in plans/next_steps_finland_region.md).

Inputs (run finland.py regions first):
    data/samples.csv                       one row per BioColour dye swatch
    data/out/finland_taxa.csv              one row per BioColour taxon, Finnish attributes
    data/out/finland_taxon_regions.csv     taxon x province presence and record counts
    data/boundaries/provinces.gpkg         province polygons, EPSG:3067
    data/boundaries/provinces_source.json  boundary attribution
    data/out/finland_gbif_download.json    GBIF download key and DOI

Outputs (dashboard/data/, committed so the dashboard runs without the pipeline):
    provinces.geojson   21 provinces, simplified as a coverage (shared borders stay shared).
                        Coordinates stay in EPSG:3067 (metres, rounded); the dashboard
                        draws them with d3.geoIdentity, so no winding-order issues.
    taxa.json           taxa found in Finland (insect excluded), with conservation tags
    samples.json        BioColour records with replicates merged, with a grouped mordant
    taxon_regions.json  taxon x province rows
    meta.json           sources, citations, category orders, export time

Scope decisions applied here (the pipeline outputs keep everything):
  - Records: only GBIF records from 2000 onward count. A province with only older records
    keeps its row if the FinBIF checklist lists the taxon there (as checklist-only presence);
    otherwise the row is dropped.
  - Taxa: only taxa with at least one GBIF record since RECORDS_SINCE are exported, so
    dyestuffs not found in Finland (tea, mandarin, madder, ...) and checklist-only taxa
    (avocado) drop out with their samples. Kept taxa still show checklist-only provinces.
  - Replicates: BioColour often lists the same dye result several times ("Lichen (1)",
    "Lichen (2)"). Records with the same recipe (taxon, label, mordant, fiber, part, state,
    ratio) are merged when every pair is within --merge-de (CIELAB ΔE*ab, default 2.3, the
    usual just-noticeable difference; complete linkage, so merged colours never drift).
    The merged sample takes the colour of its medoid record (no averaged, invented colours)
    and keeps every record's id, hex and BioColour link. Same-recipe records that look
    different (e.g. chokeberry giving blue and grey with alum) stay separate.

Usage:
    .venv/bin/python scripts/export_web.py [--tolerance-m 600] [--merge-de 2.3]
"""
import argparse
import itertools
import json
import math
from datetime import datetime, timezone
from pathlib import Path

import geopandas as gpd
import numpy as np
import pandas as pd
import shapely
from shapely.ops import polylabel

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
WEB = ROOT / "dashboard" / "data"

EXCLUDE_GROUPS = {"insect"}
RECORDS_SINCE = 2000

# Records sharing all of these are candidate replicates of one dye result.
RECIPE = ["taxon_id", "label", "mordant_raw", "fiber_raw", "part", "state",
          "plant_to_fiber_ratio", "is_mixed_dye"]

# mordant_class (from parse_swatches.py) -> dashboard filter group
MORDANT_GROUP = {
    "alum": "Alum", "alum+tin": "Alum", "alum+copper": "Alum",
    "iron": "Iron", "alum+iron": "Iron",
    "tannin": "Plant-based", "oxalic acid": "Plant-based",
    "none": "None",
    "copper": "Other", "tin": "Other", "cream of tartar only": "Other", "salt": "Other",
    "ammonia": "Other", "vat (reduction)": "Other",
    "not recorded": "Not recorded",
}
MORDANT_ORDER = ["Alum", "Iron", "Plant-based", "None", "Other", "Not recorded"]

THREATENED = {"NT", "VU", "EN", "CR", "RE"}
STATUS_ORDER = ["Least concern", "Near threatened or worse", "Protected", "Invasive",
                "Not assessed"]

GROUP_ORDER = ["vascular plant", "fungus", "lichen", "alga"]
HUE_ORDER = ["red/pink", "orange/brown", "yellow", "green", "blue", "purple", "neutral"]


def clean(v):
    """JSON-safe scalar: NaN -> None, numpy -> python, whole floats -> int."""
    if v is None:
        return None
    if isinstance(v, float):
        if math.isnan(v):
            return None
        return int(v) if v.is_integer() else round(v, 2)
    if hasattr(v, "item"):
        return clean(v.item())
    return v


def records(df):
    return [{k: clean(v) for k, v in row.items()} for row in df.to_dict("records")]


def status_tags(t):
    tags = []
    rl = t["red_list"] or ""
    if rl == "LC":
        tags.append("Least concern")
    if rl in THREATENED:
        tags.append("Near threatened or worse")
    if t["protection"]:
        tags.append("Protected")
    if t["invasive"] == "True":
        tags.append("Invasive")
    if rl not in THREATENED and rl != "LC":
        tags.append("Not assessed")     # NA (aliens), DD, or no checklist match
    return tags


def recent_taxon_regions(keep_ids):
    """Taxon x province rows counting only records since RECORDS_SINCE. `source` is
    recomputed: a row whose GBIF records are all older falls back to checklist-only
    presence, or is dropped if the checklist doesn't list it either."""
    tr = pd.read_csv(DATA / "out" / "finland_taxon_regions.csv")
    tr = tr[tr["taxon_id"].isin(keep_ids)].copy()
    recent = tr["n_records_since_2000"].fillna(0).astype(int)
    listed = tr["in_checklist"].fillna(False).astype(bool)
    tr["n_records"] = recent
    tr["last_year"] = tr["last_year"].where(recent > 0)
    tr["source"] = np.select([(recent > 0) & listed, recent > 0, listed],
                             ["both", "gbif", "checklist"], default="none")
    n_before = len(tr)
    tr = tr[tr["source"] != "none"]
    cols = ["taxon_id", "region_code", "source", "n_records", "last_year", "checklist_category"]
    return tr[cols], n_before - len(tr)


def export_taxa(keep_ids, tr, n_samples, n_bio_records):
    t = pd.read_csv(DATA / "out" / "finland_taxa.csv", keep_default_na=False, dtype=str)
    t["taxon_id"] = t["taxon_id"].astype(int)
    t = t[t["taxon_id"].isin(keep_ids)].copy()
    t["status"] = t.apply(status_tags, axis=1)
    for c in ["red_list_year", "finbif_obs_fi", "cultivation_escape"]:
        t[c] = pd.to_numeric(t[c], errors="coerce")
    t["invasive"] = t["invasive"].map({"True": True, "False": False})

    # Totals from the post-2000 rows (the pipeline's totals include older records).
    agg = tr.groupby("taxon_id").agg(
        n_provinces=("region_code", "size"),
        n_provinces_records=("n_records", lambda x: int((x > 0).sum())),
        n_records=("n_records", "sum"),
        last_year=("last_year", "max"))
    t = t.drop(columns=["n_provinces", "n_records", "last_year", "n_samples"]).join(agg, on="taxon_id")
    t["n_samples"] = t["taxon_id"].map(n_samples).fillna(0).astype(int)
    t["n_biocolour_records"] = t["taxon_id"].map(n_bio_records).fillna(0).astype(int)

    cols = ["taxon_id", "name", "common_names", "name_fi", "group", "rank", "n_samples",
            "n_biocolour_records", "match_level", "note", "n_provinces", "n_provinces_records",
            "n_records", "last_year", "fi_origin", "wcvp_fi_status", "red_list",
            "red_list_year", "invasive", "protection", "regionally_threatened_zones",
            "habitats", "status", "finbif_id"]
    out = records(t[cols])
    for r in out:   # empty strings -> null, so the UI has one "missing" value
        for k, v in r.items():
            if v == "":
                r[k] = None
    return out


def complete_linkage(lab, max_de):
    """Cluster Lab colours so every pair inside a cluster is within max_de."""
    dist = np.sqrt(((lab[:, None] - lab[None]) ** 2).sum(-1))
    clusters = [[i] for i in range(len(lab))]
    while len(clusters) > 1:
        best = None
        for a, b in itertools.combinations(range(len(clusters)), 2):
            d = dist[np.ix_(clusters[a], clusters[b])].max()
            if d <= max_de and (best is None or d < best[0]):
                best = (d, a, b)
        if best is None:
            break
        _, a, b = best
        clusters[a] += clusters.pop(b)     # b > a, so index a is unaffected
    return clusters, dist


def merge_replicates(s, max_de):
    """One row per distinct dye result. See the module docstring."""
    s = s.sort_values("sample_id").reset_index(drop=True)
    keys = s[RECIPE].astype(object).fillna("").astype(str)   # blanks are a recipe value too
    rows = []
    for _, idx in s.groupby([keys[c] for c in RECIPE], sort=False, dropna=False).groups.items():
        g = s.loc[idx]
        clusters, dist = complete_linkage(g[["L", "a", "b"]].to_numpy(float), max_de)
        for members in clusters:
            members = sorted(members, key=lambda i: g.iloc[i]["sample_id"])
            sub = dist[np.ix_(members, members)]
            medoid = members[int(np.argmin(sub.sum(axis=1)))]
            row = g.iloc[medoid].to_dict()
            reps = g.iloc[members]
            row["n_replicates"] = len(members)
            row["replicate_de"] = round(float(sub.max()), 1)
            row["replicates"] = [{"sample_id": int(r.sample_id), "hex": r.hex,
                                  "de": round(float(dist[medoid, i]), 1), "url": r.detail_url}
                                 for i, r in zip(members, reps.itertuples())]
            flags = reps["qc_flag"].dropna().unique()
            row["qc_flag"] = "; ".join(flags) if len(flags) else None
            rows.append(row)
    return pd.DataFrame(rows).sort_values("sample_id")


def export_samples(keep_ids, names, max_de):
    s = pd.read_csv(DATA / "samples.csv")
    s = s[s["taxon_id"].isin(keep_ids)].copy()
    unknown = set(s["mordant_class"]) - set(MORDANT_GROUP)
    if unknown:
        raise SystemExit(f"mordant classes without a group: {sorted(unknown)}")
    n_records = len(s)
    m = merge_replicates(s, max_de)
    m["mordant_group"] = m["mordant_class"].map(MORDANT_GROUP)
    m["sci_name"] = m["taxon_id"].map(names)
    cols = ["sample_id", "taxon_id", "sci_name", "common_name", "label", "group",
            "part", "state", "plant_to_fiber_ratio", "is_mixed_dye", "fiber_class",
            "mordant_raw", "mordant_class", "mordant_group", "L", "a", "b", "C", "h",
            "hue_family", "hex", "qc_flag", "detail_url",
            "n_replicates", "replicate_de", "replicates"]
    return (records(m[cols]), m.groupby("taxon_id").size(), s.groupby("taxon_id").size(),
            n_records)


def export_provinces(tolerance_m):
    g = gpd.read_file(DATA / "boundaries" / "provinces.gpkg")

    # Coverage simplification keeps neighbouring edges identical (no slivers or gaps).
    geoms = shapely.coverage_simplify(g.geometry.values, tolerance_m)
    geoms = shapely.set_precision(geoms, 10.0)      # 10 m grid, plenty at 1:1M
    g = g.set_geometry(gpd.GeoSeries(geoms, crs=g.crs))

    # Label anchor: pole of inaccessibility of the largest part.
    def label_point(geom):
        parts = getattr(geom, "geoms", [geom])
        return polylabel(max(parts, key=lambda p: p.area), tolerance=1000)
    pts = g.geometry.apply(label_point)
    g["label_x"] = pts.x.round(0)
    g["label_y"] = pts.y.round(0)
    # Derived ordinal: south (1) to north (21) by centroid northing.
    g["south_north_rank"] = g.geometry.centroid.y.rank(method="first").astype(int)

    fc = json.loads(g.to_json(drop_id=True))
    for f in fc["features"]:
        f["properties"] = {k: clean(v) for k, v in f["properties"].items()}
    fc["crs_note"] = "EPSG:3067 (ETRS-TM35FIN) metres; draw with d3.geoIdentity().reflectY(true)"
    n_vertices = int(shapely.get_num_coordinates(geoms).sum())
    return fc, n_vertices


def write(name, obj):
    path = WEB / name
    path.write_text(json.dumps(obj, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"  {path.relative_to(ROOT)}  {path.stat().st_size / 1024:,.0f} KB")


def main():
    p = argparse.ArgumentParser(description=__doc__,
                                formatter_class=argparse.RawDescriptionHelpFormatter)
    p.add_argument("--tolerance-m", type=float, default=600,
                   help="coverage simplification tolerance in metres (default 600)")
    p.add_argument("--merge-de", type=float, default=2.3,
                   help="merge same-recipe records within this ΔE*ab (default 2.3; 0 = exact only)")
    args = p.parse_args()
    WEB.mkdir(parents=True, exist_ok=True)

    taxa_raw = pd.read_csv(DATA / "taxa.csv")
    excluded = taxa_raw[taxa_raw["group"].isin(EXCLUDE_GROUPS)]["sci_name_raw"].tolist()
    candidates = set(taxa_raw.loc[~taxa_raw["group"].isin(EXCLUDE_GROUPS), "taxon_id"])

    tr, n_rows_dropped = recent_taxon_regions(candidates)
    totals = tr.groupby("taxon_id")["n_records"].sum()
    keep_ids = set(totals[totals > 0].index)
    tr = tr[tr["taxon_id"].isin(keep_ids)]
    not_found = taxa_raw[taxa_raw["taxon_id"].isin(candidates - keep_ids)]["binomial"].tolist()

    names = pd.read_csv(DATA / "out" / "finland_taxa.csv").set_index("taxon_id")["name"].to_dict()
    samples, per_taxon, bio_per_taxon, n_records = export_samples(keep_ids, names, args.merge_de)
    taxa = export_taxa(keep_ids, tr, per_taxon, bio_per_taxon)
    taxon_regions = records(tr)
    provinces, n_vertices = export_provinces(args.tolerance_m)

    gbif = json.loads((DATA / "out" / "finland_gbif_download.json").read_text())
    bounds = json.loads((DATA / "boundaries" / "provinces_source.json").read_text())
    meta = {
        "exported": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "counts": {"samples": len(samples), "biocolour_records": n_records, "taxa": len(taxa),
                   "taxon_regions": len(taxon_regions),
                   "provinces": len(provinces["features"])},
        "excluded_taxa": excluded,
        "not_found_in_finland": not_found,
        "records_since": RECORDS_SINCE,
        "merge_de": args.merge_de,
        "orders": {"group": GROUP_ORDER, "mordant_group": MORDANT_ORDER,
                   "status": STATUS_ORDER, "hue_family": HUE_ORDER},
        "mordant_groups": MORDANT_GROUP,
        "sources": {
            "samples": "BioColour colour library, https://library-biocolour.2.rahtiapp.fi/",
            "occurrences": f"GBIF.org GBIF Occurrence Download https://doi.org/{gbif.get('doi', '')}",
            "checklist": "FinBIF / laji.fi Finnish species checklist",
            "boundaries": bounds.get("attribution",
                                     "Biogeographical provinces: LUOMUS and Syke, via FinBIF (laji.fi)"),
        },
        "gbif_download": {k: gbif.get(k) for k in ("key", "doi", "created", "total_records")},
        "simplify_tolerance_m": args.tolerance_m,
    }

    print("Writing dashboard data:")
    write("provinces.geojson", provinces)
    write("taxa.json", taxa)
    write("samples.json", samples)
    write("taxon_regions.json", taxon_regions)
    write("meta.json", meta)
    print(f"{len(samples)} samples (merged from {n_records} BioColour records, ΔE ≤ {args.merge_de}), "
          f"{len(taxa)} taxa, {len(taxon_regions)} taxon x province rows "
          f"({n_rows_dropped} dropped: only pre-{RECORDS_SINCE} records), {n_vertices:,} province vertices")
    print(f"Excluded: {', '.join(excluded) or 'none'}; not found in Finland: {', '.join(not_found) or 'none'}")


if __name__ == "__main__":
    main()
