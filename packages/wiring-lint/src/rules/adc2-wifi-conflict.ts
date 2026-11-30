import { has } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

export const adc2WifiConflict: Rule = {
  info: { id: "adc2-wifi-conflict", title: "ADC2 pin read while Wi-Fi is on (ESP32 family)", source: SRC.espAdc2Wifi, assumption: false },
  run({ a, report, skip }) {
    for (const use of a.boardUses) {
      if (!use.needs.has("adc") || !has(use.pin, "adc2") || has(use.pin, "adc")) continue;
      const wifi = a.input.radios?.wifi;
      if (wifi == null) { skip("noRadio", { pin: use.key }, ["radios.wifi"]); continue; }
      if (!wifi) continue;
      const classic = use.board.board?.family === "esp32";
      report({ severity: classic ? "blocked" : "warning", affected: [use.key], variant: classic ? "classic" : "other", params: { pin: use.key }, evidence: `${use.key} is ADC2${use.board.board?.family ? ` on ${use.board.board.family}` : ""}; radios.wifi = true` });
    }
  },
};
