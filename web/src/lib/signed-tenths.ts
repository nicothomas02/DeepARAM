/** A signed number to one decimal, "+0.6" or "−1.4", with the minus sign. Rounds first, so a value that rounds to zero
 *  reads "0.0", never "−0.0" (site review 2026-12-12: Gnar's measured −0.04 read "−0.0" on the PBE scorecard). */
export const signedTenths = (v: number, unit = "") => {
  const r = Math.round(v * 10) / 10;
  return `${r > 0 ? "+" : r < 0 ? "−" : ""}${Math.abs(r).toFixed(1)}${unit}`;
};
