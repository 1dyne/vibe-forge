export const n2 = (x: number) => (Math.abs(x) < 0.005 ? 0 : x).toFixed(2).replace("-", "−");
export const signed = (x: number) => (x > 0 ? "+" : "") + n2(x);
export const pct = (p: number) => (p === 0 ? "0" : p < 0.001 ? "<0.1" : (p * 100).toFixed(1)) + "%";
/** Express a small fraction as "about n of every base" with base 100, 1 000 or 10 000 so that n ≥ 1. */
export const perBase = (p: number): { n: number; base: number } => {
  const base = p >= 0.01 ? 100 : p >= 0.001 ? 1000 : 10000;
  return { n: Math.max(1, Math.round(p * base)), base };
};
