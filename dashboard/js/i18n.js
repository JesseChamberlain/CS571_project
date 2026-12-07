// Interface language: English / Finnish.
// - t(key, params): interface strings, with {placeholders}. Some contain HTML; callers escape
//   any data they pass in.
// - cat(kind, value): display labels for category values. The values themselves stay English
//   everywhere else (filters, sort keys, CSV export), so switching language changes no data.
// - fmtInt / fmtNum: number formatting for the current language (1,234.5 vs 1 234,5).
// The Finnish strings are a first draft and should be checked by a native speaker,
// especially dyeing and conservation terms.
const d3 = window.d3;

export const LANGS = ["en", "fi"];
const STORAGE_KEY = "natural-dyes-lang";

let lang = initialLang();

function initialLang() {
  const q = new URLSearchParams(window.location.search).get("lang");
  if (LANGS.includes(q)) return q;
  try {
    const saved = window.localStorage.getItem(STORAGE_KEY);
    if (LANGS.includes(saved)) return saved;
  } catch { /* storage unavailable (e.g. privacy mode) */ }
  return "en";
}

export const getLang = () => lang;

export function setLang(next) {
  if (!LANGS.includes(next)) return;
  lang = next;
  try { window.localStorage.setItem(STORAGE_KEY, next); } catch { /* ignore */ }
  applyStatic();
}

// ---------- numbers ----------
const LOCALES = {
  en: d3.formatLocale({ decimal: ".", thousands: ",", grouping: [3], currency: ["$", ""] }),
  fi: d3.formatLocale({ decimal: ",", thousands: "\u00a0", grouping: [3], currency: ["", "\u00a0€"] }),
};
const intFormats = { en: LOCALES.en.format(",d"), fi: LOCALES.fi.format(",d") };
export const fmtInt = (v) => intFormats[lang](v);
// Numbers that already carry their precision (CIELAB values, ΔE): only swap the decimal mark.
export const fmtNum = (v) => (v == null ? "" : lang === "fi" ? String(v).replace(".", ",") : String(v));

// ---------- strings ----------
export function t(key, params = {}) {
  const s = STRINGS[lang][key] ?? STRINGS.en[key] ?? key;
  return s.replace(/\{(\w+)\}/g, (m, k) => (k in params ? params[k] : m));
}

// Static markup: elements carry data-i18n (text), data-i18n-title, data-i18n-aria-label.
export function applyStatic(root = document) {
  root.querySelectorAll("[data-i18n]").forEach((el) => { el.textContent = t(el.dataset.i18n); });
  root.querySelectorAll("[data-i18n-title]").forEach((el) => { el.title = t(el.dataset.i18nTitle); });
  root.querySelectorAll("[data-i18n-aria-label]").forEach((el) => {
    el.setAttribute("aria-label", t(el.dataset.i18nAriaLabel));
  });
  document.documentElement.lang = lang;
  document.title = t("app.title");
}

// ---------- categories ----------
const CATS = {
  en: {
    group: { "vascular plant": "Plants", fungus: "Fungi", lichen: "Lichens", alga: "Algae" },
  },
  fi: {
    group: { "vascular plant": "Kasvit", fungus: "Sienet", lichen: "Jäkälät", alga: "Levät" },
    status: {
      "Least concern": "Elinvoimainen",
      "Near threatened or worse": "Silmälläpidettävä tai uhanalainen",
      Protected: "Rauhoitettu",
      Invasive: "Haitallinen vieraslaji",
    },
    hue: {
      "red/pink": "punainen/roosa", "orange/brown": "oranssi/ruskea", yellow: "keltainen",
      green: "vihreä", blue: "sininen", purple: "violetti", neutral: "neutraali",
    },
    mordant: {
      Alum: "Aluna", Iron: "Rauta", "Plant-based": "Kasviperäinen", None: "Ei puretusta",
      Other: "Muu", "Not recorded": "Ei kirjattu",
    },
    origin: {
      native: "alkuperäinen", archaeophyte: "muinaistulokas",
      "alien, established": "vieraslaji, vakiintunut", "alien, casual": "vieraslaji, satunnainen",
    },
    fiber: { wool: "villa", "not recorded": "ei kirjattu" },
    rank: { species: "laji", genus: "suku", infraspecific: "lajinsisäinen", cultivar: "lajike" },
    state: { dried: "kuivattu", fresh: "tuore", "half-dry": "puolikuiva" },
    part: {
      "aerial parts": "maanpäälliset osat", bark: "kuori", caps: "lakit", cones: "kävyt",
      cores: "siemenkodat", flowers: "kukat", fruit: "hedelmät", leaves: "lehdet",
      "peel/skin": "kuoret", roots: "juuret", seeds: "siemenet", shoots: "versot",
      "stems/twigs": "varret/oksat", "whole plant": "koko kasvi", wood: "puu",
    },
  },
};

export function cat(kind, value) {
  if (value == null || value === "") return value;
  const map = CATS[lang][kind] || {};
  // Plant parts can be combined ("leaves; flowers"): translate each part.
  if (kind === "part") return String(value).split("; ").map((p) => map[p] ?? p).join("; ");
  return map[value] ?? value;
}

const STRINGS = {
  en: {
    "app.title": "Natural Dyes of Finland",
    "app.subtitle": "BioColour dye samples, linked to where their source plants and fungi are recorded across the 21 biogeographical provinces",
    "app.loading": "Loading data…",
    "lang.label": "Language",
    "lang.en": "English",
    "lang.fi": "Suomi (Finnish)",

    "common.clickSelect": "Click to select",
    "common.clickDeselect": "Click to deselect",
    "common.records": "{n} records",
    "common.latest": "latest {year}",
    "common.checklistOnly": "checklist presence only",
    "common.notRecorded": "not recorded",
    "common.of": "{n} of {total}",

    "sources.button": "Sources",
    "sources.title": "Data sources",
    "sources.close": "Close",
    "sources.samples": "Dye samples",
    "sources.samplesText": "{source}. {records} records, merged to {samples} samples where the same recipe gave the same colour (ΔE*ab ≤ {de}).",
    "sources.occurrences": "Occurrences",
    "sources.occurrencesCount": "{n} records, {date}",
    "sources.occurrencesSince": "Only records from {year} onward are counted.",
    "sources.checklist": "Checklist",
    "sources.checklistText": "{source}: Finnish names, origin, Red List, protection, habitats, province status",
    "sources.provinces": "Provinces",
    "sources.scope": "Scope",
    "sources.scopeText": "{n} taxa with GBIF records in Finland since {year}. Not included: {list}",
    "sources.exported": "Exported",
    "sources.note": "Record counts measure recording effort, not abundance. An unshaded province means “not recorded”, not “absent”.",

    "spectrum.title": "Colour Spectrum",
    "spectrum.hint": "Click a hue band or drag the track below the strip to select a colour range. Shift-click bands to add or remove them, even if they aren't next to each other.",
    "spectrum.track": "Drag here to select a colour range · click empty track to clear",
    "spectrum.bandShown": "{shown} of {total} samples shown",
    "spectrum.hueAngle": "hue angle {from}°–{to}°",
    "spectrum.ordered": "Ordered muted → vivid",
    "spectrum.bandClick": "Click to select · shift-click to add or remove",

    "tip.mordant": "Mordant",
    "tip.merged": "{n} BioColour records merged",

    "filters.title": "Global Filters",
    "filters.resetAll": "Reset all",
    "filters.resetAllTitle": "Clear all filters and selections (Esc clears one step at a time)",
    "filters.selected": "Selected",
    "filters.clear": "clear",
    "filters.clearTitle": "Clear provinces, colour range and sample (keeps filters)",
    "filters.empty": "Click a province, colour band or sample to select it.",
    "filters.chipProvinces": "Provinces: {list}",
    "filters.chipColour": "Colour range",
    "filters.clearProvinces": "Clear provinces",
    "filters.clearColour": "Clear colour range",
    "filters.clearSample": "Clear sample",
    "filters.records": "Records per province",
    "filters.reset": "reset",
    "filters.any": "Any",
    "filters.anyTitle": "At least one record since {year}, or checklist presence",
    "filters.minTitle": "At least {n} occurrence records since {year}",
    "filters.taxaGroup": "Taxa group",
    "filters.conservation": "Conservation status",
    "filters.all": "all",
    "filters.onlyThis": "Double-click to show only this",
    "filters.help.lc": "Finnish Red List: LC, or not assessed (NA aliens, DD, or not in the checklist)",
    "filters.help.nt": "Finnish Red List: NT, VU, EN or CR",
    "filters.help.protected": "Legally protected (nationally or regionally)",
    "filters.help.invasive": "Listed invasive species: harvesting is encouraged",

    "table.title": "Samples",
    "table.count": "<b>{n}</b> of {total} samples · <b>{taxa}</b> taxa",
    "table.csv": "Download CSV",
    "table.csvTitle": "Download the rows currently shown as CSV",
    "table.empty": "No samples match the current filters and selections.",
    "table.colour": "Colour",
    "table.colourTitle": "Sort by spectrum position",
    "table.sample": "Sample",
    "table.merged": "{n} BioColour records merged (max ΔE {de})",
    "table.taxon": "Taxon",
    "table.group": "Group",
    "table.part": "Part",
    "table.mordant": "Mordant",
    "table.hue": "Hue family",
    "table.prov": "Prov.",
    "table.provTitle": "Provinces where the taxon is recorded (current thresholds)",
    "table.records": "Records",
    "table.recordsSelTitle": "Occurrence records of the taxon in the selected provinces",
    "table.recordsAllTitle": "Occurrence records of the taxon in Finland (recording effort, not abundance)",

    "map.title": "Provinces",
    "map.clear": "Clear",
    "map.clearTitle": "Clear selected provinces",
    "map.captionColour": "Dye taxa with the selected colours",
    "map.captionFilters": "Dye taxa matching filters",
    "map.captionTaxon": "Where <i>{name}</i> is recorded",
    "map.legendRamp": "Taxa per province",
    "map.legendProvinces": "{n} of {total} provinces",
    "map.legendRecords": "records (more = darker)",
    "map.legendChecklist": "checklist only",
    "map.legendNone": "not recorded",
    "map.selected": "Selected",
    "map.hovered": "Hovered",
    "map.tipCounts": "{taxa} dye taxa · {samples} samples",

    "details.sample": "Sample details",
    "details.province": "Province details",
    "details.nProvinces": "{n} provinces",
    "details.overview": "Overview",
    "details.hidden": "This sample is hidden by the current filters or selections.",
    "details.qc": "Quality flag: {flag}",
    "details.colour": "Colour",
    "details.hue": "Hue family",
    "details.chroma": "Chroma / hue",
    "details.sampleSection": "Sample",
    "details.mordant": "Mordant",
    "details.part": "Part",
    "details.fiber": "Fiber",
    "details.ratio": "Ratio",
    "details.mixed": "mixed dye",
    "details.bioRecords": "BioColour records",
    "details.mergedCount": "{n} merged · max ΔE {de}",
    "details.oneRecord": "1 record",
    "details.openRecord": "Open BioColour record {id}",
    "details.shown": "shown",
    "details.taxon": "Taxon",
    "details.group": "Group",
    "details.origin": "Origin in Finland",
    "details.redList": "Red List",
    "details.status": "Status",
    "details.protection": "Protection",
    "details.regional": "Regionally threatened",
    "details.habitats": "Habitats",
    "details.recordsSince": "Records since {year}",
    "details.samples": "Samples",
    "details.bioCount": "{n} BioColour records",
    "details.provinces": "Provinces",
    "details.provincesHelp": "South to north. Dashed: checklist only. Click to select.",
    "details.notRecorded": "Not recorded at the current records threshold.",
    "details.similar": "Similar colours",
    "details.similarHelp": "ΔE*ab, current filters",
    "details.lajiLink": "laji.fi taxon ↗",
    "details.clearSelection": "Clear selection",
    "details.rank": "{rank} of 21 south to north",
    "details.anyProvince": "Samples whose taxon is recorded in any of the selected provinces",
    "details.statSamples": "samples",
    "details.statTaxa": "taxa",
    "details.statRecords": "records",
    "details.statProvinces": "provinces",
    "details.paletteShown": "Palette (shown samples)",
    "details.perProvince": "Per province",
    "details.samplesTaxa": "samples · taxa",
    "details.deselect": "Click to deselect {name}",
    "details.topTaxa": "Most recorded taxa here",
    "details.recordsSamples": "records · samples",
    "details.none": "None",
    "details.clearProvinces": "Clear provinces",
    "details.palette": "Palette",
    "details.hueFamilies": "Hue families",
    "details.mordants": "Mordants",
    "details.intro": "Click a province to see what can be found there, select a colour range on the spectrum to see where it can be sourced, or pick a sample for full details and similar colours.",
    "details.colourRange": "Colour range: {list}",
    "details.clear": "clear",
    "details.noSamples": "No samples",
  },

  fi: {
    "app.title": "Suomen luonnonvärit",
    "app.subtitle": "BioColour-värjäysnäytteet ja Suomen 21 eliömaakunta, joissa niiden lähdekasveja ja -sieniä on havaittu",
    "app.loading": "Ladataan aineistoa…",
    "lang.label": "Kieli",
    "lang.en": "English (englanti)",
    "lang.fi": "Suomi",

    "common.clickSelect": "Valitse napsauttamalla",
    "common.clickDeselect": "Poista valinta napsauttamalla",
    "common.records": "{n} havaintoa",
    "common.latest": "viimeisin {year}",
    "common.checklistOnly": "vain lajiluettelossa",
    "common.notRecorded": "ei havaintoja",
    "common.of": "{n}/{total}",

    "sources.button": "Lähteet",
    "sources.title": "Aineistolähteet",
    "sources.close": "Sulje",
    "sources.samples": "Värjäysnäytteet",
    "sources.samplesText": "{source}. {records} tietuetta, jotka on yhdistetty {samples} näytteeksi, kun sama resepti tuotti saman värin (ΔE*ab ≤ {de}).",
    "sources.occurrences": "Havainnot",
    "sources.occurrencesCount": "{n} havaintoa, {date}",
    "sources.occurrencesSince": "Vain vuodesta {year} alkaen tehdyt havainnot lasketaan.",
    "sources.checklist": "Lajiluettelo",
    "sources.checklistText": "{source}: suomenkieliset nimet, alkuperä, uhanalaisuus, suojelu, elinympäristöt, esiintyminen maakunnittain",
    "sources.provinces": "Maakunnat",
    "sources.scope": "Rajaus",
    "sources.scopeText": "{n} taksonia, joista on GBIF-havaintoja Suomesta vuodesta {year} alkaen. Ei mukana: {list}",
    "sources.exported": "Viety",
    "sources.note": "Havaintomäärät kuvaavat havainnointia, eivät runsautta. Varjostamaton maakunta tarkoittaa ”ei havaintoja”, ei ”puuttuu”.",

    "spectrum.title": "Värispektri",
    "spectrum.hint": "Valitse värialue napsauttamalla sävyryhmää tai vetämällä nauhan alla olevaa uraa. Lisää tai poista ryhmiä Shift-napsautuksella, myös ei-vierekkäisiä.",
    "spectrum.track": "Valitse värialue vetämällä tästä · tyhjennä napsauttamalla tyhjää kohtaa",
    "spectrum.bandShown": "{shown}/{total} näytettä näkyvissä",
    "spectrum.hueAngle": "sävykulma {from}°–{to}°",
    "spectrum.ordered": "Järjestys: hillitystä kirkkaaseen",
    "spectrum.bandClick": "Valitse napsauttamalla · lisää tai poista Shift-napsautuksella",

    "tip.mordant": "Puretusaine",
    "tip.merged": "{n} BioColour-tietuetta yhdistetty",

    "filters.title": "Suodattimet",
    "filters.resetAll": "Palauta kaikki",
    "filters.resetAllTitle": "Tyhjennä kaikki suodattimet ja valinnat (Esc tyhjentää yksi kerrallaan)",
    "filters.selected": "Valittu",
    "filters.clear": "tyhjennä",
    "filters.clearTitle": "Tyhjennä maakunnat, värialue ja näyte (suodattimet säilyvät)",
    "filters.empty": "Valitse maakunta, sävyryhmä tai näyte napsauttamalla.",
    "filters.chipProvinces": "Maakunnat: {list}",
    "filters.chipColour": "Värialue",
    "filters.clearProvinces": "Tyhjennä maakunnat",
    "filters.clearColour": "Tyhjennä värialue",
    "filters.clearSample": "Tyhjennä näyte",
    "filters.records": "Havaintoja maakunnittain",
    "filters.reset": "palauta",
    "filters.any": "Kaikki",
    "filters.anyTitle": "Vähintään yksi havainto vuodesta {year} tai esiintyminen lajiluettelossa",
    "filters.minTitle": "Vähintään {n} havaintoa vuodesta {year}",
    "filters.taxaGroup": "Eliöryhmä",
    "filters.conservation": "Suojelutilanne",
    "filters.all": "kaikki",
    "filters.onlyThis": "Näytä vain tämä kaksoisnapsauttamalla",
    "filters.help.lc": "Suomen punainen kirja: LC tai arvioimatta (NA-vieraslajit, DD tai puuttuu lajiluettelosta)",
    "filters.help.nt": "Suomen punainen kirja: NT, VU, EN tai CR",
    "filters.help.protected": "Lailla rauhoitettu (valtakunnallisesti tai alueellisesti)",
    "filters.help.invasive": "Haitallinen vieraslaji: keruu on suositeltavaa",

    "table.title": "Näytteet",
    "table.count": "<b>{n}</b>/{total} näytettä · <b>{taxa}</b> taksonia",
    "table.csv": "Lataa CSV",
    "table.csvTitle": "Lataa näkyvät rivit CSV-tiedostona",
    "table.empty": "Mikään näyte ei vastaa nykyisiä suodattimia ja valintoja.",
    "table.colour": "Väri",
    "table.colourTitle": "Järjestä spektrin mukaan",
    "table.sample": "Näyte",
    "table.merged": "{n} BioColour-tietuetta yhdistetty (max ΔE {de})",
    "table.taxon": "Taksoni",
    "table.group": "Ryhmä",
    "table.part": "Osa",
    "table.mordant": "Puretusaine",
    "table.hue": "Sävyryhmä",
    "table.prov": "Maak.",
    "table.provTitle": "Maakunnat, joissa taksoni on havaittu (nykyiset rajat)",
    "table.records": "Havainnot",
    "table.recordsSelTitle": "Taksonin havainnot valituissa maakunnissa",
    "table.recordsAllTitle": "Taksonin havainnot Suomessa (kuvaa havainnointia, ei runsautta)",

    "map.title": "Maakunnat",
    "map.clear": "Tyhjennä",
    "map.clearTitle": "Tyhjennä valitut maakunnat",
    "map.captionColour": "Värjäystaksonit valituilla väreillä",
    "map.captionFilters": "Suodattimia vastaavat värjäystaksonit",
    "map.captionTaxon": "<i>{name}</i>: esiintyminen",
    "map.legendRamp": "Taksoneita maakunnittain",
    "map.legendProvinces": "{n}/{total} maakuntaa",
    "map.legendRecords": "havainnot (enemmän = tummempi)",
    "map.legendChecklist": "vain lajiluettelossa",
    "map.legendNone": "ei havaintoja",
    "map.selected": "Valittu",
    "map.hovered": "Osoitettu",
    "map.tipCounts": "{taxa} värjäystaksonia · {samples} näytettä",

    "details.sample": "Näytteen tiedot",
    "details.province": "Maakunnan tiedot",
    "details.nProvinces": "{n} maakuntaa",
    "details.overview": "Yleiskatsaus",
    "details.hidden": "Nykyiset suodattimet tai valinnat piilottavat tämän näytteen.",
    "details.qc": "Laatuhuomautus: {flag}",
    "details.colour": "Väri",
    "details.hue": "Sävyryhmä",
    "details.chroma": "Kroma / sävy",
    "details.sampleSection": "Näyte",
    "details.mordant": "Puretusaine",
    "details.part": "Osa",
    "details.fiber": "Kuitu",
    "details.ratio": "Suhde",
    "details.mixed": "seosväri",
    "details.bioRecords": "BioColour-tietueet",
    "details.mergedCount": "{n} yhdistetty · max ΔE {de}",
    "details.oneRecord": "1 tietue",
    "details.openRecord": "Avaa BioColour-tietue {id}",
    "details.shown": "näytetty",
    "details.taxon": "Taksoni",
    "details.group": "Ryhmä",
    "details.origin": "Alkuperä Suomessa",
    "details.redList": "Punainen kirja",
    "details.status": "Suojelutilanne",
    "details.protection": "Suojelu",
    "details.regional": "Alueellisesti uhanalainen",
    "details.habitats": "Elinympäristöt",
    "details.recordsSince": "Havainnot vuodesta {year}",
    "details.samples": "Näytteet",
    "details.bioCount": "{n} BioColour-tietuetta",
    "details.provinces": "Maakunnat",
    "details.provincesHelp": "Etelästä pohjoiseen. Katkoviiva: vain lajiluettelossa. Valitse napsauttamalla.",
    "details.notRecorded": "Ei havaintoja nykyisellä havaintorajalla.",
    "details.similar": "Samankaltaiset värit",
    "details.similarHelp": "ΔE*ab, nykyiset suodattimet",
    "details.lajiLink": "Taksoni laji.fi:ssä ↗",
    "details.clearSelection": "Tyhjennä valinta",
    "details.rank": "{rank}./21 etelästä pohjoiseen",
    "details.anyProvince": "Näytteet, joiden taksoni on havaittu jossakin valituista maakunnista",
    "details.statSamples": "näytettä",
    "details.statTaxa": "taksonia",
    "details.statRecords": "havaintoa",
    "details.statProvinces": "maakuntaa",
    "details.paletteShown": "Paletti (näkyvät näytteet)",
    "details.perProvince": "Maakunnittain",
    "details.samplesTaxa": "näytteet · taksonit",
    "details.deselect": "Poista valinta: {name}",
    "details.topTaxa": "Eniten havaitut taksonit",
    "details.recordsSamples": "havainnot · näytteet",
    "details.none": "Ei yhtään",
    "details.clearProvinces": "Tyhjennä maakunnat",
    "details.palette": "Paletti",
    "details.hueFamilies": "Sävyryhmät",
    "details.mordants": "Puretusaineet",
    "details.intro": "Valitse maakunta nähdäksesi, mitä sieltä löytyy, valitse spektristä värialue nähdäksesi, mistä sitä voi kerätä, tai valitse näyte nähdäksesi sen tiedot ja samankaltaiset värit.",
    "details.colourRange": "Värialue: {list}",
    "details.clear": "tyhjennä",
    "details.noSamples": "Ei näytteitä",
  },
};
