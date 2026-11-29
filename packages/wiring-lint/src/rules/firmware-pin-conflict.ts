import type { Rule } from "../rule.js";

export const firmwarePinConflict: Rule = {
  usesPinRoles: false,
  info: { id: "firmware-pin-conflict", title: "One pin given two different jobs in the firmware", source: "A GPIO has one function at a time", assumption: false },
  run({ a, report }) {
    for (const [key, list] of a.firmwareByKey) {
      const uses = [...new Set(list.map((f) => f.use))];
      if (uses.length < 2) continue;
      report({ severity: "blocked", affected: [key], variant: "two", params: { pin: key, uses: list.map((f) => `${f.label ?? f.use}`).join(", ") }, evidence: `${key}: ${list.map((f) => `${f.use}${f.label ? ` (${f.label})` : ""}`).join(" + ")}` });
    }
  },
};
