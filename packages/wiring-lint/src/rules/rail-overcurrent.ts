import { fmtMa, has } from "../model.js";
import type { Rule } from "../rule.js";

export const railOvercurrent: Rule = {
  info: { id: "rail-overcurrent", title: "Total load on a board rail or regulator output above its limit", source: "The rail pin's / regulator's `maxCurrentMa` (from its datasheet) vs. the sum of each load's `current`", assumption: false },
  run({ a, report, skip }) {
    for (const net of a.nets.filter((n) => n.kind === "power")) {
      for (const src of net.ends.filter((e) => has(e.pin, "power-out"))) {
        const limit = src.pin!.maxCurrentMa ?? (src.part?.kind === "regulator" ? src.part.regulator?.maxCurrentMa : undefined);
        const parts = a.loadsOn(net).filter((p) => p !== src.part);
        if (!parts.length) continue;
        const known = parts.map((p) => [p, a.currentOf(p)] as const).filter(([, c]) => c).map(([p, c]) => [p.ref, c!.ma] as [string, number]);
        const unknown = parts.filter((p) => !a.currentOf(p)).map((p) => p.ref);
        const total = known.reduce((s, [, i]) => s + i, 0);
        if (limit == null) { skip("noLimit", { pin: src.key }, [`parts[${src.ref}].pins[${src.pin!.name}].maxCurrentMa`]); continue; }
        const ev = `${net.name} from ${src.key}: ${known.map(([r, i]) => `${r} ${fmtMa(i)}`).join(" + ") || "—"}${unknown.length ? ` + unknown (${unknown.join(", ")})` : ""} = ${unknown.length ? "≥ " : ""}${fmtMa(total)}; limit ${fmtMa(limit)}`;
        if (total > limit) report({ severity: "blocked", affected: [src.key, net.name, ...known.map(([r]) => r)], variant: "over", params: { pin: src.key, net: net.name, ma: fmtMa(total), limit: fmtMa(limit) }, evidence: ev });
        else if (unknown.length) skip("unknownLoad", { net: net.name, refs: unknown.join(", ") }, unknown.map((r) => `parts[${r}].current`));
        else if (total > 0.8 * limit) report({ severity: "info", affected: [src.key, net.name], variant: "near", params: { pin: src.key, ma: fmtMa(total), limit: fmtMa(limit) }, evidence: ev });
      }
    }
  },
};
