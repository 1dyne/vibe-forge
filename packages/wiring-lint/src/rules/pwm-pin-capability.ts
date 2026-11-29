import { has, hasAny } from "../model.js";
import type { Rule } from "../rule.js";

export const pwmPinCapability: Rule = {
  info: { id: "pwm-pin-capability", title: "PWM needed on a pin without PWM", source: "The board's own pin table (pins marked `pwm`), e.g. ArduinoCore-avr digitalPinHasPWM (D3, D5, D6, D9, D10, D11); ESP32 LEDC can use any output GPIO (GPIO matrix)", assumption: false },
  run({ a, report }) {
    for (const use of a.boardUses) {
      if (!use.needs.has("pwm") || has(use.pin, "pwm")) continue;
      if (use.board.board?.anyPinMux && !hasAny(use.pin, ["input-only"])) continue;
      report({ severity: "warning", affected: [use.key], variant: "noPwm", params: { pin: use.key }, evidence: `${use.key} has no PWM; needed by ${use.because.get("pwm")?.join(", ")}` });
    }
  },
};
