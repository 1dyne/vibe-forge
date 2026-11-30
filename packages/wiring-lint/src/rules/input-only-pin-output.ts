import { has } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

export const inputOnlyPinOutput: Rule = {
  info: { id: "input-only-pin-output", title: "Output (or I2C) on an input-only pin", source: SRC.espGpioEsp32 + " — \"GPIO34-39 can only be set as input mode and do not have software-enabled pullup or pulldown functions\"", assumption: false },
  run({ a, report }) {
    for (const use of a.boardUses) {
      if (!has(use.pin, "input-only") || !use.needs.has("output")) continue;
      report({ severity: "blocked", affected: [use.key], variant: "output", params: { pin: use.key }, evidence: `${use.key} is input-only; output needed by ${use.because.get("output")?.join(", ")}` });
    }
  },
};
