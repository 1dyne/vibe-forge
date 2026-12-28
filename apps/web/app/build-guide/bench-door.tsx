"use client";
import dynamic from "next/dynamic";
import { useEffect, useState } from "react";
import { createPortal } from "react-dom";
import type { BuildBench } from "../../lib/bench/from-build";
import type { LocalProject } from "../../lib/project-types";
import { askFromBench } from "../bench/ask-bench";
import { IconFlame } from "../icons";
import s from "./build-guide.module.css";

// 3D 작업대로 가는 문. 지금 만드는 단계에서 바로 열린다. 되풀이·동작 확인 단계처럼 카드에 그림이 없는 때에도 늘 보인다.
const BenchViewScreen = dynamic(() => import("../bench/bench-view"), { ssr: false });

export default function BenchDoor({ bench, stepId, project }: { bench: BuildBench; stepId: string; project: LocalProject }) {
  const [at, setAt] = useState<number | null>(null);
  useEffect(() => { if (at == null) return; const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") setAt(null); }; window.addEventListener("keydown", onKey); return () => window.removeEventListener("keydown", onKey); }, [at]);
  const here = bench.index[stepId];
  return <>
    <button type="button" className={s.benchDoor} data-bench-open="" onClick={() => setAt(here ?? Math.min(...Object.values(bench.index)))}><IconFlame /><b>3D 작업대</b></button>
    {at != null && createPortal(<div className="bench-overlay"><BenchViewScreen kit={bench.kit} mode="project" startAt={at} onClose={() => setAt(null)} onAsk={(text, photos) => askFromBench(project, text, photos)} /></div>, document.body)}
  </>;
}
