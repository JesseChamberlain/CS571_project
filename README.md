# Natural Dyes of Finland

An interactive D3 dashboard linking BioColour natural-dye samples to where their source plants and 
fungi are recorded across Finland's 21 biogeographical provinces (eliömaakunnat).

**Live:** https://jessechamberlain.github.io/CS571_project/

## Run the dashboard

The dashboard is a static site in `dashboard/` with no build step. 

```sh
.venv/bin/python -m http.server 8000 -d dashboard
# open http://localhost:8000
```

Pushes to `main` that touch `dashboard/` publish it to GitHub Pages via
`.github/workflows/pages.yml` (Pages source must be set to *GitHub Actions* in the repo settings).

### Views and interactions

| View | Interactions |
|---|---|
| **Colour spectrum** | One stripe per sample, grouped by hue family (width ∝ sample count; neutrals last). Within a family, samples run muted → vivid in chroma bands of 10, with lightness alternating dark→light / light→dark per band so neighbouring stripes blend into a gradient. Click a hue band to select it (click again to clear), shift/cmd/ctrl-click to add or remove bands, even non-adjacent ones (e.g. blue + red/pink), or drag the track to select any colour range (shift-drag adds another). Each selected range gets its own slider on the track: drag it to move, drag its edges to resize, double-click to remove; sliders that meet merge on release. Hover/click stripes for details. Filtered-out samples shrink to grey stubs. |
| **Provinces map** | Shaded by how many dye taxa matching the filters are recorded in each province; tinted with the selected colours when a colour range is active; shows the selected sample's distribution (hatched = checklist-only). A caption in the header says which of these is shown. Province codes sit in badges (dark when selected). Selected, hovered and sample-linked provinces get outlines with a white casing so they show on any fill, and swatches beside the coast compare the selected and hovered sample colours exactly. Click provinces to select them (several = taxa recorded in any of them). |
| **Global filters** | A *Selected* section with removable chips for the active province, colour and sample selections (fixed height, so the filters below don't shift), plus *Reset all*. Below: minimum records per province (any, ≥10, ≥100, ≥1k, ≥10k), then on/off switches for taxa group and conservation status. Counts are crossfilter-style. Double-click an option to keep only it. |
| **Samples table** | Everything passing the filters, province and colour selections; the header shows the matching sample and taxa counts. Sort by any column; hover to link (a sample hovered in any view is highlighted here too), click to select. *Download CSV* exports the visible rows. |
| **Details** | Overview → province(s) (palette, per-province comparison, most-recorded taxa) → sample (colour data, merged BioColour records with links, taxon, provinces, similar colours by ΔE*ab). |

`Esc` clears the sample, then the colour range, then the provinces. *Reset all* restores defaults.

**Language.** The *EN | FI* switch in the header translates the interface and category labels
(remembered between visits; `?lang=fi` in the URL also works). Strings live in
`dashboard/js/i18n.js`. Sample labels, habitats and other checklist text stay in English for
now; Finnish taxon names are shown alongside scientific names in Finnish mode. The Finnish
translations are a first draft and need a native-speaker review.

## Data pipeline

Python 3 with a virtual env:

```sh
python3 -m venv .venv && .venv/bin/pip install -r requirements.txt
```

Raw inputs and pipeline outputs should live in `data/`. The run order is as follows.

```sh
.venv/bin/python scripts/parse_swatches.py
.venv/bin/python scripts/get_provinces.py
.venv/bin/python scripts/finland.py match
.venv/bin/python scripts/finland.py download     # needs GBIF credentials in .env
.venv/bin/python scripts/finbif_checklist.py
.venv/bin/python scripts/finland.py regions
.venv/bin/python scripts/export_web.py           # -> dashboard/data/ (committed)
```

`scripts/export_web.py` writes the small files the dashboard reads (`provinces.geojson`,
`taxa.json`, `samples.json`, `taxon_regions.json`, `meta.json`). Province polygons stay in
EPSG:3067 and are coverage-simplified so shared borders stay aligned. It also groups mordants
and derives conservation-status tags. Scope decisions made at export (the pipeline outputs
keep everything):

- **Records since 2000 only.** Province presence comes from GBIF records from 2000 onward,
  or from the FinBIF checklist (shown as checklist-only).
- **Finland only.** Taxa with no GBIF records since 2000 are dropped with their samples (tea,
  mandarin, *Clematis patens*, madder, and avocado, which is checklist-only), as is the insect
  (*Dactylopius coccus*).
- **Replicates merged.** BioColour often lists the same result several times. Records with
  the same recipe (taxon, label, mordant, fiber, part, state, ratio) whose colours are all
  within ΔE*ab 2.3 (about one just-noticeable difference) become one sample. It shows the
  medoid record's colour and links every original record. Tune with `--merge-de`.

## Sources

- Dye samples: BioColour colour library, https://library-biocolour.2.rahtiapp.fi/
- Occurrences: GBIF.org (3 November 2026) GBIF Occurrence Download https://doi.org/10.15468/dl.vwknn6
- Checklist: FinBIF / laji.fi Finnish species checklist
- Provinces: LUOMUS (Finnish Museum of Natural History) and Syke, via FinBIF (laji.fi)
