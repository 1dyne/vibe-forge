import type { Need } from "../analysis.js";
import { has } from "../model.js";
import type { Rule } from "../rule.js";
import type { PinRole } from "../types.js";
import { SRC } from "../sources.js";

const BUS: Array<[Need, PinRole]> = [["i2c-sda", "i2c-sda"], ["i2c-scl", "i2c-scl"], ["uart-tx", "uart-tx"], ["uart-rx", "uart-rx"], ["spi-sck", "spi-sck"], ["spi-mosi", "spi-mosi"], ["spi-miso", "spi-miso"]];

// On boards without a pin matrix (classic AVR), I2C/UART/SPI only exist on fixed pins.
export const peripheralPinCapability: Rule = {
  info: { id: "peripheral-pin-capability", title: "I2C / UART / SPI wired to a board pin that does not have that function", source: SRC.arduinoAvrVariant + "; " + SRC.espAnyPin, assumption: false },
  run({ a, report, skip }) {
    for (const use of a.boardUses) {
      for (const [need, role] of BUS) {
        if (!use.needs.has(need) || has(use.pin, role)) continue;
        const mux = use.board.board?.anyPinMux;
        if (mux == null) { skip("noMux", { ref: use.board.ref }, [`parts[${use.board.ref}].board.anyPinMux`]); continue; }
        const why = use.because.get(need)?.join(", ") ?? need;
        report({ severity: mux ? "info" : "blocked", affected: [use.key], variant: mux ? "remap" : "fixed", params: { pin: use.key, fn: need.toUpperCase() }, evidence: `${use.key} lacks ${role}; needed by ${why}${mux ? "; board routes peripherals to any GPIO" : ""}` });
      }
    }
  },
};
