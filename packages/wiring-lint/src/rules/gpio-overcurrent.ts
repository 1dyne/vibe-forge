import { fmtMa, has } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";
import { ledCurrent } from "./led-shared.js";

// Load on one GPIO: LEDs it drives plus parts that take supply or ground from it.
export const gpioOvercurrent: Rule = {
  info: { id: "gpio-overcurrent", title: "Current through one GPIO pin above the pin's limit", source: "The board pin's `maxCurrentMa` (from the chip datasheet) vs. loads computed by " + SRC.ohmsLaw, assumption: false },
  run({ a, report, skip }) {
    const loads = new Map<string, { board: string; limit: number | undefined; known: Array<[string, number]>; unknown: string[]; needs: string[] }>();
    const entry = (key: string, limit: number | undefined, board: string) => { const e = loads.get(key) ?? { board, limit, known: [], unknown: [], needs: [] }; loads.set(key, e); return e; };
    for (const path of a.ledPaths()) {
      if (!path.gpio) continue;
      const e = entry(path.gpio.key, path.gpio.pin.maxCurrentMa, path.gpio.board.ref);
      const i = ledCurrent(a, path);
      if (i == null) { e.unknown.push(path.led.ref); e.needs.push(`parts[${path.led.ref}].led.forwardVolts`, ...(path.resistor ? [`parts[${path.resistor.ref}].resistor.ohms`] : [])); } else if (i > 0) e.known.push([path.led.ref, i]);
    }
    for (const net of a.nets) {
      const g = a.gpioOn(net);
      if (!g?.pin || !g.part) continue;
      for (const end of net.ends) {
        if (!end.part || end.part.kind === "board" || !(has(end.pin, "power-in") || has(end.pin, "ground"))) continue;
        const e = entry(g.key, g.pin.maxCurrentMa, g.part.ref);
        const c = a.currentOf(end.part);
        if (c) e.known.push([end.part.ref, c.ma]); else { e.unknown.push(end.part.ref); e.needs.push(`parts[${end.part.ref}].current`); }
      }
    }
    // Whole-board limit (e.g. ATmega328P "DC Current VCC and GND Pins 200 mA"): sum of every known GPIO load.
    for (const board of a.boards()) {
      const total = board.board?.totalGpioCurrentMa;
      if (total == null) continue;
      const mine = [...loads.entries()].filter(([, e]) => e.board === board.ref);
      const sum = mine.reduce((s, [, e]) => s + e.known.reduce((t, [, i]) => t + i, 0), 0);
      if (sum > total) report({ severity: "blocked", affected: [board.ref, ...mine.map(([k]) => k)], variant: "total", params: { ref: board.ref, ma: fmtMa(sum), limit: fmtMa(total) }, evidence: `${board.ref}: ${mine.map(([k, e]) => `${k} ${fmtMa(e.known.reduce((t, [, i]) => t + i, 0))}`).join(" + ")} = ${fmtMa(sum)}; all GPIO together ${fmtMa(total)}` });
    }
    for (const [key, e] of loads) {
      const total = e.known.reduce((s, [, i]) => s + i, 0);
      const ev = `${key}: ${e.known.map(([r, i]) => `${r} ${fmtMa(i)}`).join(" + ") || "—"}${e.unknown.length ? ` + unknown (${e.unknown.join(", ")})` : ""} = ${e.unknown.length ? "≥ " : ""}${fmtMa(total)}; limit ${e.limit != null ? fmtMa(e.limit) : "unknown"}`;
      if (e.limit == null) { skip("noLimit", { pin: key }, [`parts[${e.board}].pins[${key.slice(e.board.length + 1)}].maxCurrentMa`]); continue; }
      if (total > e.limit) report({ severity: "blocked", affected: [key, ...e.known.map(([r]) => r)], variant: "over", params: { pin: key, ma: fmtMa(total), limit: fmtMa(e.limit) }, evidence: ev });
      else if (e.unknown.length) skip("unknownLoad", { pin: key, refs: e.unknown.join(", ") }, e.needs);
    }
  },
};
