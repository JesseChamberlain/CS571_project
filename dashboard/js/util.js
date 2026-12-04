import { t, cat, fmtInt, fmtNum, getLang } from "./i18n.js";

const d3 = window.d3;

// Language-aware number formatting lives in i18n.js; re-exported so views keep one import.
export { fmtInt, fmtNum };

export function esc(v) {
  return String(v ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
}

export function orMissing(v, f = (x) => esc(x)) {
  return v === null || v === undefined || v === "" ? '<span class="missing">—</span>' : f(v);
}

// Readable text colour on top of a given background.
export function textOn(hex) {
  return d3.lab(hex).l > 62 ? "#1d1d1f" : "#ffffff";
}

// Inline SVG strip of swatches, one slice per sample (palette summary).
export function paletteSvg(samples) {
  if (!samples.length) return `<div class="muted">${t("details.noSamples")}</div>`;
  const n = samples.length;
  const rects = samples.map((s, i) =>
    `<rect x="${i}" y="0" width="1.02" height="1" fill="${s.hex}"/>`).join("");
  return `<svg class="palette" viewBox="0 0 ${n} 1" preserveAspectRatio="none">${rects}</svg>`;
}

// Taxon line: scientific name, plus the Finnish name when the interface is in Finnish.
export function taxonLine(s, taxon) {
  const fi = getLang() === "fi" && taxon?.name_fi ? ` · ${esc(taxon.name_fi)}` : "";
  return `<i>${esc(s.sci_name)}</i>${fi}`;
}

export function sampleTip(s, taxon) {
  return `<div><span class="sw" style="background:${s.hex}"></span><b>${esc(s.label)}</b></div>
    <div>${taxonLine(s, taxon)}</div>
    <div class="dim">${esc(cat("hue", s.hue_family))} · ${esc(s.hex)} · L* ${fmtNum(s.L)} C* ${fmtNum(s.C)} h° ${fmtNum(s.h)}</div>
    <div class="dim">${t("tip.mordant")}: ${esc(s.mordant_raw || cat("mordant", s.mordant_group))}${s.part ? " · " + esc(cat("part", s.part)) : ""}</div>
    ${s.n_replicates > 1 ? `<div class="dim">${t("tip.merged", { n: s.n_replicates })}</div>` : ""}`;
}

export function downloadCsv(filename, rows) {
  const blob = new Blob([d3.csvFormat(rows)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
