// 납땜 접합부 열 모델 (SimuLab 납땜 랩 model.js의 구조를 본뜬 작은 모델, MIT — THIRD_PARTY_NOTICES.md).
// 입력은 시간표 [초, "iron"|"feed", 1|0] 하나. 같은 시간표면 언제 계산해도 같은 상태가 나온다.
// 그림(단면·3D)·라벨의 온도·시간·판정이 모두 이 모델 하나를 읽는다. DOM·three 없이 테스트한다.
//
// 냉납을 다시 정한다: 냉납 = 패드와 다리가 녹는점 위로 충분히 데워지지 않아 납이 젖지 못하고 공처럼 얹힌 것.
// 오래 대서 회색·거칠어진 것은 냉납이 아니라 '과열'(플럭스가 탐), 더 오래면 '패드 들뜸'이다.
// 출처 단서: Adafruit "Guide to Excellent Soldering · Common Problems" (검색 요약만 봤고 원문은 네트워크에 막혀 못 열었다 → 가정).

export const SOLDER = {
  /** 방 온도 ℃ (가정) */
  Tamb: 25,
  /** Sn63/Pb37 녹는점 ℃ */
  Tm: 183,
  /** 인두 끝 온도 ℃ */
  Ttip: 340,
  /** 인두를 댈 때 접합부가 인두 온도로 다가가는 시간 상수 (초) */
  tauHeat: 1.0,
  /** 떼었을 때 식는 시간 상수 (초) */
  tauCool: 1.5,
  /** 실납(0.8mm)을 넣는 속도 mm/초 */
  feedMmPerS: 3.0,
  /** 패드 2mm에 알맞은 실납 길이 mm [최소, 최대] */
  goodMm: [1.5, 4.5] as const,
  /** 이 온도 위에서 패드가 상한다 ℃, 상하는 빠르기 1/(℃·초) */
  dmgT: 200,
  dmgK: 1 / 1350,
  /** 실납 1mm가 가져오는 플럭스 양 */
  fluxPerMm: 0.6
} as const;

/** 화면 아래 '숫자 메모': 값마다 근거. 원문을 열어 확인한 것이 없어 모두 '가정'이다 */
export const SOLDER_NOTES: Array<{ what: string; value: string; basis: string }> = [
  { what: "녹는점 (Sn63/Pb37)", value: "183℃", basis: "가정 · 단서: Kester 44 실납 판매 페이지(DigiKey) 검색 요약. 원문은 못 열었어요" },
  { what: "인두 끝 온도", value: "340℃", basis: "가정 · 단서: 옛 Kester 44 데이터시트의 315~371℃ (검색 요약, 원문 못 엶)" },
  { what: "데워지는·식는 빠르기", value: "1.0초 · 1.5초 (시간 상수)", basis: "가정 · SimuLab 납땜 랩의 모델 가정값" },
  { what: "실납 넣는 속도·알맞은 양", value: "3mm/초 · 1.5~4.5mm", basis: "가정 · SimuLab 납땜 랩의 모델 가정값" },
  { what: "플럭스가 타는 빠르기", value: "150℃ 위에서 뜨거울수록 빨리", basis: "가정" },
  { what: "패드 들뜸", value: "340℃로 약 10초", basis: "가정 · SimuLab 메모가 iFixit을 근거로 들지만 직접 확인 못 했어요" },
  { what: "좋은 젖음", value: "젖음각 90° 미만 (오목한 원뿔)", basis: "가정 · 단서: IPC-A-610 요약 슬라이드 (원문 못 엶)" },
  { what: "냉납과 과열의 구분", value: "안 데워 안 젖음 ↔ 오래 대서 탐", basis: "가정 · 단서: Adafruit 'Common Problems' (검색 요약만, 원문 못 엶)" }
];

export type SolderEvent = [number, "iron" | "feed", 0 | 1];
export type JointState = {
  t: number; Tj: number; flux: number;
  /** 젖어 퍼진 납 mm (실납 길이) */
  wet: number;
  /** 안 젖은 공 mm */
  ball: number;
  /** 퍼짐 0~1 */
  s: number; oxid: number; dmg: number; lift: number;
  /** 인두를 댄 누적 시간 (초) */
  dwell: number;
  iron: boolean; feed: boolean;
};
export type SolderVerdict = "good" | "cold" | "starved" | "excess" | "burnt" | "lifted" | "none";

/** 단면·3D가 읽는 모양 */
export type JointLook = { wet: number; ball: number; oxid: number; lift: number; hot: number; liquid: boolean };

const clamp = (v: number, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const DT = 1 / 120;

export function newJoint(): JointState {
  return { t: 0, Tj: SOLDER.Tamb, flux: 0, wet: 0, ball: 0, s: 0, oxid: 0, dmg: 0, lift: 0, dwell: 0, iron: false, feed: false };
}

/** dt초 진행 (st를 고친다) */
export function stepJoint(st: JointState, dt: number, Ttip: number = SOLDER.Ttip): void {
  const C = SOLDER;
  const target = st.iron ? Ttip : C.Tamb;
  st.Tj += (target - st.Tj) * (1 - Math.exp(-dt / (st.iron ? C.tauHeat : C.tauCool)));
  if (st.iron) st.dwell += dt;
  // 플럭스는 150℃ 위에서 뜨거울수록 빨리 탄다 (가정)
  const burn = (Math.max(0, st.Tj - 150) / 150) * 0.55;
  st.flux *= Math.exp(-burn * dt);
  const has = st.wet + st.ball > 0.05;
  if (has && st.Tj > C.Tm) st.oxid = clamp(st.oxid + dt * (st.flux < 0.15 ? 0.35 : 0.05) * ((st.Tj - C.Tm) / 150));
  if (st.Tj > C.dmgT) st.dmg += dt * (st.Tj - C.dmgT) * C.dmgK;
  st.lift = clamp((st.dmg - 0.85) / 0.3);
  // 녹는점 위 + 플럭스가 있으면 퍼지고(젖음), 얹힌 공도 녹아 젖는다
  if (st.wet > 0.05 && st.Tj > C.Tm) { const r = 4.5 * clamp((st.Tj - C.Tm) / 50) * (st.flux > 0.1 ? 1 : 0.08); st.s += (1 - st.s) * (1 - Math.exp(-r * dt)); }
  if (st.ball > 0.05 && st.Tj > C.Tm + 20 && st.flux > 0.2) { const m = Math.min(st.ball, st.ball * 1.5 * dt); st.ball -= m; st.wet += m; }
  // 실납 넣기: 접합부가 녹는점 위면 젖고, 아니면 인두 끝에서 녹아 차가운 패드 위에 공으로 얹힌다
  if (st.feed) {
    const dv = C.feedMmPerS * dt;
    if (st.Tj >= C.Tm) { st.wet += dv; st.flux = Math.min(1, st.flux + dv * C.fluxPerMm); }
    else if (st.iron && Ttip > C.Tm) st.ball += dv;
  }
}

/** 시간표대로 t초까지 계산한 상태 */
export function simulate(track: SolderEvent[], t: number, Ttip: number = SOLDER.Ttip): JointState {
  const st = newJoint();
  const evs = [...track].sort((a, b) => a[0] - b[0]);
  let i = 0;
  while (st.t < t - 1e-9) {
    while (i < evs.length && evs[i][0] <= st.t + 1e-9) { const [, k, v] = evs[i++]; if (k === "iron") st.iron = !!v; else st.feed = !!v; }
    const dt = Math.min(DT, t - st.t);
    stepJoint(st, dt, Ttip); st.t += dt;
  }
  return st;
}

export function verdict(u: JointState): SolderVerdict {
  const [lo, hi] = SOLDER.goodMm;
  if (u.wet + u.ball < 0.3) return "none";
  if (u.lift > 0.5) return "lifted";
  if (u.ball > u.wet || u.s < 0.65) return "cold";
  if (u.oxid > 0.6) return "burnt";
  if (u.wet < lo) return "starved";
  if (u.wet > hi) return "excess";
  return "good";
}

export const VERDICT_TEXT: Record<SolderVerdict, string> = {
  good: "반짝이는 오목한 원뿔이에요. 좋아요!",
  cold: "냉납이에요. 패드·다리가 덜 데워져 납이 안 젖고 공처럼 얹혔어요. 패드와 다리를 같이 더 데워요",
  starved: "납이 모자라요. 패드를 다 덮지 못했어요. 다시 데우고 실납을 조금 더 넣어요",
  excess: "납이 너무 많아 볼록해요. 솔더윅으로 조금 걷어내요",
  burnt: "과열이에요. 너무 오래 대서 플럭스가 타고 납이 흐려졌어요. 식힌 뒤 실납을 조금 더해 다시 녹여요",
  lifted: "패드가 들떴어요. 너무 오래 데워 구리가 기판에서 떨어졌어요. 이 자리는 고치기 어려워요",
  none: "납이 없어요"
};

export function lookOf(u: JointState): JointLook {
  return { wet: u.wet / 3, ball: u.ball / 2, oxid: u.oxid, lift: u.lift, hot: clamp((u.Tj - 60) / 260), liquid: u.Tj > SOLDER.Tm && u.wet > 0.05 };
}

// ── 화면에서 꾹 누르기: 누르는 동안 인두를 대고, 0.6초 뒤부터 0.9초 동안 실납이 들어간다 ──
export const HOLD_FEED = { start: 0.6, dur: 0.9 } as const;
export function holdTrack(ms: number): SolderEvent[] {
  const end = ms / 1000;
  const tr: SolderEvent[] = [[0, "iron", 1], [end, "iron", 0]];
  const f0 = HOLD_FEED.start, f1 = Math.min(end, HOLD_FEED.start + HOLD_FEED.dur);
  if (end > f0) tr.push([f0, "feed", 1], [f1, "feed", 0]);
  return tr;
}
/** 꾹 누른 시간 → 다 식은 뒤의 상태 */
export function holdResult(ms: number): JointState {
  return simulate(holdTrack(ms), ms / 1000 + 4);
}

// ── 같은 자리 비교: 틀리게 → 맞게 → 지나치게 ──
export type Scenario = { id: "wrong" | "right" | "much"; name: string; how: string; track: SolderEvent[]; dur: number; speed: number };
export const SCENARIOS: Scenario[] = [
  { id: "wrong", name: "틀리게", how: "인두를 0.5초만 대고 실납부터 녹였어요 (패드·다리를 안 데움)", track: [[0, "iron", 1], [0.1, "feed", 1], [0.5, "iron", 0], [0.9, "feed", 0]], dur: 3, speed: 1 },
  { id: "right", name: "맞게", how: "패드와 다리를 같이 데우고(0.9초), 실납 → 먼저 떼고 → 인두 떼기", track: [[0, "iron", 1], [0.9, "feed", 1], [1.8, "feed", 0], [2.4, "iron", 0]], dur: 4.5, speed: 1 },
  { id: "much", name: "지나치게", how: "실납은 맞게 넣었지만 인두를 11초 동안 댔어요", track: [[0, "iron", 1], [0.9, "feed", 1], [1.8, "feed", 0], [11, "iron", 0]], dur: 13, speed: 4 }
];
