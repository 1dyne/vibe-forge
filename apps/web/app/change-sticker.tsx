"use client";
import { IconRuler, IconWrench } from "./icons";
import { useState } from "react";
import type { Provisional } from "../lib/provisional";

// '바뀔 수 있어요' 스티커. 노란 테이프처럼 살짝 기울여 붙이고, 누르면 이유가 펼쳐진다.
// 낮은 단계(level "low": 치수만 직접 재면 되는 것)는 노란 스티커에 섞지 않고 옅은 쪽지로 따로 보인다.
export function ChangeSticker({ reasons, compact = false }: { reasons: Provisional[]; compact?: boolean }) {
  const [open, setOpen] = useState(false);
  const [lowOpen, setLowOpen] = useState(false);
  if (!reasons.length) return null;
  const main = reasons.filter((r) => r.level !== "low"), low = reasons.filter((r) => r.level === "low");
  return <>
    {main.length > 0 && <div className={`change-sticker ${compact ? "compact" : ""} ${open ? "open" : ""}`}>
      <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} title={main.map((r) => r.detail).join("\n")}>
        <span className="ic" aria-hidden><IconWrench/></span><b>바뀔 수 있어요</b><span className="tags">{main.map((r) => r.label).join(" · ")}</span>
      </button>
      {open && <ul>{main.map((r) => <li key={r.key}><b>{r.label}</b> {r.detail}</li>)}</ul>}
    </div>}
    {low.length > 0 && <div className={`measure-note ${compact ? "compact" : ""}`}>
      <button type="button" onClick={() => setLowOpen(!lowOpen)} aria-expanded={lowOpen} title={low.map((r) => r.detail).join("\n")}>
        <span aria-hidden><IconRuler/></span><b>{low.map((r) => r.label).join(" · ")}</b>
      </button>
      {lowOpen && <ul>{low.map((r) => <li key={r.key}>{r.detail}</li>)}</ul>}
    </div>}
  </>;
}
