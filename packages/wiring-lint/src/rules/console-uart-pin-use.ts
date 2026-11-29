import { has } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

export const consoleUartPinUse: Rule = {
  info: { id: "console-uart-pin-use", title: "Serial-console / upload UART pins (TX0/RX0) used for wiring", source: SRC.espGpioEsp32 + " — \"TXD & RXD are usually used for flashing and debugging\"", assumption: false },
  run({ a, report }) {
    for (const use of a.boardUses) {
      if (!use.pin.note?.includes("console") || !(has(use.pin, "uart-tx") || has(use.pin, "uart-rx"))) continue;
      if (use.needs.has("uart-tx") || use.needs.has("uart-rx")) continue; // used as a UART on purpose
      report({ severity: "info", affected: [use.key], variant: "used", params: { pin: use.key }, evidence: `${use.key}: ${use.pin.note}` });
    }
  },
};
