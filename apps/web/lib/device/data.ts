import { validateLine } from "../contract";
import { isNumberField } from "../contract-kinds";
import type { ContractMessage, DataContract } from "../project-types";

// 기기가 보낸 줄을 데이터 약속으로 검사하고, 화면이 쓰는 모양(값 표·그래프·필기 획)으로 바꾼다.
// 서버(기기 요청)와 브라우저(Web Serial·Web Bluetooth로 직접 받은 줄)가 같은 함수를 쓴다. Node 모듈 없음.

export const INGEST_LIMITS = {
  /** 한 번에 보낼 수 있는 줄 수 */
  linesPerPost: 100,
  /** 한 번에 보낼 수 있는 본문 크기(바이트) */
  bytesPerPost: 16_384,
  /** 한 줄의 길이(글자) */
  lineChars: 512,
  /** 한 묶음에 표시로 남기는 틀린 줄 수(나머지는 수만 센다) */
  rejectedKept: 10
} as const;

type Contract = Pick<DataContract, "format" | "messages">;
/** 저장되는 한 줄. ok=false면 약속에 안 맞은 줄이고 e에 이유가 있다 */
export type DataLine = { l: string; ok: boolean; m: string | null; v: Record<string, string>; e?: string[] };
export type Rejected = { n: number; line: string; errors: string[] };
export type IngestResult = { accepted: number; rejected: Rejected[]; rejectedCount: number; lines: DataLine[] };

/** 받은 글을 줄로 나눈다. 빈 줄과 #으로 시작하는 줄은 뺀다 */
export function splitLines(text: string): string[] {
  return text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line && !line.startsWith("#"));
}

/** 기기가 보낸 줄을 약속으로 검사한다. 맞는 줄은 값과 함께, 틀린 줄은 이유와 함께 돌려준다 */
export function checkLines(contract: Contract, lines: string[]): IngestResult {
  const out: IngestResult = { accepted: 0, rejected: [], rejectedCount: 0, lines: [] };
  lines.forEach((raw, index) => {
    const tooLong = raw.length > INGEST_LIMITS.lineChars;
    const result = tooLong ? null : validateLine(contract, raw, "device_to_app");
    // 형식을 몰라 판정하지 못한 줄은 버리지 않고 받은 그대로 둔다
    if (result?.unchecked) { out.accepted += 1; out.lines.push({ l: result.line, ok: true, m: null, v: {} }); return; }
    if (result?.ok) { out.accepted += 1; out.lines.push({ l: result.line, ok: true, m: result.messageId, v: result.values }); return; }
    const errors = tooLong ? [`한 줄이 ${INGEST_LIMITS.lineChars}자를 넘어요`] : result!.errors;
    out.rejectedCount += 1;
    if (out.rejected.length < INGEST_LIMITS.rejectedKept) {
      out.rejected.push({ n: index + 1, line: raw.slice(0, 120), errors });
      out.lines.push({ l: raw.slice(0, 120), ok: false, m: result?.messageId ?? null, v: {}, e: errors });
    }
  });
  return out;
}

export type Latest = { messageId: string; field: string; unit: string; value: string; at: string; numeric: boolean };
export type Sample = { at: string; line: DataLine };

/** 값 표: 메시지·이름마다 가장 최근 값 */
export function latestValues(contract: Contract, samples: Sample[]): Latest[] {
  const seen = new Map<string, Latest>();
  for (const { at, line } of samples) {
    if (!line.ok || !line.m) continue;
    const message = contract.messages.find((m) => m.id === line.m);
    for (const field of message?.fields ?? []) {
      const value = line.v[field.name];
      if (value === undefined) continue;
      seen.set(`${line.m}.${field.name}`, { messageId: line.m, field: field.name, unit: field.unit ?? "", value, at, numeric: isNumberField(field) });
    }
  }
  return [...seen.values()];
}

/** 그래프: 숫자 값의 최근 max개 */
export function series(samples: Sample[], messageId: string, field: string, max = 200): Array<{ at: string; value: number }> {
  const points: Array<{ at: string; value: number }> = [];
  for (const { at, line } of samples) {
    if (!line.ok || line.m !== messageId) continue;
    const value = Number(line.v[field]);
    if (line.v[field] !== undefined && Number.isFinite(value)) points.push({ at, value });
  }
  return points.slice(-max);
}

// ── 필기: 획 형식의 메시지 ──────────────────────────────────────────
// 약속의 보드→앱 메시지에 x, y가 있으면 필기 메시지로 본다. 펜 올림/내림(pen·down·tip·touch),
// 시각(t·ms·ts·time), 압력(p·pressure·force)은 있으면 쓴다.

export type StrokeShape = { messageId: string; x: string; y: string; pen: string | null; t: string | null; pressure: string | null; range: { x: [number, number] | null; y: [number, number] | null; p: [number, number] | null } };
export type PenPoint = { x: number; y: number; down: boolean; t: number | null; p: number | null };
/** 한 획 = 점의 줄. 점은 [x, y] 또는 [x, y, 압력 0~1] */
export type PenStroke = Array<[number, number] | [number, number, number]>;
export type PenPage = { id: string; name: string; savedAt: string; w: number; h: number; strokes: PenStroke[] };

export const PEN_LIMITS = { pages: 12, pointsPerPage: 6000, strokesPerPage: 800 } as const;

const NUM = (m: ContractMessage, name: RegExp) => m.fields.find((f) => name.test(f.name) && isNumberField(f));
const span = (f: { min?: number; max?: number } | undefined): [number, number] | null => (f && f.min != null && f.max != null && f.max > f.min ? [f.min, f.max] : null);

export function strokeShape(contract: Contract | null | undefined): StrokeShape | null {
  for (const m of contract?.messages ?? []) {
    if (m.direction !== "device_to_app") continue;
    const x = NUM(m, /^x$/i), y = NUM(m, /^y$/i);
    if (!x || !y) continue;
    const pen = m.fields.find((f) => /^(pen|down|pen_?down|tip|touch|contact)$/i.test(f.name));
    const t = NUM(m, /^(t|ms|ts|time|t_?ms)$/i);
    const pressure = NUM(m, /^(p|pr|pressure|force)$/i);
    return { messageId: m.id, x: x.name, y: y.name, pen: pen?.name ?? null, t: t?.name ?? null, pressure: pressure?.name ?? null, range: { x: span(x), y: span(y), p: span(pressure) } };
  }
  return null;
}

const truthy = (raw: string | undefined) => raw !== undefined && !/^(0|false|up|off|)$/i.test(raw.trim());

/** 검사를 통과한 한 줄을 펜 점으로. 필기 메시지가 아니면 null */
export function penPoint(shape: StrokeShape, line: DataLine): PenPoint | null {
  if (!line.ok || line.m !== shape.messageId) return null;
  const x = Number(line.v[shape.x]), y = Number(line.v[shape.y]);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  const p = shape.pressure ? Number(line.v[shape.pressure]) : null;
  const down = shape.pen ? truthy(line.v[shape.pen]) : p !== null ? p > 0 : true;
  const t = shape.t ? Number(line.v[shape.t]) : null;
  const scaled = p !== null && Number.isFinite(p) ? (shape.range.p ? (p - shape.range.p[0]) / (shape.range.p[1] - shape.range.p[0]) : p > 1 ? p / 1023 : p) : null;
  return { x, y, down, t: t !== null && Number.isFinite(t) ? t : null, p: scaled === null ? null : Math.max(0, Math.min(1, scaled)) };
}

/** 점을 이어 획을 만든다. 펜이 올라가면 획이 끝난다. 펜 표시가 없으면 시각이 0.3초 넘게 벌어질 때 끊는다 */
export function addPoint(strokes: PenStroke[], point: PenPoint, state: { down: boolean; lastT: number | null }, shape: Pick<StrokeShape, "pen" | "pressure">): void {
  const gap = !shape.pen && !shape.pressure && point.t !== null && state.lastT !== null && Math.abs(point.t - state.lastT) > 300;
  if (point.down) {
    if (!state.down || gap || !strokes.length) strokes.push([]);
    const r = (n: number) => Math.round(n * 10) / 10;
    strokes[strokes.length - 1].push(point.p === null ? [r(point.x), r(point.y)] : [r(point.x), r(point.y), Math.round(point.p * 100) / 100]);
  }
  state.down = point.down;
  state.lastT = point.t;
}

export const pointCount = (strokes: PenStroke[]) => strokes.reduce((n, s) => n + s.length, 0);

/** 쪽의 크기: 약속에 x·y 범위가 있으면 그것, 없으면 지금까지의 점을 감싸는 크기 */
export function pageSize(shape: StrokeShape | null, strokes: PenStroke[]): { x0: number; y0: number; w: number; h: number } {
  if (shape?.range.x && shape.range.y) return { x0: shape.range.x[0], y0: shape.range.y[0], w: shape.range.x[1] - shape.range.x[0], h: shape.range.y[1] - shape.range.y[0] };
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const s of strokes) for (const [x, y] of s) { x0 = Math.min(x0, x); y0 = Math.min(y0, y); x1 = Math.max(x1, x); y1 = Math.max(y1, y); }
  if (!Number.isFinite(x0)) return { x0: 0, y0: 0, w: 210, h: 297 };
  const pad = Math.max(1, (x1 - x0) * 0.05, (y1 - y0) * 0.05);
  return { x0: x0 - pad, y0: y0 - pad, w: Math.max(1, x1 - x0) + pad * 2, h: Math.max(1, y1 - y0) + pad * 2 };
}

/** 저장할 쪽을 상한 안으로 다듬는다. 넘으면 이유를 돌려준다 */
export function checkPage(strokes: PenStroke[]): string | null {
  if (!strokes.length || !pointCount(strokes)) return "아직 그려진 획이 없어요.";
  if (strokes.length > PEN_LIMITS.strokesPerPage || pointCount(strokes) > PEN_LIMITS.pointsPerPage) return `한 쪽에는 점 ${PEN_LIMITS.pointsPerPage.toLocaleString("ko-KR")}개까지 담을 수 있어요. 여기까지 저장하고 새 쪽에서 이어 써 주세요.`;
  return null;
}
