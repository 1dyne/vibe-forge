"use client";
import { useEffect, useState } from "react";
import type { FitReport } from "../lib/shape/fit";
import type { BedFit, PrintFact, PrintTotals } from "../lib/shape/print-estimate";
import type { ShapeRecord, ShapeSource, Vec3 } from "../lib/shape/record";

// 프로젝트의 외형·출력 정보(/api/projects/[id]/shape)를 한 번 읽어 목업, 상상하기의 표, 준비하기의 출력 카드가 함께 쓴다.
// 출력 정보는 서버가 제작 파일을 실제로 깎아 잰 값이라 화면에서 다시 계산하지 않는다.
export type ShapeData = { record: ShapeRecord | null; source: ShapeSource; fit: FitReport | null; facts: PrintFact[]; totals: PrintTotals | null; ownBed: { size: Vec3; fits: Record<string, BedFit> } | null };
export type ShapeState = { data: ShapeData | null; failed: boolean };

export function useProjectShape(projectId: string | null, revision?: string | number): ShapeState {
  const [state, setState] = useState<ShapeState & { id: string | null }>({ id: null, data: null, failed: false });
  useEffect(() => {
    if (!projectId) return;
    let off = false;
    fetch(`/api/projects/${encodeURIComponent(projectId)}/shape`, { cache: "no-store" })
      .then((r) => (r.ok ? r.json() : Promise.reject(new Error(String(r.status)))))
      .then((data: ShapeData) => { if (!off) setState({ id: projectId, data, failed: false }); })
      .catch(() => { if (!off) setState((s) => ({ id: projectId, data: s.id === projectId ? s.data : null, failed: true })); });
    return () => { off = true; };
  }, [projectId, revision]);
  return state.id === projectId ? { data: state.data, failed: state.failed } : { data: null, failed: false };
}

const RANK: Record<BedFit, number> = { flat: 0, turn: 1, no: 2 };
/** 판에 올라가는지 한 낱말. 내 프린터가 적혀 있으면 그것, 아니면 흔한 220mm 판 */
export function bedLine(data: ShapeData): { fit: BedFit; text: string } | null {
  if (!data.totals) return null;
  const own = data.ownBed ? data.facts.map((f) => data.ownBed!.fits[f.id] ?? "flat").reduce<BedFit>((a, b) => (RANK[b] > RANK[a] ? b : a), "flat") : null;
  const fit = own ?? data.totals.worstBed["220"];
  return { fit, text: `${own ? "내 프린터" : "220mm 판"} ${{ flat: "가능", turn: "눕혀서", no: "불가" }[fit]}` };
}
