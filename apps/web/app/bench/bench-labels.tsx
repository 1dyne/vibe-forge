"use client";
import { useEffect, useRef, useState } from "react";
import type { BenchApi } from "./bench-scene";
import type { BenchLabel } from "../../lib/bench/labels";
import { layoutLabels, layoutProblems, leaderEnd, pickCorner, type Layout, type Rect } from "../../lib/bench/label-layout";
import BenchSection, { SECTION_H, SECTION_W } from "./bench-section";
import type { SectionSpec } from "../../lib/bench/section";
import type { JointLook } from "../../lib/bench/solder-model";

export type SectionView = { spec: SectionSpec; look?: JointLook; readout?: string; tag?: string };

// 작업대 위 2D 라벨 층: 사람 말 라벨 + 지시선. 3D 스프라이트 대신 화면 px로 놓아서
// 겹침을 숫자로 검사하고 고칠 수 있다 (lib/bench/label-layout.ts).

const FONT = '600 13px "IBM Plex Sans KR", system-ui, sans-serif';
const LINE = 17, PADX = 8, PADY = 5;

let measureCtx: CanvasRenderingContext2D | null = null;
function textW(s: string): number {
  if (!measureCtx) measureCtx = document.createElement("canvas").getContext("2d");
  if (!measureCtx) return s.length * 9;
  measureCtx.font = FONT; return measureCtx.measureText(s).width;
}
const sizeOf = (l: BenchLabel) => ({ w: Math.ceil(Math.max(...l.lines.map(textW))) + PADX * 2, h: l.lines.length * LINE + PADY * 2 });

type Frame = { layout: Layout; labels: BenchLabel[]; points: Array<[number, number]>; band: Rect; inset: Rect | null; insetAt: [number, number] | null };

export default function BenchLabels({ api, labels, band, hidden, section, reserve }: { api: BenchApi | null; labels: BenchLabel[]; band: Rect; hidden?: boolean; section?: SectionView | null; /** 그림 위의 단추 자리: 이름표를 놓지 않는다 */ reserve?: Rect[] }) {
  const [frame, setFrame] = useState<Frame | null>(null);
  const last = useRef("");
  useEffect(() => {
    if (!api || hidden) { setFrame(null); last.current = ""; return; }
    let raf = 0, alive = true;
    const tick = () => {
      if (!alive) return;
      raf = requestAnimationFrame(tick);
      const sc = api.screen([...labels.map((l) => l.at), ...(section ? [section.spec.at] : [])]);
      const insetAt = section ? sc.at[labels.length] ?? null : null;
      const items = labels.flatMap((l, i) => { const p = sc.at[i]; return p ? [{ id: l.id, ax: p[0], ay: p[1], priority: l.priority, ...sizeOf(l) }] : []; });
      // 같은 자리면 다시 풀지 않는다 (흔들림·계산 줄이기)
      const key = items.map((i) => `${i.id}@${Math.round(i.ax / 2)},${Math.round(i.ay / 2)}`).join("|") + `|${band.x},${band.y},${band.w},${band.h}|${(reserve ?? []).map((r) => `${r.x},${r.w}`).join(";")}|${section?.spec.kind ?? ""}|${insetAt?.map((v) => Math.round(v / 2)).join(",") ?? ""}`;
      if (key === last.current) return;
      last.current = key;
      // 단면 확대창은 띠가 충분히 클 때만 (작으면 라벨이 먼저다)
      const inset = section && band.h >= SECTION_H + 40 ? pickCorner(band, SECTION_W, SECTION_H, [...sc.points, ...items.map((i) => [i.ax, i.ay] as [number, number])]) : null;
      const layout = layoutLabels(items, band, sc.points, sc.soft, {
        reserve: [...(reserve ?? []), ...(inset ? [inset] : [])],
        lineH: 20,
        legendW: (ids) => Math.max(...ids.map((id, n) => { const l = labels.find((x) => x.id === id)!; return textW(`${n + 1}  ${l.lines.join(" ")}`); })) + 18
      });
      setFrame({ layout, labels, points: sc.points, band, inset, insetAt });
    };
    tick();
    return () => { alive = false; cancelAnimationFrame(raf); };
  }, [api, labels, band, hidden, section?.spec, reserve]);

  // 캡처 시트가 읽는 검수 숫자
  useEffect(() => {
    const w = window as unknown as { __benchLabelOverlaps?: () => number; __benchLabelWhy?: () => string[] };
    w.__benchLabelOverlaps = () => (frame ? layoutProblems(frame.layout, frame.band, frame.points) : 0);
    w.__benchLabelWhy = () => { const why: string[] = []; if (frame) layoutProblems(frame.layout, frame.band, frame.points, why); return why; };
  }, [frame]);

  if (!frame || hidden) return null;
  const { layout, inset, insetAt } = frame;
  const byId = new Map(frame.labels.map((l) => [l.id, l]));
  return (
    <svg className="bench-labels" aria-hidden width="100%" height="100%">
      {layout.placed.map((p) => {
        const l = byId.get(p.id); if (!l) return null;
        const [ex, ey] = leaderEnd(p);
        if (p.badge) return (
          <g key={p.id} className={`lb ${l.tone}`}>
            <line x1={p.ax} y1={p.ay} x2={p.box.x + 10} y2={p.box.y + 10} className="leader" />
            <circle cx={p.ax} cy={p.ay} r={3} className="dot" />
            <circle cx={p.box.x + 10} cy={p.box.y + 10} r={10} className="badge" />
            <text x={p.box.x + 10} y={p.box.y + 14.5} textAnchor="middle" className="badge-t">{p.badge}</text>
          </g>
        );
        return (
          <g key={p.id} className={`lb ${l.tone}`}>
            <line x1={p.ax} y1={p.ay} x2={ex} y2={ey} className="leader" />
            <circle cx={p.ax} cy={p.ay} r={3} className="dot" />
            <rect x={p.box.x} y={p.box.y} width={p.box.w} height={p.box.h} rx={7} className="box" />
            {l.lines.map((line, i) => <text key={i} x={p.box.x + PADX * p.scale} y={p.box.y + (PADY + 13 + i * LINE) * p.scale} style={{ fontSize: `${13 * p.scale}px` }} className={i ? "t2" : "t1"}>{line}</text>)}
          </g>
        );
      })}
      {inset && section && <>
        {insetAt && (() => { const ex = Math.min(Math.max(insetAt[0], inset.x), inset.x + inset.w), ey = Math.min(Math.max(insetAt[1], inset.y), inset.y + inset.h); return <g className="sx-lead"><line x1={insetAt[0]} y1={insetAt[1]} x2={ex} y2={ey} /><circle cx={insetAt[0]} cy={insetAt[1]} r={4} /></g>; })()}
        <BenchSection spec={section.spec} look={section.look} readout={section.readout} tag={section.tag} x={inset.x} y={inset.y} />
      </>}
      {layout.legend && (
        <g className="legend">
          <rect x={layout.legend.box.x} y={layout.legend.box.y} width={layout.legend.box.w} height={layout.legend.box.h} rx={8} className="box" />
          {layout.legend.ids.map((id, n) => { const l = byId.get(id); return l ? <text key={id} x={layout.legend!.box.x + 9} y={layout.legend!.box.y + 4 + layout.legend!.lineH * (n + 0.75)} className="t1"><tspan className="num">{n + 1}</tspan>  {l.lines.join(" ")}</text> : null; })}
        </g>
      )}
    </svg>
  );
}
