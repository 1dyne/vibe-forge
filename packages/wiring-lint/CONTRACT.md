# Checker contract (shared by module-wiring-lint, print-rule-check, tolerance-stack)

These three libraries are independent open-source packages (MIT). Dalgrak Forge
(`1dyne/vibe-forge`) consumes all three through the same shape, so each one follows this contract.

## Package rules

- TypeScript, ESM, `strict`. **No Node-only APIs and no runtime dependencies** — the code must run
  unchanged in a browser, in a Next.js server route and in Node. Dev dependencies (typescript, vitest) are fine.
- Pure functions: JSON-serialisable input in, JSON-serialisable result out. No I/O, no network, no AI calls, no clock, no randomness.
- The input types are **self-contained**. Never import Dalgrak types. Dalgrak writes its own small adapter.
- `npm test` (vitest) and `npm run build` (tsc → `dist/` with `.d.ts`) must pass. Node 22.
- `package.json`: `"type": "module"`, `exports` pointing at `dist/index.js` + types, `"license": "MIT"`, `"sideEffects": false`.

## Result shape

```ts
export type Severity = "info" | "warning" | "blocked";

export type Finding = {
  /** Stable id, kebab-case, never reused for a different meaning. e.g. "logic-level-mismatch" */
  ruleId: string;
  severity: Severity;
  /** What the finding is about: part refs, "REF.PIN", net names, feature ids, dimension ids */
  affected: string[];
  /** One or two plain sentences a beginner can act on. In the requested locale. */
  message: string;
  /** The numbers that triggered it, e.g. "U1.G5 drives 3.3 V, HX1.VCC needs 4.8–5.5 V" */
  evidence: string;
  /** What to do about it, when there is a standard fix */
  fix?: string;
};

export type RuleInfo = {
  id: string;
  title: string;
  /** Where the threshold or rule comes from: datasheet, standard, recognised guide (URL or citation). */
  source: string | null;
  /** true when no source exists and the threshold is our own assumption — say so, never invent a source */
  assumption: boolean;
};

export type CheckResult = {
  findings: Finding[];
  summary: { blocked: number; warning: number; info: number };
  /** Rules that could not run because the input lacked the data (e.g. no voltage on a card) */
  skipped: Array<{ ruleId: string; why: string }>;
};

export type CheckOptions = { locale?: "ko" | "en"; disable?: string[] };
```

Every package exports: its main `check…(input, options?) => CheckResult`, `RULES: RuleInfo[]`, and the types above.

## Severity meaning (Dalgrak acts on this)

- `blocked` — following the design as-is damages a part, cannot be built, or cannot work. Dalgrak refuses to save the design.
- `warning` — likely to cause trouble; a person or an agent should look. Saved, but shown.
- `info` — worth knowing; never stops anything.

**A missing value is never a pass.** If a rule needs a number the input does not have, add it to `skipped` — do not guess and do not emit a finding from a made-up default.

## Honesty rules

- Every threshold has a `source`, or `assumption: true`. Do not invent sources or citations.
- Messages are for people with no hardware background: say what is wrong, why it matters, what to do. Korean (`ko`, 존댓말 해요체) is the default locale; English (`en`) is required too.
- `ruleId`s and the input schema are public API: document them in the README.

## Repository layout

```
src/index.ts        public API
src/rules/*.ts      one rule per file, each exporting its RuleInfo
src/messages/*.ts   ko / en text
test/*.test.ts      one test file per rule: a passing case and a failing case each
examples/load-cell-scale.json   a load-cell stock scale (ATOMS3 Lite + HX711 + 5 kg load cell, 3D-printed housing)
README.md           what it checks, input schema, rule table with sources, limits (what it does NOT check)
```
