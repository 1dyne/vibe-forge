"use client";
import { useState } from "react";
import { SCALE_RANGE, needsScale, type ShapeUpload } from "../lib/uploads/types";

// 크기 맞추기: 가장 긴 변을 몇 mm로 할지 정하면 서버가 메시 전체를 같은 비율로 키우거나 줄인다.
// 그림에서 만든 외형은 실제 치수가 없어서 먼저 이것을 물어야 한다. 사람이 올린 파일(단위가 틀린 채 내보낸 것 등)에도 쓸 수 있다.
export function UploadScale({ upload: u, busy, onPatch }: { upload: ShapeUpload; busy: boolean; onPatch: (u: ShapeUpload, body: Record<string, unknown>, label: string) => void }) {
  const must = needsScale(u);
  const [text, setText] = useState(u.scale ? String(u.scale.longestMm) : "");
  if (!u.measure || u.format === "step") return null;
  const value = Number(text);
  const ok = text.trim() !== "" && Number.isFinite(value) && value >= SCALE_RANGE.min && value <= SCALE_RANGE.max;
  const longest = Math.max(...u.measure.sizeMm);
  const preview = ok && longest > 0 ? u.measure.sizeMm.map((v) => (v * value / longest).toFixed(1)).join(" × ") : null;
  const form = <form className="upload-scale-form" onSubmit={(e) => { e.preventDefault(); if (ok) onPatch(u, { longestMm: value }, "크기를 맞추고 있어요"); }}>
    <label>가장 긴 변을 몇 mm로 할까요<input type="number" inputMode="decimal" min={SCALE_RANGE.min} max={SCALE_RANGE.max} step="0.1" value={text} onChange={(e) => setText(e.target.value)} placeholder="예: 60" /></label>
    <button type="submit" disabled={busy || !ok}>이 크기로 맞추기</button>
    {preview && <small className="muted">맞추면 가로 × 세로 × 높이가 {preview}mm가 돼요.</small>}
    {text.trim() !== "" && !ok && <small className="muted">{SCALE_RANGE.min}mm에서 {SCALE_RANGE.max}mm 사이로 적어 주세요.</small>}
  </form>;
  // 돌리기: 그림에서 만든 외형은 좌표축이 달라 누워 있을 수 있다. 모양과 크기는 그대로이고 어느 쪽이 위인지만 바뀐다
  const turn = <div className="upload-turn" role="group" aria-label="세우기와 돌리기">
    <span>세우기·돌리기 (90도씩)</span>
    <button type="button" disabled={busy} onClick={() => onPatch(u, { turn: "x" }, "돌리고 있어요")}>앞뒤로 눕히기·세우기</button>
    <button type="button" disabled={busy} onClick={() => onPatch(u, { turn: "y" }, "돌리고 있어요")}>옆으로 눕히기·세우기</button>
    <button type="button" disabled={busy} onClick={() => onPatch(u, { turn: "z" }, "돌리고 있어요")}>제자리에서 돌리기</button>
    <small className="muted">위의 3D 그림에서 높이 방향이 위예요. 누워 있으면 세워 주세요. 네 번 누르면 제자리로 와요.</small>
  </div>;
  if (must) return <div className="upload-scale must" role="group" aria-label="크기 정하기">
    <b>먼저 크기를 정해 주세요</b>
    <p>그림에서 만든 외형이라 실제 치수가 없어요. 위에 보이는 치수는 파일 안의 숫자일 뿐이에요. 가장 긴 변을 정하면 그 크기로 맞추고, 치수와 닫힌 면, 부품이 들어가는지, 속을 다시 재요.</p>
    {form}
    {turn}
  </div>;
  return <details className="upload-scale"><summary>크기 맞추기·돌리기{u.scale ? ` (가장 긴 변 ${u.scale.longestMm}mm로 맞췄어요)` : ""}</summary>
    <p className="muted">단위가 틀리게 나왔거나 다른 크기로 만들고 싶을 때, 가장 긴 변을 정하면 전체를 같은 비율로 맞춰요. 3MF는 STL로 바뀌어 저장돼요.</p>
    {form}
    {turn}
  </details>;
}
