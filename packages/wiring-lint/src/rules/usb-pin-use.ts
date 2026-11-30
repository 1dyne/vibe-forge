import { has } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

export const usbPinUse: Rule = {
  info: { id: "usb-pin-use", title: "USB data pin used as GPIO", source: SRC.espGpioEsp32s3 + " — \"GPIO19 and GPIO20 are used by USB-JTAG by default. If they are reconfigured to operate as normal GPIOs, USB-JTAG functionality will be disabled.\"", assumption: false },
  run({ a, report }) {
    for (const use of a.boardUses) {
      if (!has(use.pin, "usb")) continue;
      report({ severity: "warning", affected: [use.key], variant: "used", params: { pin: use.key }, evidence: `${use.key} carries USB D+/D−${use.pin.note ? ` (${use.pin.note})` : ""}` });
    }
  },
};
