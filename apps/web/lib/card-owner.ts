import type { AgentId, LocalProject } from "./project-types";
import { hasUnits, unitsOf } from "./units";

// 작업 카드를 어느 달그락이 맡는가.
//
// 대장이 카드를 만들 때 담당을 적는다. 무슨 일인지 이미 알고 있으니 한 번 더 묻지 않아도 되고 가장 정확하다.
// 서버는 그 담당을 규칙으로만 확인한다: 카드에 적힌 파일과 장치, 일의 이름이 가리키는 곳이 하나로 분명한데 담당이 다르면 고치고,
// 비어 있으면 채운다. 둘 이상이 섞여 있거나 분명하지 않으면 대장이 적은 그대로 둔다. 담당을 정하려고 AI를 부르지 않는다.

type Kind = "board" | "app" | "body" | "circuit" | "look";
/** 그 일을 맡을 수 있는 달그락. 맨 앞이 기본이다 */
const CAN: Record<Kind, AgentId[]> = { board: ["hw", "sw"], app: ["sw"], body: ["me", "id", "hwlead"], circuit: ["hw", "hwlead"], look: ["id", "me"] };
const NAME: Record<Kind, string> = { board: "보드 코드", app: "앱 코드", body: "몸체", circuit: "회로", look: "겉모습" };

const SAID: Array<[Kind, RegExp]> = [
  ["board", /펌웨어|스케치|보드 코드|컴파일|아두이노|firmware|\bIDE\b|(보드|포트)(에|를|을)?\s*(코드\s*)?(올리|업로드|확인|찾)|시리얼 (값|로그|모니터)/i],
  ["app", /(?<!연결 )(?<![가-힣])앱(?=\s|[과을의이은]|$)|웹 ?(앱|화면|페이지)|앱 (화면|코드|설계)|휴대폰 (앱|화면)|대시보드|서버 코드|프론트|백엔드|데이터베이스/i],
  ["body", /하우징|케이스|뚜껑|브래킷|몸통|3D ?(출력|모델|프린)|STL|나사 ?구멍|공차/i],
  ["circuit", /회로|배선|핀 ?배치|납땜 순서|전원 ?계산|저항값|전압 ?분배/i],
  ["look", /색상|재질|겉모습|외형 디자인|마감|CMF/i]
];
const FILES: Array<[Kind, RegExp]> = [
  ["board", /\.(ino|cpp|cc|h|hpp)\b|platformio\.ini|unit_config/i],
  ["app", /\.(tsx?|jsx?|html|css|swift|kt|dart)\b/i],
  ["body", /\.(stl|3mf|step|scad)\b/i]
];

export type OwnerCard = { title: string; detail?: string; owner?: AgentId };
/** 카드가 가리키는 일의 종류. 분명한 것이 하나일 때만 있다 */
export function cardKind(project: Pick<LocalProject, "build">, card: OwnerCard): Kind | null {
  const text = `${card.title} ${card.detail ?? ""}`;
  // 1) 파일 이름이 가장 분명하다
  const byFile = [...new Set(FILES.filter(([, re]) => re.test(text)).map(([kind]) => kind))];
  if (byFile.length === 1) return byFile[0];
  if (byFile.length > 1) return null;
  // 2) 장치의 코드 폴더(units/<장치>)
  const unit = hasUnits(project.build?.blueprint) ? unitsOf(project.build!.blueprint).find((u) => text.includes(`units/${u.id}`)) : undefined;
  if (unit) return unit.platform === "linux" ? "app" : "board";
  // 3) 제목이 가리키는 것. 제목에 없으면 설명을 본다
  for (const part of [card.title, card.detail ?? ""]) {
    const said = [...new Set(SAID.filter(([, re]) => re.test(part)).map(([kind]) => kind))];
    if (said.length === 1) return said[0];
    if (said.length) return null;
  }
  return null;
}

/** 대장이 적은 담당을 확인한다. 고쳤으면 까닭(fixed)이 있다. 팀에 없는 달그락으로는 바꾸지 않는다 */
export function ownerFor(project: Pick<LocalProject, "build">, card: OwnerCard, team: AgentId[]): { owner: AgentId; fixed?: string } {
  const kind = cardKind(project, card), can = kind ? CAN[kind].filter((a) => team.includes(a)) : [];
  if (!card.owner) return { owner: can[0] ?? "chief", fixed: kind ? `${NAME[kind]} 일` : "담당이 비어 있어 대장이 맡음" };
  if (!kind || !can.length || CAN[kind].includes(card.owner)) return { owner: card.owner };
  // 대장이 스스로 맡은 정리·안내는 그대로 둔다. 대화를 붙드는 코드 일만 넘긴다
  if (card.owner === "chief" && kind !== "board" && kind !== "app") return { owner: "chief" };
  return { owner: can[0], fixed: `${NAME[kind]} 일` };
}
