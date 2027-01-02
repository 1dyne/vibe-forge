import { resolvePin } from "../parts/rules";
import { findCard } from "../parts/catalog";
import type { LocalProject } from "../project-types";
import { baseId } from "./devices";
import type { GuideStep } from "./types";

// 사람 화면의 말. 저장된 글은 바꾸지 않고, 보일 때만 바꾼다. 계산만 한다(화면도 읽는다).
//  - 볼 것은 눈에 보이는 것만 보이고, 명령어·기록 줄 같은 개발자 말이 든 문장은 '자세히'로 간다(버리지 않는다).
//  - 같은 일은 어느 장치에서나 같은 이름이다.
//  - 보드에 적힌 글씨(D4, VIN)에는 그것이 글씨라는 것과 어디 있는지를 붙인다.

/** 보드와 컴퓨터가 주고받는 말: log=ok, dump, 0x3c, 'K 줄의 둘째 값', C,4,7 */
const DEV = /\b[A-Za-z_]+=\S*|\b(?:dump|erase|stdout|baud|JSON|ACK|UUID)\b|\b0x[0-9a-f]+\b|시리얼|(?:^|[^A-Za-z])[A-Z] ?(?:줄|로 시작하는)|(?<![A-Za-z])[A-Z](?:,-?\d+){2,}|16진수|플래시/i;
/** 안전에 닿는 말이 있으면 접지 않는다 */
const SAFE = /전원|전지|배터리|뽑|빼요|빼고|합선|극성|극이|뜨거|냄새|연기|받침대|불꽃|화상/;
/** 명령어나 기록 줄이 든 말인가. 안전에 닿는 말은 그렇게 보지 않는다 */
export const isDevLine = (text: string): boolean => DEV.test(text) && !SAFE.test(text);
export const SEE_MORE = "볼 것은 '자세히'에 있어요.";
/** 볼 것 한 줄을 눈에 보이는 것(see)과 '자세히'에 접을 것(more)으로 가른다 */
export function seeLine(text: string): { see: string; more: string[] } {
  const parts = text.split(/(?<=[.!?。])\s+/).map((x) => x.trim()).filter(Boolean), more = parts.filter(isDevLine);
  return more.length ? { see: parts.filter((x) => !isDevLine(x)).join(" "), more } : { see: text, more: [] };
}
/** 볼 것 여러 줄 */
export function seeLines(lines: string[]): { see: string[]; more: string[] } {
  const all = lines.map(seeLine);
  return { see: all.map((x) => x.see).filter(Boolean), more: all.flatMap((x) => x.more) };
}

/** 어려운 말을 쉬운 말로: '펌웨어'는 '코드', ESP-NOW는 '무선'. 화면의 단추 이름('펌웨어')을 부른 것은 그대로 둔다 */
export const codeWord = (text: string): string => text.replace(/USB 시리얼/g, "USB").replace(/ESP-?NOW( 무선)?/g, "무선").replace(/(?<![A-Za-z])BLE(?![A-Za-z])/g, "블루투스").replace(/펌웨어 코드/g, "코드").replace(/(?<!['‘「])펌웨어(?!['’」])/g, "코드");
const SAME_WORK: Record<string, string> = { flash: "코드 올리기", "check:power-on": "전원 넣기", "check:together": "동작 확인" };
/** 같은 일의 같은 이름. 달그락이 쓰거나 못 박은 단계(keep)의 이름은 그대로 둔다 */
export function sameName(s: Pick<GuideStep, "id" | "title" | "keep" | "role">): string {
  const name = s.keep || s.role ? undefined : SAME_WORK[baseId(s.id).replace(/^real:/, "").replace(/~\d+$/, "")];
  return name ?? codeWord(s.title);
}

/** 사람에게 보일 단계의 글. more는 '자세히'에 접는 줄 */
export function personStep<S extends GuideStep>(s: S): S & { more?: string[] } {
  const done = seeLine(codeWord(s.doneLook)), slip = seeLine(codeWord(s.mistake)), more = [...done.more, ...slip.more];
  return { ...s, title: sameName(s), action: codeWord(s.action), ...(s.lines ? { lines: s.lines.map(codeWord) } : {}), doneLook: done.see || (done.more.length ? SEE_MORE : ""), mistake: slip.see, ...(more.length ? { more } : {}) };
}

export type WordHint = { word: string; say: string };
const PIN_WORD = /(?<![A-Za-z0-9])(?:P\d[._]\d{1,2}|GPIO ?\d{1,2}|VBUS|VBAT|VMOD|VIN|VCC|VDD|3V3|5V|GND|SDA|SCL|BAT[+−-]?|DIN|[AD]\d{1,2})(?![A-Za-z0-9])/g;
const TERMS: Array<[RegExp, string, string]> = [[/컴파일/, "컴파일", "코드를 보드가 읽는 파일로 바꾸는 일이에요."], [/UF2/i, "UF2", "보드에 넣는 코드 파일이에요."], [/PlatformIO/i, "PlatformIO", "코드를 올리는 컴퓨터 프로그램이에요."], [/Arduino IDE/i, "Arduino IDE", "코드를 올리는 무료 컴퓨터 프로그램이에요."]];
const MAX_HINTS = 6;
/** 보드의 어디인가: "왼쪽 줄 위에서 3번째". USB 단자가 위인 핀 자리를 확인해 둔 XIAO만 말한다. 모르는 보드의 자리를 지어내지 않는다 */
function spotOf(catalogId: string | undefined, pin: string): string | null {
  const card = findCard(catalogId), at = resolvePin(card, pin); if (!card?.id.startsWith("xiao") || !at || at.xMm == null || at.yMm == null) return null;
  const placed = card.pins.filter((p) => p.xMm != null && p.yMm != null), xs = placed.map((p) => p.xMm!), mid = (Math.min(...xs) + Math.max(...xs)) / 2;
  if (Math.max(...xs) - Math.min(...xs) < 5) return null;
  const row = placed.filter((p) => (p.xMm! < mid) === (at.xMm! < mid) && Math.abs(p.xMm! - at.xMm!) < 1.5).sort((a, b) => a.yMm! - b.yMm!), n = row.indexOf(at);
  return n < 0 || row.length < 3 ? null : `${at.xMm! < mid ? "왼쪽" : "오른쪽"} 줄 위에서 ${n + 1}번째`;
}
/** 글에 나온 보드의 글씨와 낯선 말의 풀이. 없으면 빈 목록. board를 주면 그 보드에서 자리를 찾는다 */
export function wordHints(project: Pick<LocalProject, "build"> | null | undefined, text: string, board?: string): WordHint[] {
  const boards = (project?.build?.blueprint.components ?? []).filter((c) => c.type === "board" || findCard(c.catalogId)?.type === "board"), one = boards.find((c) => c.ref === board) ?? (new Set(boards.map((c) => c.catalogId ?? c.valueOrModel)).size === 1 ? boards[0] : undefined);
  const pins = [...new Set(text.match(PIN_WORD) ?? [])].map((word): WordHint => { const spot = one ? spotOf(one.catalogId, word.replace(".", "_")) ?? spotOf(one.catalogId, word) : null; return { word, say: spot ? `보드에 적힌 글씨예요. USB 단자를 위로 두면 ${spot}예요.` : "보드에 적힌 글씨예요." }; });
  return [...pins, ...TERMS.filter(([re]) => re.test(text)).map(([, word, say]) => ({ word, say }))].slice(0, MAX_HINTS);
}
