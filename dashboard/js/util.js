const d3 = window.d3;

export const fmtInt = d3.format(",d");
export const fmt1 = d3.format(".1f");

export const GROUP_LABEL = {
  "vascular plant": "Plants",
  fungus: "Fungi",
  lichen: "Lichens",
  alga: "Algae",
};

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
  if (!samples.length) return '<div class="muted">No samples</div>';
  const n = samples.length;
  const rects = samples.map((s, i) =>
    `<rect x="${i}" y="0" width="1.02" height="1" fill="${s.hex}"/>`).join("");
  return `<svg class="palette" viewBox="0 0 ${n} 1" preserveAspectRatio="none">${rects}</svg>`;
}

export function sampleTip(s) {
  return `<div><span class="sw" style="background:${s.hex}"></span><b>${esc(s.label)}</b></div>
    <div><i>${esc(s.sci_name)}</i></div>
    <div class="dim">${esc(s.hue_family)} · ${esc(s.hex)} · L* ${s.L} C* ${s.C} h° ${s.h}</div>
    <div class="dim">Mordant: ${esc(s.mordant_raw || s.mordant_class)}${s.part ? " · " + esc(s.part) : ""}</div>
    ${s.n_replicates > 1 ? `<div class="dim">${s.n_replicates} BioColour records merged</div>` : ""}`;
}

export function downloadCsv(filename, rows) {
  const blob = new Blob([d3.csvFormat(rows)], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
