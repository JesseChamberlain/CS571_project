const d3 = window.d3;

const tip = d3.select("body").append("div").attr("class", "tooltip");

export function showTip(event, html) {
  tip.html(html).style("opacity", 1);
  moveTip(event);
}

export function moveTip(event) {
  const pad = 14;
  const node = tip.node();
  const w = node.offsetWidth;
  const h = node.offsetHeight;
  let x = event.clientX + pad;
  let y = event.clientY + pad;
  if (x + w > window.innerWidth - 8) x = event.clientX - w - pad;
  if (y + h > window.innerHeight - 8) y = event.clientY - h - pad;
  tip.style("left", `${x}px`).style("top", `${y}px`);
}

export function hideTip() {
  tip.style("opacity", 0);
}
