import { markup } from './dom';

/** Direction sign: a plate with a point on the right and the black line that real ones have. w × h in 1/100 rem. */
export function sign(w: number, hgt: number, tip = hgt * .42): SVGSVGElement {
  const p = (d: number) => { const t = d * Math.hypot(tip, hgt / 2) / (hgt / 2), q = d * (Math.hypot(tip, hgt / 2) - tip) / (hgt / 2); return `M${d} ${d}H${(w - tip - q).toFixed(1)}L${(w - t).toFixed(1)} ${hgt / 2}L${(w - tip - q).toFixed(1)} ${hgt - d}H${d}Z`; };
  return markup(`<svg class="sign" viewBox="0 0 ${w} ${hgt}" style="width:${w / 100}rem;height:${hgt / 100}rem"><path class="plate" d="${p(3)}"/><path class="rim" d="${p(7.5)}"/></svg>`);
}
