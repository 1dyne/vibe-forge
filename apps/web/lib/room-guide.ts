import { boardOf, viewBoard, type CardTurn } from "./board";
import type { AgentId, LocalProject } from "./project-types";
import { AGENTS, agentName } from "./workflow";
import { workbenchItems, type WorkbenchItem } from "./workbench";

// 대장간(대화방)마다 사람에게 보여 줄 안내를 저장된 상태에서 계산한다. AI를 부르지 않는다.
//
// 대장이 일을 나누면 대화창에는 "누구에게 무엇을 맡겼는지"가 떴다. 사람에게 필요한 것은 그게 아니라
//   1) 이 달그락이 누구이고 여기서 무슨 일이 일어나는지 (자기소개)
//   2) 달그락이 나에게 묻거나 부탁하는 것 (내 차례인 카드)
//   3) 여기서 할 일이 없으면 지금 어느 달그락에게 가야 하는지 (넘겨주기)
//   4) 무언가를 기다리는 동안 먼저 할 수 있는 일 (병렬 진행)
// 이다. 맡긴 일의 목록은 접어 두고, 이 넷을 대화창에 올린다.
// 새 사실을 만들지 않는다: 작업 카드와 '기다리는 것'에 이미 있는 것만 읽는다.

export type GuideCard = { cardId: string; room: AgentId; title: string; turn: CardTurn };
export type RoomGuide = {
  room: AgentId;
  intro: { who: string; does: string; files: Array<{ itemId: string; label: string }>; now: string };
  /** 이 대장간의 달그락이 나에게 묻는 것 (카드 id. 화면이 답하는 칸을 붙인다) */
  asks: string[];
  /** 다른 대장간의 달그락이 나에게 묻는 것 */
  elsewhere: Array<{ room: AgentId; count: number; title: string; ask: string }>;
  /** 이 달그락과 이야기가 아직 진행 중인가: 달그락의 마지막 말이 나에게 묻거나 부탁하는 말이거나, 내 말에 아직 답이 없다.
   *  사람이 할 일은 한 번에 하나다. 이야기 중에는 다른 대장간으로 가라는 안내와 단추를 띄우지 않는다. */
  talking: boolean;
  /** 여기서 내가 할 일이 없을 때, 지금 가면 되는 곳. 가서 무슨 이야기를 하고 무슨 작업이 시작되는지(title·detail)를 함께 준다 */
  next: { room: AgentId; why: string; title: string | null; detail: string | null } | null;
  /** 지금 기다리는 것 (배송, 출력 등) */
  waitingFor: Array<{ label: string; expectedAt: string | null }>;
  /** 기다리는 동안 먼저 할 수 있는 일 */
  meanwhile: GuideCard[];
  /** 이 달그락이 맡은 나머지 일 (접어서 보여 준다) */
  assigned: Array<GuideCard & { state: string; startable: boolean }>;
};

const DEFAULT_DOES: Record<AgentId, string> = {
  chief: "아이디어를 분석하고, 일을 영역별로 나눠 각 달그락에게 넘기고, 전체 진행을 챙겨요.",
  hwlead: "전자회로와 기구설계가 서로 어긋나지 않게 맞추고, 하드웨어 전체의 순서를 정해요.",
  hw: "부품을 고르고 회로를 그리고, 보드에 올릴 펌웨어를 만들어요.",
  sw: "보드와 주고받는 데이터를 정하고, 화면(앱·대시보드)을 만들어 검사해요.",
  me: "부품이 들어갈 몸통과 하우징을 설계하고, 출력·재단 파일을 만들어요.",
  id: "생김새와 쓰는 느낌을 정하고, 색·마감·캐릭터 표현을 다듬어요."
};
/** 대장간마다 먼저 볼 파일의 종류 (작업대의 파일 kind) */
const FILES: Record<AgentId, WorkbenchItem["kind"][]> = {
  chief: ["scope", "plan", "tasks", "bom"],
  hwlead: ["plan", "bom", "tests"],
  hw: ["circuit", "bom", "power", "code"],
  sw: ["contract", "code", "device", "qa"],
  me: ["housing", "mockup", "assembly", "uploads"],
  id: ["concept", "product", "finish", "reference"]
} as Record<AgentId, WorkbenchItem["kind"][]>;

const roomOfChannel = (room: string): AgentId => (room === "main" ? "chief" : (room as AgentId));
const list = (titles: string[]) => titles.map((t) => `‘${t}’`).join(", ");

/** 달그락의 말이 사람에게 묻거나 부탁하며 끝나는가 (끝자락만 본다) */
const ASKS = /[?？]|(정해|골라|알려|말씀해|붙여|눌러|확인해|답해|보내|올려|적어|선택해) ?주세요|부탁드려요/;
export function stillTalking(messages: LocalProject["messages"], channel: string): boolean {
  const here = channel === "main" || channel === "chief" ? ["main", "chief"] : [channel];
  const last = messages.filter((m) => here.includes(m.channel ?? "main") && !m.auto && m.by !== "jo" && !m.shared).at(-1);
  if (!last) return false;
  if (last.role === "user") return true;
  return ASKS.test(last.text.slice(-700));
}

export function roomGuide(project: LocalProject, channel: string, opts: { now?: number; items?: WorkbenchItem[] } = {}): RoomGuide {
  const room = roomOfChannel(channel);
  const now = opts.now ?? Date.now();
  const board = viewBoard(boardOf(project), now);
  const own = board.cards.filter((c) => c.owner === room && c.turn !== "done");
  const mine = board.cards.filter((c) => c.active && c.turn === "person");
  const asks = mine.filter((c) => c.owner === room).map((c) => c.id);
  const elsewhere = (["chief", "hwlead", "hw", "sw", "me", "id"] as AgentId[]).filter((r) => r !== room).flatMap((r) => {
    const cards = mine.filter((c) => c.owner === r);
    return cards.length ? [{ room: r, count: cards.length, title: cards[0].title, ask: cards[0].ask ?? "확인이 필요해요" }] : [];
  });

  // 기다리는 것: 기다림 카드와, 주문했지만 아직 안 온 것
  const waitingFor = [
    ...board.cards.filter((c) => c.turn === "waiting").map((c) => ({ label: c.waiting?.what ?? c.title, expectedAt: c.waiting?.expectedAt ?? null })),
    ...board.real.deliveries.filter((d) => d.status === "ordered" || d.status === "delayed").map((d) => ({ label: d.label, expectedAt: d.expectedAt ?? null }))
  ];
  const startable = board.cards.filter((c) => c.active && c.turn === "agent");
  // 기다리는 동안 할 수 있는 일: 앞 카드가 다 끝났고 달그락이나 내가 바로 움직일 수 있는 카드. 내 차례인 것은 위의 '묻는 것'에 이미 있으니 뺀다.
  // 카드에는 "이 부품이 와야 한다"가 적혀 있지 않다. 그래서 부품 없이도 되는 쪽(소프트웨어·디자인·기구)을 앞에 세운다. 순서일 뿐 막지는 않는다.
  const FIRST: AgentId[] = ["sw", "id", "me", "chief", "hwlead", "hw"];
  const meanwhile = waitingFor.length ? [...startable].sort((a, b) => FIRST.indexOf(a.owner) - FIRST.indexOf(b.owner)).map((c) => ({ cardId: c.id, room: c.owner, title: c.title, turn: c.turn })) : [];

  const state = (c: (typeof board.cards)[number]) => c.heldBy.length ? "앞 작업을 기다려요" : c.turn === "waiting" ? `기다리는 중${c.waiting?.expectedAt ? ` · ${c.waiting.expectedAt} 예정` : ""}` : c.turn === "blocked" ? `막힘${c.note ? ` · ${c.note}` : ""}` : "달그락이 맡은 일";
  const assigned = own.filter((c) => !(c.active && c.turn === "person")).map((c) => ({ cardId: c.id, room: c.owner, title: c.title, turn: c.turn, state: state(c), startable: c.active && c.turn === "agent" }));

  // 여기서 할 일이 없으면 어디로 가면 되는가: 나에게 묻는 달그락 → (대장 방에서) 바로 시작할 수 있는 일을 맡은 달그락
  const talking = !asks.length && stillTalking(project.messages, channel);
  const begin = startable.find((c) => c.owner !== room);
  const beginCard = begin ? { title: begin.title, detail: begin.detail?.trim() || null } : { title: null, detail: null };
  const next = asks.length || talking ? null
    : elsewhere.length ? { room: elsewhere[0].room, why: `${agentName(elsewhere[0].room)}이 물어보는 것이 있어요: ${elsewhere[0].ask}`, title: elsewhere[0].title, detail: null }
    : !assigned.some((c) => c.startable) && begin ? { room: begin.owner, why: `지금 바로 시작할 수 있는 일이 있어요: ${begin.title}`, ...beginCard }
    : null;

  const titles = own.slice(0, 3).map((c) => c.title);
  const kinds = FILES[room] ?? [];
  const items = opts.items ?? workbenchItems(project);
  const files = kinds.flatMap((kind) => { const item = items.find((i) => i.kind === kind); return item ? [{ itemId: item.id, label: item.label }] : []; }).slice(0, 4);
  const intro = {
    who: `저는 ${AGENTS[room].name}이에요. ${AGENTS[room].description}`,
    does: titles.length ? `이 대장간에서는 ${DEFAULT_DOES[room]} 지금 맡은 일은 ${list(titles)}${own.length > 3 ? ` 외 ${own.length - 3}개` : ""}예요.` : `이 대장간에서는 ${DEFAULT_DOES[room]}`,
    files,
    now: asks.length ? `지금은 제가 여쭤볼 것이 ${asks.length}개 있어요. 아래에서 답해 주세요.`
      : talking ? "지금은 저와 이야기하는 중이에요. 여기 이야기가 정리되면 다음에 갈 곳을 알려 드릴게요."
      : next ? `지금 이 대장간에서 하실 일은 없어요. ${agentName(next.room)}에게 가시면 돼요.`
      : assigned.some((c) => c.startable) ? "지금은 제가 일할 차례예요. 아래에서 시작하라고 눌러 주시거나, 궁금한 것을 물어보세요."
      : waitingFor.length ? "지금은 기다리는 것이 있어요. 도착하면 알려 주세요."
      : "지금 이 대장간에서 하실 일은 없어요. 궁금한 것은 언제든 물어보세요."
  };
  return { room, intro, asks, talking, elsewhere: talking ? [] : elsewhere, next, waitingFor, meanwhile: talking ? [] : meanwhile, assigned };
}

/** 달그락에게 그 카드를 시작하라고 보내는 말 */
export const startText = (title: string) => `‘${title}’ 작업을 시작해 주세요.`;
