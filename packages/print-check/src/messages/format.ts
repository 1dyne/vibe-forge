/** Number to a short string: at most 2 decimals, no trailing zeros. */
export function n(x: number): string {
  if (!Number.isFinite(x)) return String(x);
  const r = Math.round(x * 100) / 100;
  return (Object.is(r, -0) ? 0 : r).toString();
}
export function pct(x: number): string {
  return `${n(x * 100)}%`;
}
export function dims(v: readonly number[]): string {
  return v.map(n).join("×");
}
export type Msg = { message: string; evidence: string; fix?: string };
