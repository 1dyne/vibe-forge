"use client";
import type { SectionSpec } from "../../lib/bench/section";
import type { JointLook } from "../../lib/bench/solder-model";

// 단면 확대창 (2D SVG). 그림 단위는 px, 1mm = K px. 실제 비율이 아니라서 늘 "실제 비율 아님"을 붙인다.
// 납땜 종류는 열 모델의 접합부 상태(JointLook)를 받아 납 모양·색·패드 들뜸을 그린다.

export const SECTION_W = 184, SECTION_H = 178;
const K = 17; // px per mm (그림용)
const INK = "#1d2033";
const CU = "#d98a52", FR4 = "#3f9a6b", TIN = "#c9ced6", TIN_DARK = "#8e939b", PLASTIC = "#2b2d33", STEEL = "#aeb4bd";

/** 11px 글자 폭 어림 (한글 11px, 그 밖 6.4px) */
const noteW = (t: string) => [...t].reduce((a, c) => a + (/[가-힣]/.test(c) ? 11 : 6.4), 0);
/** 지시선 달린 작은 설명. 글자가 확대창 밖·제목·바닥 글과 겹치지 않게 자리를 숫자로 당긴다 */
function Note({ x, y, tx, ty, text, anchor = "start" }: { x: number; y: number; tx: number; ty: number; text: string; anchor?: "start" | "end" | "middle" }) {
  const w = noteW(text), m = 6;
  let left = anchor === "start" ? tx + 2 : anchor === "end" ? tx - 2 - w : tx - w / 2;
  left = Math.min(SECTION_W - m - w, Math.max(m, left));
  const ty2 = Math.min(SECTION_H - 46, Math.max(32, ty));
  const ex = Math.min(Math.max(x, left), left + w);
  return <g className="sx-note"><line x1={x} y1={y} x2={ex} y2={ty2} stroke={INK} strokeWidth={1} /><circle cx={x} cy={y} r={1.8} fill={INK} /><rect x={left - 2} y={ty2 - 8} width={w + 4} height={14} fill="#fbf8f1" opacity={0.85} /><text x={left} y={ty2 + 4}>{text}</text></g>;
}

function Hatch({ x, y, w, h, color = FR4 }: { x: number; y: number; w: number; h: number; color?: string }) {
  const lines = [];
  for (let s = -h; s < w; s += 6) lines.push(<line key={s} x1={x + s} y1={y + h} x2={x + s + h} y2={y} stroke="rgba(0,0,0,.28)" strokeWidth={1} />);
  return <g><clipPath id={`c${x}${y}`}><rect x={x} y={y} width={w} height={h} /></clipPath><rect x={x} y={y} width={w} height={h} fill={color} /><g clipPath={`url(#c${x}${y})`}>{lines}</g><rect x={x} y={y} width={w} height={h} fill="none" stroke={INK} strokeWidth={1.2} /></g>;
}

/** 오목한 원뿔(필렛) 단면: 패드 바깥 끝에서 다리까지. fill 0~1, h = 높이(px) */
function filletPath(cx: number, base: number, padR: number, leadR: number, h: number, up: number) {
  // up = -1이면 위로 자란다 (화면 y는 아래가 +)
  const pts: string[] = [];
  const n = 10;
  for (let i = 0; i <= n; i++) { const t = i / n, r = padR - (padR - leadR) * Math.sqrt(t), z = h * t * t * 0.35 + h * t * 0.65 * t; pts.push(`${cx - r},${base + up * z}`); }
  for (let i = n; i >= 0; i--) { const t = i / n, r = padR - (padR - leadR) * Math.sqrt(t), z = h * t * t * 0.35 + h * t * 0.65 * t; pts.push(`${cx + r},${base + up * z}`); }
  return `M${pts.join(" L")} Z`;
}

function SolderTHT({ spec, look }: { spec: SectionSpec; look?: JointLook }) {
  const cx = SECTION_W / 2, top = 92; // 납땜 면(윗면) y
  const t = 1.6 * K, hole = 0.5 * K, pad = 1.0 * K;
  const leadR = spec.lead === "wire" ? 0.42 * K : 0.32 * K;
  const L = look ?? { wet: 1, ball: 0, oxid: 0, lift: 0, hot: 0, liquid: false };
  const lift = L.lift * 6;
  const sMat = L.oxid > 0.5 ? TIN_DARK : TIN;
  const h = Math.min(1, L.wet) * 1.25 * K;
  return <g>
    <Hatch x={cx - 3.4 * K} y={top} w={3.4 * K - hole} h={t} />
    <Hatch x={cx + hole} y={top} w={3.4 * K - hole} h={t} />
    {/* 도금된 구멍 벽 + 아래 패드 */}
    <rect x={cx - hole - 2} y={top} width={2} height={t} fill={CU} /><rect x={cx + hole} y={top} width={2} height={t} fill={CU} />
    <rect x={cx - hole - pad} y={top + t} width={pad} height={3} fill={CU} stroke={INK} strokeWidth={0.8} /><rect x={cx + hole} y={top + t} width={pad} height={3} fill={CU} stroke={INK} strokeWidth={0.8} />
    {/* 윗면 패드 (들뜨면 비스듬히) */}
    <g transform={`rotate(${-L.lift * 10} ${cx - hole - pad} ${top})`}><rect x={cx - hole - pad} y={top - 3 - lift} width={pad} height={3} fill={CU} stroke={INK} strokeWidth={0.8} /></g>
    <g transform={`rotate(${L.lift * 10} ${cx + hole + pad} ${top})`}><rect x={cx + hole} y={top - 3 - lift} width={pad} height={3} fill={CU} stroke={INK} strokeWidth={0.8} /></g>
    {/* 다리·핀·선 */}
    {spec.lead === "wire"
      ? <><rect x={cx - leadR} y={top - 1.9 * K} width={leadR * 2} height={1.9 * K + t + 1.2 * K} fill="#c97d4a" stroke={INK} strokeWidth={1} />{[0.3, 0.55, 0.8].map((f) => <line key={f} x1={cx - leadR + f * leadR * 2} y1={top - 1.9 * K} x2={cx - leadR + f * leadR * 2} y2={top + t + 1.2 * K} stroke="rgba(0,0,0,.25)" />)}<rect x={cx - leadR - 3} y={top + t + 0.8 * K} width={leadR * 2 + 6} height={1.6 * K} fill="#d8322a" stroke={INK} strokeWidth={1} /></>
      : <rect x={cx - leadR} y={top - 2.0 * K} width={leadR * 2} height={2.0 * K + t + 1.4 * K} rx={spec.lead === "round" ? leadR : 1} fill={spec.lead === "square" ? "#d9b54a" : STEEL} stroke={INK} strokeWidth={1} />}
    {/* 납: 젖은 필렛 또는 안 젖은 공 */}
    {L.wet > 0.05 && <path d={filletPath(cx, top - 3 - lift, hole + pad + (L.wet > 1.2 ? 2 : 0), leadR, h * (L.wet > 1.2 ? 1.25 : 1), -1)} fill={sMat} stroke={INK} strokeWidth={1.2} opacity={0.98} />}
    {L.wet > 0.05 && L.wet > 0.3 && <rect x={cx - hole} y={top} width={hole * 2} height={t * Math.min(1, L.wet)} fill={sMat} opacity={0.85} />}
    {L.ball > 0.05 && <circle cx={cx} cy={top - 3 - 0.55 * K * Math.sqrt(L.ball) - 2} r={0.55 * K * Math.sqrt(L.ball)} fill={TIN_DARK} stroke={INK} strokeWidth={1.2} />}
    {L.wet > 0.3 && L.oxid < 0.5 && <path d={`M${cx - hole - pad + 6},${top - 8 - lift} Q${cx - hole - 2},${top - 14 - lift} ${cx - leadR - 2},${top - h + 4 - lift}`} stroke="#fff" strokeWidth={2} fill="none" opacity={0.85} />}
    {L.hot > 0.05 && <rect x={cx - 3.4 * K} y={top - 4} width={6.8 * K} height={t + 8} fill={`rgba(255,110,30,${0.25 * L.hot})`} />}
    <Note x={cx + leadR} y={top - 1.6 * K} tx={cx + 2.2 * K} ty={top - 2.5 * K} text={spec.lead === "wire" ? "선 가닥" : spec.lead === "square" ? "핀" : "다리"} />
    <Note x={cx + hole + pad * 0.6} y={top - 2 - lift} tx={cx + 2.6 * K} ty={top - 0.8 * K} text="패드(구리)" />
    {L.ball > 0.05 ? <Note x={cx - 0.4 * K} y={top - 0.9 * K} tx={cx - 2.2 * K} ty={top - 2.6 * K} text="안 젖은 공" anchor="end" />
      : L.wet > 0.05 ? <Note x={cx - hole - 4} y={top - 6 - lift} tx={cx - 2.4 * K} ty={top - 2.4 * K} text={L.wet > 1.2 ? "볼록 = 많음" : "납 (오목하면 좋음)"} anchor="end" /> : null}
    <Note x={cx - 2.6 * K} y={top + t / 2} tx={cx - 2.9 * K} ty={top + t + 0.9 * K} text="기판 1.6mm" anchor="start" />
  </g>;
}

function SolderPad({ spec, look, bridge }: { spec: SectionSpec; look?: JointLook; bridge?: boolean }) {
  const cx = SECTION_W / 2, top = 96, t = 1.2 * K;
  const L = look ?? { wet: 1, ball: 0, oxid: 0, lift: 0, hot: 0, liquid: false };
  const sMat = L.oxid > 0.5 ? TIN_DARK : TIN;
  const pads = bridge ? [cx - 1.27 * K, cx + 1.27 * K] : [cx];
  return <g>
    <Hatch x={cx - 3.6 * K} y={top} w={7.2 * K} h={t} />
    {pads.map((x) => <rect key={x} x={x - 0.8 * K} y={top - 3} width={1.6 * K} height={3} fill={CU} stroke={INK} strokeWidth={0.8} />)}
    {bridge && <path d={`M${pads[0] - 0.8 * K},${top - 3} Q${pads[0]},${top - 0.9 * K} ${cx},${top - 0.75 * K} Q${pads[1]},${top - 0.9 * K} ${pads[1] + 0.8 * K},${top - 3} Z`} fill={sMat} stroke={INK} strokeWidth={1.2} />}
    {!bridge && spec.lead === "wire" && <><rect x={cx - 0.6 * K} y={top - 3 - 0.55 * K} width={3.6 * K} height={0.5 * K} fill="#c97d4a" stroke={INK} strokeWidth={1} /><rect x={cx + 1.6 * K} y={top - 3 - 0.75 * K} width={2 * K} height={0.9 * K} rx={4} fill="#d8322a" stroke={INK} strokeWidth={1} /></>}
    {!bridge && L.wet > 0.05 && <path d={`M${cx - 0.8 * K},${top - 3} Q${cx - 0.6 * K},${top - (spec.lead === "wire" ? 1.0 : 0.55) * K * Math.min(1.3, L.wet)} ${cx},${top - (spec.lead === "wire" ? 1.0 : 0.6) * K * Math.min(1.3, L.wet)} Q${cx + 0.6 * K},${top - (spec.lead === "wire" ? 1.0 : 0.55) * K * Math.min(1.3, L.wet)} ${cx + 0.8 * K},${top - 3} Z`} fill={sMat} stroke={INK} strokeWidth={1.2} opacity={0.95} />}
    {L.ball > 0.05 && <circle cx={cx} cy={top - 3 - 0.5 * K} r={0.5 * K} fill={TIN_DARK} stroke={INK} strokeWidth={1.2} />}
    <Note x={pads[pads.length - 1] + 0.5 * K} y={top - 1.5} tx={cx + 2.2 * K} ty={top + t + 0.9 * K} text="패드(구리)" anchor="start" />
    {bridge ? <Note x={cx} y={top - 0.75 * K} tx={cx - 1.6 * K} ty={top - 2.4 * K} text="납 다리 = 일부러 잇기" anchor="end" />
      : spec.lead === "wire" ? <Note x={cx + 2.6 * K} y={top - 3 - 0.3 * K} tx={cx + 2.2 * K} ty={top - 2.2 * K} text="눕힌 선" anchor="start" />
      : <Note x={cx} y={top - 0.6 * K} tx={cx - 1.4 * K} ty={top - 2.2 * K} text="얇은 납 언덕" anchor="end" />}
    {bridge && <text x={cx} y={top + t + 1.5 * K} textAnchor="middle" className="sx-dim">구멍 간격 2.54mm</text>}
  </g>;
}

function Insert({ spec }: { spec: SectionSpec }) {
  const cx = SECTION_W / 2, top = 92, t = 1.6 * K, hole = 0.5 * K;
  return <g>
    <Hatch x={cx - 3.4 * K} y={top} w={3.4 * K - hole} h={t} /><Hatch x={cx + hole} y={top} w={3.4 * K - hole} h={t} />
    <rect x={cx - 0.32 * K} y={top - 1.2 * K} width={0.64 * K} height={1.2 * K + t + 1.6 * K} rx={spec.lead === "round" ? 6 : 1} fill={spec.lead === "square" ? "#d9b54a" : STEEL} stroke={INK} strokeWidth={1} />
    <rect x={cx - 2.4 * K} y={top - 1.2 * K - 1.6 * K} width={4.8 * K} height={1.6 * K} rx={10} fill={spec.lead === "square" ? PLASTIC : "#d9c39a"} stroke={INK} strokeWidth={1.2} />
    <Note x={cx - 1.2 * K} y={top - 1.3 * K} tx={cx - 2.6 * K} ty={top - 3.3 * K} text={spec.lead === "square" ? "검은 플라스틱" : "몸통"} anchor="end" />
    <Note x={cx + 0.32 * K} y={top + t + 1.0 * K} tx={cx + 1.8 * K} ty={top + t + 1.4 * K} text="다리" anchor="start" />
    <text x={8} y={SECTION_H - 23} className="sx-dim">납은 아직</text>
  </g>;
}

function HeaderMount() {
  const cx = SECTION_W / 2, mod = 70, t = 1.2 * K;
  return <g>
    <Hatch x={cx - 3.6 * K} y={mod} w={3.6 * K - 0.5 * K} h={t} color="#2f6fb0" /><Hatch x={cx + 0.5 * K} y={mod} w={3.6 * K - 0.5 * K} h={t} color="#2f6fb0" />
    <rect x={cx - 0.32 * K} y={mod - 1.2 * K} width={0.64 * K} height={1.2 * K + t + 2.5 * K + 2.2 * K} fill="#d9b54a" stroke={INK} strokeWidth={1} />
    <rect x={cx - 1.27 * K} y={mod + t} width={2.54 * K} height={2.5 * K} fill={PLASTIC} stroke={INK} strokeWidth={1.2} />
    <Note x={cx + 2.4 * K} y={mod + t / 2} tx={cx + 2.0 * K} ty={mod - 1.6 * K} text="모듈 기판" anchor="start" />
    <Note x={cx - 1.27 * K} y={mod + t + 1.2 * K} tx={cx - 2.5 * K} ty={mod + t + 3.4 * K} text="검은 플라스틱" anchor="end" />
    <Note x={cx + 0.32 * K} y={mod - 0.8 * K} tx={cx + 1.8 * K} ty={mod - 2.6 * K} text="짧은 쪽이 위로" anchor="start" />
  </g>;
}

function Socket() {
  const cx = SECTION_W / 2, y0 = 54;
  return <g>
    {/* 위: 보드 아랫면의 암 소켓 */}
    <rect x={cx - 1.5 * K} y={y0} width={3 * K} height={2.6 * K} fill={PLASTIC} stroke={INK} strokeWidth={1.2} />
    <path d={`M${cx - 0.45 * K},${y0 + 2.6 * K} L${cx - 0.2 * K},${y0 + 1.2 * K} L${cx - 0.45 * K},${y0 + 0.3 * K}`} stroke="#d9b54a" strokeWidth={3} fill="none" />
    <path d={`M${cx + 0.45 * K},${y0 + 2.6 * K} L${cx + 0.2 * K},${y0 + 1.2 * K} L${cx + 0.45 * K},${y0 + 0.3 * K}`} stroke="#d9b54a" strokeWidth={3} fill="none" />
    {/* 아래: HX711 헤더 (끝까지 들어간 모양: 플라스틱끼리 닿음) */}
    <rect x={cx - 0.18 * K} y={y0 + 0.4 * K} width={0.36 * K} height={5.6 * K} fill="#d9b54a" stroke={INK} strokeWidth={1} />
    <rect x={cx - 1.27 * K} y={y0 + 2.6 * K} width={2.54 * K} height={1.25 * K} fill={PLASTIC} stroke={INK} strokeWidth={1.2} />
    <Hatch x={cx - 3.4 * K} y={y0 + 3.85 * K} w={6.8 * K} h={1.2 * K} />
    <Note x={cx + 1.5 * K} y={y0 + 1.2 * K} tx={cx + 2.0 * K} ty={y0 + 0.4 * K} text="보드의 소켓" anchor="start" />
    <Note x={cx + 0.1 * K} y={y0 + 1.6 * K} tx={cx - 2.2 * K} ty={y0 + 0.2 * K} text="스프링이 물어요" anchor="end" />
    <Note x={cx + 1.27 * K} y={y0 + 2.6 * K} tx={cx + 2.2 * K} ty={y0 + 2.9 * K} text="틈 없이 닿게" anchor="start" />
    <Note x={cx - 2.5 * K} y={y0 + 4.4 * K} tx={cx - 2.9 * K} ty={y0 + 5.9 * K} text="HX711 기판" anchor="start" />
  </g>;
}

function Breadboard() {
  const cx = SECTION_W / 2, top = 70;
  return <g>
    <rect x={cx - 3.4 * K} y={top} width={6.8 * K} height={3 * K} fill="#f3f1ea" stroke={INK} strokeWidth={1.2} />
    <rect x={cx - 0.5 * K} y={top} width={K} height={2.2 * K} fill="#d6d3c8" />
    <path d={`M${cx - 0.42 * K},${top + 2.4 * K} L${cx - 0.12 * K},${top + 1.2 * K} L${cx - 0.42 * K},${top + 0.5 * K}`} stroke={STEEL} strokeWidth={3} fill="none" />
    <path d={`M${cx + 0.42 * K},${top + 2.4 * K} L${cx + 0.12 * K},${top + 1.2 * K} L${cx + 0.42 * K},${top + 0.5 * K}`} stroke={STEEL} strokeWidth={3} fill="none" />
    <rect x={cx - 0.32 * K} y={top - 1.6 * K} width={0.64 * K} height={3.6 * K} fill="#d9b54a" stroke={INK} strokeWidth={1} />
    <Note x={cx + 0.3 * K} y={top + 1.2 * K} tx={cx + 2.0 * K} ty={top + 3.8 * K} text="금속 클립이 물어요" anchor="start" />
  </g>;
}

function Tape() {
  const cx = SECTION_W / 2, y0 = 44;
  return <g>
    <rect x={cx - 3.4 * K} y={y0} width={6.8 * K} height={1.1 * K} fill="#f2efe8" stroke={INK} strokeWidth={1.2} />
    <rect x={cx - 3.0 * K} y={y0 + 1.1 * K} width={6.0 * K} height={0.7 * K} fill="#f6f0c6" stroke={INK} strokeWidth={1} />
    {[0.25, 0.55].map((f) => <line key={f} x1={cx - 3.0 * K} y1={y0 + 1.1 * K + f * 0.7 * K + 2} x2={cx + 3.0 * K} y2={y0 + 1.1 * K + f * 0.7 * K + 2} stroke="rgba(0,0,0,.15)" />)}
    <rect x={cx - 3.4 * K} y={y0 + 1.8 * K} width={6.8 * K} height={1.1 * K} fill="#e9e5dc" stroke={INK} strokeWidth={1.2} />
    <path d={`M${cx},${y0 - 18} L${cx},${y0 - 4}`} stroke={INK} strokeWidth={1.6} markerEnd="url(#sxArrow)" />
    <Note x={cx + 2.6 * K} y={y0 + 0.5 * K} tx={cx + 2.2 * K} ty={y0 - 0.6 * K} text="받침대 밑면" anchor="start" />
    <Note x={cx - 2.4 * K} y={y0 + 1.45 * K} tx={cx - 2.8 * K} ty={y0 + 3.4 * K} text="양면테이프" anchor="start" />
    <Note x={cx + 2.6 * K} y={y0 + 2.4 * K} tx={cx + 2.2 * K} ty={y0 + 4.5 * K} text="몸통 바닥" anchor="start" />
    <text x={cx - 0.4 * K} y={y0 - 8} textAnchor="end" className="sx-dim">꾹 누르기</text>
  </g>;
}

function Screw() {
  const cx = SECTION_W / 2, y0 = 50;
  return <g>
    <Hatch x={cx - 3.4 * K} y={y0} w={2.6 * K} h={0.9 * K} color="#e9e5dc" /><Hatch x={cx + 0.8 * K} y={y0} w={2.6 * K} h={0.9 * K} color="#e9e5dc" />
    <Hatch x={cx - 3.4 * K} y={y0 + 0.9 * K} w={2.8 * K} h={1.1 * K} color="#c9ccd1" /><Hatch x={cx + 0.6 * K} y={y0 + 0.9 * K} w={2.8 * K} h={1.1 * K} color="#c9ccd1" />
    <rect x={cx - 1.4 * K} y={y0 - 0.6 * K} width={2.8 * K} height={0.6 * K} rx={3} fill={STEEL} stroke={INK} strokeWidth={1.2} />
    <rect x={cx - 0.5 * K} y={y0} width={K} height={3.4 * K} fill={STEEL} stroke={INK} strokeWidth={1} />
    {Array.from({ length: 9 }, (_, i) => <line key={i} x1={cx - 0.5 * K} y1={y0 + 0.4 * K + i * 0.33 * K} x2={cx + 0.5 * K} y2={y0 + 0.55 * K + i * 0.33 * K} stroke={INK} strokeWidth={0.8} />)}
    <Note x={cx + 1.4 * K} y={y0 - 0.3 * K} tx={cx + 2.0 * K} ty={y0 - 1.3 * K} text="나사 머리" anchor="start" />
    <Note x={cx - 2.4 * K} y={y0 + 0.45 * K} tx={cx - 2.8 * K} ty={y0 - 1.3 * K} text="위 판" anchor="start" />
    <Note x={cx + 2.4 * K} y={y0 + 1.5 * K} tx={cx + 2.0 * K} ty={y0 + 4.3 * K} text="로드셀 끝 (나사산)" anchor="start" />
  </g>;
}

function Snap({ tol }: { tol?: number }) {
  const cx = SECTION_W / 2, y0 = 52, gap = 0.6 * K;
  return <g>
    <rect x={cx - 3.4 * K} y={y0} width={6.8 * K} height={0.9 * K} fill="#e9e5dc" stroke={INK} strokeWidth={1.2} />
    <rect x={cx - 0.7 * K} y={y0 + 0.9 * K} width={1.4 * K} height={2.2 * K} fill="#e9e5dc" stroke={INK} strokeWidth={1.2} />
    <Hatch x={cx - 3.4 * K} y={y0 + 1.3 * K} w={2.7 * K - gap} h={2.6 * K} color="#d8d3c8" /><Hatch x={cx + 0.7 * K + gap} y={y0 + 1.3 * K} w={2.7 * K - gap} h={2.6 * K} color="#d8d3c8" />
    <line x1={cx + 0.7 * K} y1={y0 + 2.5 * K} x2={cx + 0.7 * K + gap} y2={y0 + 2.5 * K} stroke="#c2531f" strokeWidth={1.6} />
    <Note x={cx + 0.7 * K + gap / 2} y={y0 + 2.5 * K} tx={cx + 2.0 * K} ty={y0 + 4.6 * K} text={tol != null ? `틈 ${tol}mm` : "틈이 조금"} anchor="start" />
    <Note x={cx - 0.7 * K} y={y0 + 1.8 * K} tx={cx - 2.4 * K} ty={y0 - 0.6 * K} text="핀" anchor="end" />
    <Note x={cx - 2.4 * K} y={y0 + 3.4 * K} tx={cx - 2.8 * K} ty={y0 + 4.9 * K} text="몸통 보스 구멍" anchor="start" />
  </g>;
}

export default function BenchSection({ spec, look, x, y, readout, tag }: { spec: SectionSpec; look?: JointLook; x: number; y: number; readout?: string; tag?: string }) {
  return (
    <svg className="bench-section" x={x} y={y} width={SECTION_W} height={SECTION_H} viewBox={`0 0 ${SECTION_W} ${SECTION_H}`}>
      <defs><marker id="sxArrow" viewBox="0 0 8 8" refX="4" refY="4" markerWidth="6" markerHeight="6" orient="auto"><path d="M0,0 L8,4 L0,8 Z" fill={INK} /></marker></defs>
      <rect x={1} y={1} width={SECTION_W - 2} height={SECTION_H - 2} rx={12} fill="#fbf8f1" stroke={INK} strokeWidth={1.6} />
      <clipPath id="sxClip"><rect x={2} y={2} width={SECTION_W - 4} height={SECTION_H - 4} rx={11} /></clipPath>
      <g clipPath="url(#sxClip)">
        {spec.kind === "tht_solder" && <SolderTHT spec={spec} look={look} />}
        {spec.kind === "pad_solder" && <SolderPad spec={spec} look={look} />}
        {spec.kind === "pad_bridge" && <SolderPad spec={spec} look={look} bridge />}
        {spec.kind === "tht_insert" && <Insert spec={spec} />}
        {spec.kind === "header_mount" && <HeaderMount />}
        {spec.kind === "socket" && <Socket />}
        {spec.kind === "breadboard" && <Breadboard />}
        {spec.kind === "tape" && <Tape />}
        {spec.kind === "screw" && <Screw />}
        {spec.kind === "snap" && <Snap tol={spec.toleranceMm} />}
      </g>
      <text x={10} y={17} className="sx-title">{spec.title}{tag ? ` · ${tag}` : ""}</text>
      {/* 바닥 띠 두 줄: 그림과 겹치지 않는 곳에 '실제 비율 아님'과 실시간 수치 */}
      <line x1={8} y1={SECTION_H - 36} x2={SECTION_W - 8} y2={SECTION_H - 36} stroke="#d9d3c4" />
      <text x={SECTION_W - 8} y={SECTION_H - 23} textAnchor="end" className="sx-scale">실제 비율 아님</text>
      {readout && <text x={10} y={SECTION_H - 8} className="sx-read">{readout}</text>}
    </svg>
  );
}
