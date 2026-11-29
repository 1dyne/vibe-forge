import { hasAny } from "../model.js";
import type { Rule } from "../rule.js";

export const adcPinCapability: Rule = {
  info: { id: "adc-pin-capability", title: "Analog reading on a pin without an ADC", source: "The board's own pin table (pins marked `adc` / `adc2`), e.g. ESP-IDF GPIO tables, ArduinoCore-avr A0–A7, pico-sdk GPIO26–29", assumption: false },
  run({ a, report }) {
    for (const use of a.boardUses) {
      if (!use.needs.has("adc") || hasAny(use.pin, ["adc", "adc2"])) continue;
      report({ severity: "blocked", affected: [use.key], variant: "noAdc", params: { pin: use.key }, evidence: `${use.key} has no ADC; analog needed by ${use.because.get("adc")?.join(", ")}` });
    }
  },
};
