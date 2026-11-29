import type { Rule } from "../rule.js";

export const duplicateRef: Rule = {
  usesPinRoles: false,
  info: { id: "duplicate-ref", title: "Two parts share one reference name", source: "Input consistency: \"REF.PIN\" must point at exactly one part", assumption: false },
  run({ a, report }) {
    const count = new Map<string, number>();
    for (const p of a.parts) count.set(p.ref, (count.get(p.ref) ?? 0) + 1);
    for (const [ref, n] of count) if (n > 1) report({ severity: "blocked", affected: [ref], variant: "dup", params: { ref, n }, evidence: `${n} parts named ${ref}` });
  },
};
