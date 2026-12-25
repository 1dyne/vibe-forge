"use client";

import { useMemo, useState } from "react";
import { ensureBuildGuide, recordStep, reportStuck, resolveStuck, viewBuildGuide } from "../../../lib/build-guide";
import { demoBandProject } from "../../../lib/build-guide/demo";
import type { LocalProject } from "../../../lib/project-types";
import BuildPanel from "../../build-guide/build-panel";

function start(at: number, stuck: string | null, minutes: number | null, blocked: boolean): LocalProject {
  const project = demoBandProject();
  if (blocked) { project.build = null; project.housing = undefined; }
  ensureBuildGuide(project, "2026-12-25T00:00:00.000Z");
  if (!project.buildGuide) return project;
  if (minutes) { project.buildGuide.options = { sessionMinutes: minutes }; ensureBuildGuide(project, "2026-12-25T00:00:00.000Z"); }
  const live = project.buildGuide!;
  for (const step of live.guide.steps.slice(0, at)) live.state = recordStep(live, step.id, "done", "person");
  const here = live.guide.steps[at];
  if (stuck && here) { try { live.state = reportStuck(live.guide, live.state, { stepId: here.id, symptomId: stuck }, "demo", "2026-12-25T00:00:00.000Z").state; } catch { /* 그 단계에 없는 증상이면 그냥 둔다 */ } }
  return project;
}

export default function DemoBuild({ at, theme, stuck, minutes, blocked }: { at: number; theme?: "light" | "dark"; stuck: string | null; minutes: number | null; blocked: boolean }) {
  const first = useMemo(() => start(at, stuck, minutes, blocked), [at, stuck, minutes, blocked]);
  const [project, setProject] = useState(first);
  const [error, setError] = useState<string | null>(null);
  const [n, setN] = useState(0);
  const change = (fn: (p: LocalProject) => void) => {
    const next = structuredClone(project);
    try { fn(next); setError(null); setProject(next); } catch (e) { setError(e instanceof Error ? e.message : "다시 해 주세요."); }
  };
  return (
    <BuildPanel
      view={viewBuildGuide(project)} theme={theme} error={error}
      onNext={(stepId) => change((p) => { p.buildGuide!.state = recordStep(p.buildGuide!, stepId, "done", "person"); })}
      onStuck={(input) => change((p) => { p.buildGuide!.state = reportStuck(p.buildGuide!.guide, p.buildGuide!.state, { stepId: input.stepId, symptomId: input.symptomId, text: input.text, hasPhoto: !!input.photo }, `demo${n}`).state; setN(n + 1); })}
      onUnstuck={(stuckId) => change((p) => { p.buildGuide!.state = resolveStuck(p.buildGuide!.guide, p.buildGuide!.state, { stuckId, resolution: "직접 풀었어요." }, "person"); })}
    />
  );
}
