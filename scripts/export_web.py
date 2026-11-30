"""
Export the pipeline outputs as small JSON / GeoJSON files for the D3 dashboard
(step 6 in plans/next_steps_finland_region.md).

Inputs (run finland.py regions first):
    data/samples.csv                       one row per BioColour dye swatch
    data/out/finland_taxa.csv              one row per BioColour taxon, Finnish attributes
    data/out/finland_taxon_regions.csv     taxon x province presence and record counts
    data/out/finland_province_summary.csv  one row per province
    data/boundaries/provinces.gpkg         province polygons, EPSG:3067
    data/boundaries/provinces_source.json  boundary attribution
    data/out/finland_gbif_download.json    GBIF download key and DOI

Outputs (dashboard/data/, committed so the dashboard runs without the pipeline):
    provinces.geojson   21 provinces, simplified as a coverage (shared borders stay shared).
                        Coordinates stay in EPSG:3067 (metres, rounded); the dashboard
                        draws them with d3.geoIdentity, so no winding-order issues.
    taxa.json           taxa minus excluded ones (the insect), with conservation tags
    samples.json        swatches of the kept taxa, with a grouped mordant
    taxon_regions.json  taxon x province rows
    meta.json           sources, citations, category orders, export time

Usage:
    .venv/bin/python scripts/export_web.py [--tolerance-m 600]
"""
import argparse
import json
import math
from datetime import datetime, timezone
from pathlib import Path

import geopandas as gpd
import pandas as pd
import shapely
from shapely.ops import polylabel

ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"
WEB = ROOT / "dashboard" / "data"

EXCLUDE_GROUPS = {"insect"}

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


def export_taxa(keep_ids):
    t = pd.read_csv(DATA / "out" / "finland_taxa.csv", keep_default_na=False, dtype=str)
    t = t[t["taxon_id"].astype(int).isin(keep_ids)].copy()
    t["status"] = t.apply(status_tags, axis=1)
    num = ["taxon_id", "n_samples", "n_provinces", "n_provinces_any", "n_provinces_checklist",
           "n_records", "n_records_since_2000", "first_year", "last_year", "red_list_year",
           "finbif_obs_fi", "cultivation_escape"]
    for c in num:
        t[c] = pd.to_numeric(t[c], errors="coerce")
    t["invasive"] = t["invasive"].map({"True": True, "False": False})
    t["in_finland"] = t["n_provinces_any"].fillna(0) > 0
    cols = ["taxon_id", "name", "common_names", "name_fi", "group", "rank", "n_samples",
            "match_level", "note", "in_finland", "n_provinces_any", "n_provinces",
            "n_records", "n_records_since_2000", "first_year", "last_year", "fi_origin",
            "wcvp_fi_status", "red_list", "red_list_year", "invasive", "protection",
            "regionally_threatened_zones", "habitats", "status", "finbif_id"]
    out = records(t[cols])
    for r in out:   # empty strings -> null, so the UI has one "missing" value
        for k, v in r.items():
            if v == "":
                r[k] = None
    return out


def export_samples(keep_ids, names):
    s = pd.read_csv(DATA / "samples.csv")
    s = s[s["taxon_id"].isin(keep_ids)].copy()
    unknown = set(s["mordant_class"]) - set(MORDANT_GROUP)
    if unknown:
        raise SystemExit(f"mordant classes without a group: {sorted(unknown)}")
    s["mordant_group"] = s["mordant_class"].map(MORDANT_GROUP)
    s["sci_name"] = s["taxon_id"].map(names)
    cols = ["sample_id", "taxon_id", "sci_name", "common_name", "label", "group", "replicate",
            "part", "state", "prep_raw", "plant_to_fiber_ratio", "is_mixed_dye", "fiber_class",
            "mordant_raw", "mordant_class", "mordant_group", "L", "a", "b", "C", "h",
            "hue_family", "hex", "qc_flag", "detail_url"]
    return records(s[cols])


def export_taxon_regions(keep_ids):
    tr = pd.read_csv(DATA / "out" / "finland_taxon_regions.csv")
    tr = tr[tr["taxon_id"].isin(keep_ids)]
    cols = ["taxon_id", "region_code", "source", "n_records", "n_records_since_2000",
            "n_locations", "first_year", "last_year", "checklist_category"]
    return records(tr[cols])


def export_provinces(tolerance_m):
    g = gpd.read_file(DATA / "boundaries" / "provinces.gpkg")
    summary = pd.read_csv(DATA / "out" / "finland_province_summary.csv")
    g = g.merge(summary.drop(columns=["code_lat", "name_fi", "name_lat", "area_km2"]),
                left_on="code", right_on="region_code", how="left").drop(columns="region_code")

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
    args = p.parse_args()
    WEB.mkdir(parents=True, exist_ok=True)

    taxa_raw = pd.read_csv(DATA / "taxa.csv")
    keep = taxa_raw[~taxa_raw["group"].isin(EXCLUDE_GROUPS)]
    keep_ids = set(keep["taxon_id"])
    excluded = taxa_raw[taxa_raw["group"].isin(EXCLUDE_GROUPS)]["sci_name_raw"].tolist()

    taxa = export_taxa(keep_ids)
    names = {t["taxon_id"]: t["name"] for t in taxa}
    samples = export_samples(keep_ids, names)
    taxon_regions = export_taxon_regions(keep_ids)
    provinces, n_vertices = export_provinces(args.tolerance_m)

    gbif = json.loads((DATA / "out" / "finland_gbif_download.json").read_text())
    bounds = json.loads((DATA / "boundaries" / "provinces_source.json").read_text())
    meta = {
        "exported": datetime.now(timezone.utc).isoformat(timespec="seconds"),
        "counts": {"samples": len(samples), "taxa": len(taxa),
                   "taxon_regions": len(taxon_regions),
                   "provinces": len(provinces["features"])},
        "excluded_taxa": excluded,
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
    print(f"{len(samples)} samples, {len(taxa)} taxa, {len(taxon_regions)} taxon x province rows, "
          f"{n_vertices:,} province vertices (excluded: {', '.join(excluded) or 'none'})")


if __name__ == "__main__":
    main()
