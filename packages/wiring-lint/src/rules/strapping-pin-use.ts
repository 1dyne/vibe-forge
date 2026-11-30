import { has } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

export const strappingPinUse: Rule = {
  info: { id: "strapping-pin-use", title: "Boot strapping pin used for wiring", source: SRC.espStrapping + "; " + SRC.esptoolBoot, assumption: false },
  run({ a, report }) {
    for (const use of a.boardUses) {
      if (!has(use.pin, "strapping")) continue;
      const pulled = use.nets.some((n) => a.pullUpsOn(n).length > 0) || use.nets.some((n) => n.ends.some((e) => e.part?.i2c?.pullUps));
      report({ severity: "warning", affected: [use.key], variant: pulled ? "pulled" : "used", params: { pin: use.key, note: use.pin.note ?? "" }, evidence: `${use.key} is a strapping pin${use.pin.note ? ` (${use.pin.note})` : ""}${pulled ? "; a pull-up on this net sets its level at reset" : ""}` });
    }
  },
};
