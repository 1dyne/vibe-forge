import { has } from "../model.js";
import type { Rule } from "../rule.js";
import { SRC } from "../sources.js";

export const i2cSdaSclSwapped: Rule = {
  info: { id: "i2c-sda-scl-swapped", title: "SDA wired to SCL (I2C lines swapped)", source: SRC.i2cBasics, assumption: false },
  run({ a, report }) {
    for (const net of a.nets) {
      const role = (e: (typeof net.ends)[number]) => {
        if (e.part?.kind === "board") {
          const fw = a.firmwareOf(e.key);
          if (fw.includes("i2c-sda")) return "sda";
          if (fw.includes("i2c-scl")) return "scl";
          if (e.part.board?.anyPinMux) return null; // any GPIO can be either; trust firmware only
        }
        if (has(e.pin, "i2c-sda")) return "sda";
        if (has(e.pin, "i2c-scl")) return "scl";
        return null;
      };
      const sda = net.ends.filter((e) => role(e) === "sda");
      const scl = net.ends.filter((e) => role(e) === "scl");
      if (!sda.length || !scl.length) continue;
      report({ severity: "blocked", affected: [net.name, ...sda.map((e) => e.key), ...scl.map((e) => e.key)], variant: "swapped", params: { net: net.name, sda: sda.map((e) => e.key).join(", "), scl: scl.map((e) => e.key).join(", ") }, evidence: `${net.name}: SDA ${sda.map((e) => e.key).join(", ")} + SCL ${scl.map((e) => e.key).join(", ")}` });
    }
  },
};
