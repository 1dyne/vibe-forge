import { has } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

export const flashPinUse: Rule = {
  info: { id: "flash-pin-use", title: "Pin reserved for the on-module flash / PSRAM is used", source: SRC.espGpioEsp32 + "; " + SRC.espGpioEsp32s3, assumption: false },
  run({ a, report }) {
    for (const use of a.boardUses) {
      if (!has(use.pin, "flash")) continue;
      report({ severity: "blocked", affected: [use.key], variant: "used", params: { pin: use.key }, evidence: `${use.key} is connected to the SPI flash/PSRAM${use.pin.note ? ` (${use.pin.note})` : ""}` });
    }
  },
};
