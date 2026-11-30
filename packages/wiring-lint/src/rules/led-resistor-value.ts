import { fmtMa, fmtOhm, fmtV } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";
import { ledCurrent } from "./led-shared.js";

export const ledResistorValue: Rule = {
  info: { id: "led-resistor-value", title: "LED series resistor gives too much (or too little) current", source: SRC.ohmsLaw + "; LED limits from the part's `led.maxCurrentMa` / `led.currentMa`", assumption: false },
  run({ a, report, skip }) {
    for (const p of a.ledPaths()) {
      if (!p.resistor) continue;
      const vf = p.led.led?.forwardVolts, r = p.resistor.resistor?.ohms, top = a.sourceVolts(p.topNet, p.gpio);
      const i = ledCurrent(a, p);
      if (i == null || vf == null || r == null || top == null) { skip("missing", { ref: p.led.ref }, [...(vf == null ? [`parts[${p.led.ref}].led.forwardVolts`] : []), ...(r == null ? [`parts[${p.resistor.ref}].resistor.ohms`] : []), ...(top == null ? [p.topNet ? `nets[${p.topNet.name}].voltage` : `parts[${p.led.ref}].pins`] : [])]); continue; }
      const target = p.led.led?.currentMa, max = p.led.led?.maxCurrentMa;
      const ev = `${p.led.ref}: (${fmtV(top)} − Vf ${fmtV(vf)}) / ${fmtOhm(r)} = ${fmtMa(i)}${max != null ? `; LED max ${fmtMa(max)}` : ""}`;
      const aim = target ?? max;
      const suggest = aim != null && aim > 0 && top > vf ? fmtOhm(((top - vf) / aim) * 1000) : "";
      if (top <= vf) report({ severity: "warning", affected: [p.led.ref], variant: "noLight", params: { ref: p.led.ref, top: fmtV(top), vf: fmtV(vf) }, evidence: ev });
      else if (max != null && i > max) report({ severity: "blocked", affected: [p.led.ref, p.resistor.ref], variant: "over", params: { ref: p.led.ref, r: fmtOhm(r), ma: fmtMa(i), max: fmtMa(max), suggest }, evidence: ev });
      else if (max == null && target == null) skip("noLimit", { ref: p.led.ref }, [`parts[${p.led.ref}].led.maxCurrentMa`]);
      else if (target != null && i < target * 0.2) report({ severity: "info", affected: [p.led.ref, p.resistor.ref], variant: "dim", params: { ref: p.led.ref, ma: fmtMa(i), suggest }, evidence: ev });
      const w = p.resistor.resistor?.watts;
      if (w != null) { const pw = (i / 1000) ** 2 * r; if (pw > w) report({ severity: "blocked", affected: [p.resistor.ref], variant: "power", params: { ref: p.resistor.ref, mw: Math.round(pw * 1000), w: Math.round(w * 1000) }, evidence: `${p.resistor.ref}: (${fmtMa(i)})² × ${fmtOhm(r)} = ${Math.round(pw * 1000)} mW > ${Math.round(w * 1000)} mW` }); }
    }
  },
};
