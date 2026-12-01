import { type Rule } from "../engine.js";
import type { MeshCtx } from "../mesh/context.js";
import { DENSITY, materialKey } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "mesh-volume-estimate",
  title: "Solid volume and material estimate",
  source: "Volume: divergence theorem over the closed mesh. Densities: assumption",
  assumption: true,
  level: "mesh",
  maxSeverity: "info",
  threshold: `info only. Mass = volume × density (${Object.entries(DENSITY).map(([k, v]) => `${k} ${v}`).join(", ")} g/cm³) as a solid upper bound; skipped for open meshes`,
  verifyAgainst: "Filament makers' datasheets are not on the allowed hosts; densities stay as remembered"
};

export const rule: Rule<MeshCtx> = {
  info,
  run(ctx) {
    for (const p of ctx.meshes) {
      const s = p.stats;
      if (!s) continue;
      if (s.openEdges || s.nonManifoldEdges || s.inconsistentEdges) { ctx.skip(info.id, p.id, p.name ?? p.id, [], { kind: "notClosed" }); continue; }
      const volume = Math.abs(s.signedVolume);
      const name = p.material ?? ctx.process.material;
      const key = materialKey(name);
      const rho = key ? DENSITY[key] : undefined;
      ctx.emit(info.id, "info", [p.id], ctx.t["mesh-volume-estimate"].volume({ ref: p.name ?? p.id, volume, grams: rho ? (volume / 1000) * rho : null, mat: key }));
    }
  }
};
