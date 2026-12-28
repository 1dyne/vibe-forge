import { currentMockup } from "../shape/current";
import type { LocalProject } from "../project-types";
import { eulReul, slotFits } from "./geometry";
import type { CheckerReport, DesignFinding } from "./types";

// 사람에게 보이는 글을 쉬운 말로: 규칙 id(fit-clearance), 필드 이름(process.bedMm), 부위 id(ped-in-body)를
// 사람 말과 부위의 한국어 이름으로 바꾼다. 검사기의 원래 문구(message)와 규칙 id는 데이터에 그대로 남긴다.

/** 사람에게 보일 이름: 부위 id → 부위 이름, 끼움 자리 id → "받침대를 몸통에 끼우는 자리" */
export function namesFor(project: LocalProject): Map<string, string> {
  const names = new Map<string, string>();
  for (const r of project.housing?.regions ?? []) names.set(r.id, r.name);
  for (const f of slotFits(project).fits) names.set(f.id, `${eulReul(f.shaft.name)} ${f.hole.name}에 끼우는 자리`);
  for (const p of currentMockup(project)?.parts ?? []) if (p.group === "housing") names.set(`mockup-${p.id}`, `${p.name}(정밀 목업)`);
  for (const p of project.productForm?.internals ?? []) {
    for (const r of project.housing?.regions ?? []) {
      names.set(`${p.ref}-in-${r.id}-x`, `${r.name} 안의 ${p.label}(가로)`);
      names.set(`${p.ref}-in-${r.id}-y`, `${r.name} 안의 ${p.label}(세로)`);
    }
  }
  return names;
}

const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** 검사기 문구에서 id를 이름으로 바꾸고, 맨 앞의 "id: " 머리를 뗀다 */
export function plainText(text: string, names: Map<string, string>): string {
  let out = text;
  const ids = [...names.keys()].sort((a, b) => b.length - a.length);
  // "ped-in-body: 설계상 틈이…" → 머리에 붙은 id는 떼고, 이름으로 앞에 붙인다
  const head = out.match(/^([A-Za-z0-9_.-]+):\s*/);
  if (head) {
    const [id, ...rest] = head[1]!.split(".");
    const name = names.get(head[1]!) ?? names.get(id!);
    out = out.slice(head[0].length);
    if (name) out = `${name}${rest.length ? `(${rest.join(".")})` : ""}: ${out}`;
  }
  for (const id of ids) out = out.replace(new RegExp(`(^|[^A-Za-z0-9_-])${escape(id)}(?=$|[^A-Za-z0-9_-])`, "g"), `$1${names.get(id)}`);
  return out;
}

// ───────────── 건너뛴 검사: "무엇을 알려 주면 무엇을 더 확인하는지"로 묶기 ─────────────

type Need = { key: string; ask: string };
const NEEDS: Record<string, Need> = {
  printer: { key: "printer", ask: "프린터의 노즐 굵기와 층 높이" },
  bed: { key: "bed", ask: "프린터가 뽑을 수 있는 크기(가로·세로·높이)" },
  printtol: { key: "printtol", ask: "프린터의 출력 오차(시험으로 뽑아 재 본 값)" },
  walls: { key: "walls", ask: "벽이 혼자 서 있는지, 모서리나 보강대로 받쳐지는지" },
  dims: { key: "dims", ask: "끼우는 자리·구멍·걸쇠의 치수(CAD에서 재거나 정밀 목업에 넣기)" },
  boardCurrent: { key: "boardCurrent", ask: "보드의 핀이 견디는 전류(보드 자료)" },
  supply: { key: "supply", ask: "전원(충전기·어댑터·전지)이 줄 수 있는 최대 전류" },
  hx711: { key: "hx711", ask: "HX711 모듈의 AVDD 설정(모듈 뒷면 저항 값)" },
  partdata: { key: "partdata", ask: "부품의 각 핀이 무슨 일을 하는지(부품 카드)" },
  partCurrent: { key: "partCurrent", ask: "부품이 쓰는 전류(부품 자료의 mA 값)" },
  fiveVolt: { key: "fiveVolt", ask: "부품 입력이 5V 신호를 견디는지(부품 자료)" },
  voltage: { key: "voltage", ask: "전원선의 전압" },
  radio: { key: "radio", ask: "펌웨어가 와이파이·블루투스를 켜는지" },
  other: { key: "other", ask: "그 밖의 자료" }
};

/** 규칙의 쉬운 이름 (건너뛴 검사 묶음에서 "무엇을 더 확인하는지"로 쓴다) */
const RULE_KO: Record<string, string> = {
  "wall-too-thin": "벽 두께", "wall-slender": "얇고 높은 벽", "layer-height-ratio": "층 높이", "bed-size-exceeded": "프린터에 들어가는지",
  "hole-too-small": "구멍 크기", "hole-horizontal-sag": "옆으로 난 구멍 처짐", "pin-too-thin": "핀 굵기", "boss-wall-thin": "나사 기둥 두께",
  "text-too-small": "글자 크기", "bridge-too-long": "받침 없는 다리 길이", "overhang-unsupported": "받침 없는 아랫면", "fit-clearance": "끼움 여유",
  "fit-retention": "끼운 뒤 잡아 주는 것", "snap-strain": "걸쇠가 부러지지 않는지", "snap-layer-direction": "걸쇠 출력 방향", "connector-opening": "플러그 구멍 크기",
  "screw-clearance-hole": "나사 구멍", "screw-self-tap": "나사가 박히는 구멍", "heat-insert-hole": "인서트 구멍", "nut-trap": "너트 자리", "living-hinge": "접히는 부분",
  "clamped-plastic-creep": "나사로 조인 플라스틱 처짐", "resin-drain-hole": "레진 빠지는 구멍",
  "gpio-overcurrent": "핀 하나에 흐르는 전류", "rail-overcurrent": "전원 핀에 흐르는 전류", "supply-overcurrent": "전체 전류", "bridge-amp-headroom": "HX711 전원 여유",
  "body-part-fit": "부품이 부위에 들어가는지", "body-parts-touch": "부품끼리 떨어진 틈", "body-servo-size": "서보의 크기", "body-screw-blocked": "나사를 넣을 길", "body-feature-missing": "파일에 난 구멍", "body-weight-touch": "무게추와 부품 사이", "body-board-flat": "보드를 놓을 자리", "body-usb-closed": "USB 구멍",
  "fit-fails": "들어가는지", "fit-fails-sometimes": "가끔 안 들어가는지", "suggested-fix": "고치는 방법", "top-contributor": "가장 큰 원인", "assumed-tolerance": "가정한 오차"
};
export const ruleName = (id: string) => RULE_KO[id] ?? id;

/** 검사기가 준 입력 경로(needs)로 묶는다. 경로가 없을 때(공차 검사기)만 문구로 짐작한다 */
function needFromPaths(needs: string[]): Need | null {
  const has = (re: RegExp) => needs.some((n) => re.test(n));
  if (has(/process\.(nozzleMm|layerHeightMm)/)) return NEEDS.printer!;
  if (has(/bedMm/)) return NEEDS.bed!;
  if (has(/dimensionalErrorMm|toleranceMm/)) return NEEDS.printtol!;
  if (has(/freeStanding/)) return NEEDS.walls!;
  if (has(/^supply\.maxCurrentMa/)) return NEEDS.supply!;
  if (has(/maxCurrentMa/)) return NEEDS.boardCurrent!;
  if (has(/^parts\[[^\]]+\]\.current/)) return NEEDS.partCurrent!;
  if (has(/bridgeAmp/)) return NEEDS.hx711!;
  if (has(/\.roles$/)) return NEEDS.partdata!;
  if (has(/fiveVoltTolerant/)) return NEEDS.fiveVolt!;
  if (has(/voltage/)) return NEEDS.voltage!;
  if (has(/radios/)) return NEEDS.radio!;
  if (needs.length) return NEEDS.dims!;
  return null;
}

function needOf(checker: CheckerReport["checker"], ruleId: string, why: string, needs?: string[]): Need {
  const byPath = needs?.length ? needFromPaths(needs) : null;
  if (byPath) return byPath;
  if (checker === "wiring") {
    if (ruleId === "gpio-overcurrent" || ruleId === "rail-overcurrent") return NEEDS.boardCurrent!;
    if (ruleId === "supply-overcurrent") return NEEDS.supply!;
    if (ruleId === "bridge-amp-headroom") return NEEDS.hx711!;
    return NEEDS.other!;
  }
  if (/nozzleMm|layerHeightMm/.test(why)) return NEEDS.printer!;
  if (/bedMm/.test(why)) return NEEDS.bed!;
  if (/freeStanding/.test(why)) return NEEDS.walls!;
  if (/toleranceMm/.test(why) && !/sizeMm/.test(why)) return NEEDS.printtol!;
  if (/Mm\b|sizeMm|retention|connector|thickness|diameter|length|deflection/i.test(why) || checker === "tolerance") return NEEDS.dims!;
  return NEEDS.other!;
}

export type NeedGroup = { key: string; ask: string; rules: string[]; line: string };

/** 같은 이유는 한 줄로: "프린터의 노즐 굵기와 층 높이: 알려 주시면 벽 두께·층 높이 2가지를 더 확인해요" */
export function needGroups(report: CheckerReport): NeedGroup[] {
  const by = new Map<string, { need: Need; rules: Set<string> }>();
  for (const s of report.skipped) {
    const need = needOf(report.checker, s.ruleId, s.why, s.needs);
    const g = by.get(need.key) ?? { need, rules: new Set<string>() };
    g.rules.add(s.ruleId);
    by.set(need.key, g);
  }
  return [...by.values()].map(({ need, rules }) => {
    const list = [...rules].map(ruleName);
    const shown = list.slice(0, 3).join("·");
    const line = `${need.ask}: 알려 주시면 ${eulReul(`${shown}${list.length > 3 ? ` 등 ${list.length}가지` : list.length > 1 ? ` ${list.length}가지` : ""}`)} 더 확인해요.`;
    return { key: need.key, ask: need.ask, rules: [...rules], line };
  }).sort((a, b) => (a.key === "other" ? 1 : 0) - (b.key === "other" ? 1 : 0));
}

/** 확인하지 못한 규칙 수 (부위마다 반복된 것은 하나로) */
export const uncheckedCount = (report: CheckerReport) => new Set(report.skipped.map((s) => s.ruleId)).size;

/** 사람에게 보일 한 줄과 고치는 방법 */
export function humanize(f: DesignFinding, names: Map<string, string>): { text: string; fixText: string | null } {
  return { text: plainText(f.message, names), fixText: f.fix ? plainText(f.fix, names) : null };
}

/**
 * 근거(evidence) 안의 추정값을 사람 말로: 검사기는 "estimated offset ≥ 27 mV (…)"처럼 추정이라고 밝힌다.
 * 화면의 '자세히 보기'에 "추정"이라는 표시와 함께 보인다.
 */
export function estimateNotes(evidence: string): string[] {
  const out: string[] = [];
  const offset = evidence.match(/estimated offset ≥ ([\d.]+) mV/);
  if (offset) out.push(`추정: GND가 약 ${offset[1]}mV 이상 떠 있을 수 있어요. 보드 자료의 대표값으로 어림한 값이고, 로드셀에 흐르는 전류는 넣지 않았어요.`);
  // 부품 카드에 전류 값이 있으면 검사기는 "≈"로 적는다. 카드의 전류는 칩이 쓰는 몫이라, 카드에 없는 부하(로드셀 등)가 있으면 더 커진다.
  const known = evidence.match(/estimated offset ≈ ([\d.]+) mV/);
  if (known) out.push(`추정: GND가 약 ${known[1]}mV 떠 있을 수 있어요. 보드 자료의 대표값과 부품 카드의 전류 값으로 어림했어요. 카드의 전류에 들어 있지 않은 부하(로드셀에 흐르는 전류 등)가 있으면 더 커져요.`);
  return out;
}
