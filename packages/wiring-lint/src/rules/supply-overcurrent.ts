import { fmtMa } from "../model.js";
import type { Rule } from "../rule.js";

export const supplyOvercurrent: Rule = {
  usesPinRoles: false,
  info: { id: "supply-overcurrent", title: "Total current of all parts above what the supply can deliver", source: "`supply.maxCurrentMa` vs. the sum of every part's `current` (including the board)", assumption: false },
  run({ a, report, skip }) {
    const limit = a.input.supply?.maxCurrentMa;
    if (limit == null) { skip("noLimit", {}, ["supply.maxCurrentMa"]); return; }
    const powered = a.parts.filter((p) => p.kind !== "resistor" && p.kind !== "capacitor" && p.kind !== "diode" && p.kind !== "load-cell" && p.kind !== "button" && p.kind !== "switch");
    const known = powered.map((p) => [p.ref, a.currentOf(p)?.ma] as const).filter(([, i]) => i != null) as Array<[string, number]>;
    const unknown = powered.filter((p) => !a.currentOf(p)).map((p) => p.ref);
    const total = known.reduce((s, [, i]) => s + i, 0);
    const ev = `${known.map(([r, i]) => `${r} ${fmtMa(i)}`).join(" + ") || "—"}${unknown.length ? ` + unknown (${unknown.join(", ")})` : ""} = ${unknown.length ? "≥ " : ""}${fmtMa(total)}; supply ${a.input.supply!.kind} ${fmtMa(limit)}`;
    if (total > limit) report({ severity: "blocked", affected: known.map(([r]) => r), variant: "over", params: { ma: fmtMa(total), limit: fmtMa(limit), kind: a.input.supply!.kind }, evidence: ev });
    else if (unknown.length) skip("unknownLoad", { refs: unknown.join(", ") }, unknown.map((r) => `parts[${r}].current`));
  },
};
