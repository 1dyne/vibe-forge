import { randomUUID } from "node:crypto";
import type { AiStates } from "./helper-setup";

// 연결 앱이 켜져 있는 컴퓨터들 가운데 '어느 컴퓨터인가'를 맡는 자리. 우체통(helper-relay.ts)이 부른다.
//
// 학교 컴퓨터와 집 컴퓨터에 연결 앱을 깔아 두면, 하나가 꺼졌을 때 다른 하나가 말없이 이어받는다. 예전에는 그때 화면이
// 버전과 코딩 권한만 보여 줘서, 사람은 같은 컴퓨터의 연결 앱이 옛것으로 돌아간 줄 알았다. 그래서 여기서 네 가지를 기억한다.
//   쓰던 컴퓨터   바로 앞까지 답하던 컴퓨터. 꺼져서 다른 컴퓨터가 이어받으면 화면에 그렇게 말한다(takeover)
//   본 컴퓨터     켜졌던 적이 있는 컴퓨터들(이름을 고를 때 보여 준다)
//   고른 컴퓨터   사람이 화면에서 골랐다. 켜져 있는 동안은 그 컴퓨터가 맡는다. 계정에도 적는다(users.ts의 helperHome)
//   부탁          사람이 화면에서 누른 일(함께 켜기, 로그인, 코딩 권한, 끄기). 그 컴퓨터의 다음 인사에 한 번 건넨다
//
// 부탁은 정해진 이름뿐이다. 로그인한 본인의 브라우저만 올릴 수 있고(app/api/helper/control), AI의 도구에는 없다.
// 메모리에만 둔다. 서버가 다시 켜지면 고른 컴퓨터만 남는다.

/** 연결 앱이 인사에 싣는 자기 컴퓨터(dalgrak-helper의 src/home.mjs). 옛 연결 앱은 싣지 않는다 */
export type HelperHome = { id: string; name: string; autostart: boolean; /** 그 컴퓨터의 AI: 로그인됨 · 로그인 필요 · 하나도 없음 */ ai: "ok" | "login" | "missing"; /** 한 줄 설치로 깔았다: 화면의 '켜기'로 켤 수 있다 */ installed: boolean; /** AI마다의 상태(0.9.0부터). 설치 마법사가 쓸 AI를 고를 때 본다 */ ais?: AiStates; /** 끄는 중의 마지막 인사 */ bye?: true };
export const WISH_KINDS = ["coding_on", "coding_off", "autostart_on", "autostart_off", "login_claude", "login_chatgpt", "stop"] as const;
export type WishKind = (typeof WISH_KINDS)[number];
export type Wish = { id: string; kind: WishKind };

/** 화면에 보일 컴퓨터 한 대. key는 고르거나 부탁할 때 쓰는 번호 */
export type Computer = { key: string; name: string; version: string | null };
type Seen = Computer & { seenAt: number };
type Mine = { using: Seen | null; takeover: { from: Computer; to: Computer } | null; seen: Map<string, Seen>; choice?: string | null; wishes: Array<Wish & { key: string; at: number }>; /** 부탁을 건넨 때: 결과가 곧 화면에 보이게 그동안은 짧게 붙든다 */ asked: Map<string, number>; updated: { key: string; from: string; to: string; at: number } | null };

const stateKey = Symbol.for("dalgeurak.helperHome");
const all: Map<string, Mine> = ((globalThis as Record<symbol, unknown>)[stateKey] as Map<string, Mine> | undefined) ?? new Map();
(globalThis as Record<symbol, unknown>)[stateKey] = all;
const of = (userId: string): Mine => { let mine = all.get(userId); if (!mine) all.set(userId, mine = { using: null, takeover: null, seen: new Map(), wishes: [], asked: new Map(), updated: null }); return mine; };

const WISH_ALIVE_MS = 60_000;
const UPDATED_SHOW_MS = 10 * 60_000;
const MAX_SEEN = 6;

export const keyOf = (deviceId: string, home?: HelperHome | null) => home?.id ?? deviceId;
/** 이름을 알리지 않는 옛 연결 앱은 운영체제 이름으로 부른다 */
export const nameOf = (label: string | null | undefined, home?: HelperHome | null) => home?.name ?? (label ? `${label} 컴퓨터` : "이름 모르는 컴퓨터");

/** 켜져 있는 컴퓨터를 적는다. 같은 컴퓨터의 버전이 올라갔으면 화면에 한 줄 알릴 수 있게 남긴다 */
export function noteComputer(userId: string, computer: Computer, now: number, higher: (a: string, b: string) => boolean) {
  const mine = of(userId), before = mine.seen.get(computer.key);
  const version = computer.version ?? before?.version ?? null;
  if (before?.version && version && before.version !== version && higher(version, before.version)) mine.updated = { key: computer.key, from: before.version, to: version, at: now };
  mine.seen.set(computer.key, { ...computer, version, seenAt: now });
  if (mine.using?.key === computer.key) mine.using = { ...mine.using, name: computer.name, version, seenAt: now };
  while (mine.seen.size > MAX_SEEN) mine.seen.delete([...mine.seen.values()].sort((a, b) => a.seenAt - b.seenAt)[0].key);
}

/**
 * 지금 맡은 컴퓨터를 적고, 쓰던 컴퓨터가 꺼져서 넘어간 것이면 그 사실을 남긴다.
 * @param since 이 컴퓨터의 연결 앱을 서버가 처음 본 때. 쓰던 것이 꺼진 뒤에 새로 켠 것이면 사람이 켠 것이니 '이어받음'이 아니다
 *   (이름을 모르는 옛 연결 앱을 껐다 켠 것도 여기서 걸러진다)
 */
export function noteLead(userId: string, lead: Computer & { since: number }, alive: (key: string) => boolean) {
  const mine = of(userId), was = mine.using;
  if (was?.key === lead.key) return;
  if (mine.takeover?.from.key === lead.key || (was && alive(was.key))) mine.takeover = null;
  else if (was) mine.takeover = lead.since <= was.seenAt ? { from: { key: was.key, name: was.name, version: was.version }, to: { key: lead.key, name: lead.name, version: lead.version } } : null;
  mine.using = { key: lead.key, name: lead.name, version: lead.version, seenAt: Date.now() };
}

export const chosenComputer = (userId: string): string | null => all.get(userId)?.choice ?? null;
/** 계정에 적힌 선택을 읽어 온다. 이 서버에서 이미 고른 것이 있으면 그것이 맞다 */
export function recallChoice(userId: string, saved: string | null | undefined) { const mine = of(userId); if (mine.choice === undefined) mine.choice = saved ?? null; }
export function chooseComputer(userId: string, key: string | null) { const mine = of(userId); mine.choice = key; mine.takeover = null; }
export function dismissTakeover(userId: string) { of(userId).takeover = null; }

export function placesOf(userId: string, now = Date.now()): { last: Computer | null; seen: Computer[]; takeover: { from: string; to: string } | null; updated: { from: string; to: string } | null; chosen: string | null } {
  const mine = of(userId);
  const plain = ({ key, name, version }: Computer): Computer => ({ key, name, version });
  const updated = mine.updated && mine.updated.key === mine.using?.key && now - mine.updated.at < UPDATED_SHOW_MS ? { from: mine.updated.from, to: mine.updated.to } : null;
  return { last: mine.using ? plain(mine.using) : null, seen: [...mine.seen.values()].sort((a, b) => b.seenAt - a.seenAt).map(plain), takeover: mine.takeover && { from: mine.takeover.from.name, to: mine.takeover.to.name }, updated, chosen: mine.choice ?? null };
}

// ── 부탁 ─────────────────────────────────────────────────────────────────────
/** 같은 부탁을 여러 번 누르면 하나만 남긴다. 켜기와 끄기처럼 맞서는 것은 나중 것만 */
export function putWish(userId: string, key: string, kind: WishKind, now = Date.now()): Wish {
  const mine = of(userId), topic = kind.replace(/_(on|off)$/, "");
  mine.wishes = mine.wishes.filter((w) => now - w.at < WISH_ALIVE_MS && !(w.key === key && w.kind.replace(/_(on|off)$/, "") === topic));
  const wish = { id: randomUUID(), kind, key, at: now };
  mine.wishes.push(wish);
  return { id: wish.id, kind };
}
export const hasWish = (userId: string, key: string, now = Date.now()) => !!all.get(userId)?.wishes.some((w) => w.key === key && now - w.at < WISH_ALIVE_MS);
/** 그 컴퓨터가 할 부탁 하나를 꺼낸다. 한 번만 건넨다 */
export function takeWish(userId: string, key: string, now = Date.now()): Wish | null {
  const mine = of(userId);
  mine.wishes = mine.wishes.filter((w) => now - w.at < WISH_ALIVE_MS);
  const wish = mine.wishes.find((w) => w.key === key);
  if (!wish) return null;
  mine.wishes.splice(mine.wishes.indexOf(wish), 1);
  mine.asked.set(key, now);
  return { id: wish.id, kind: wish.kind };
}
/** 부탁을 막 건넨 컴퓨터인가. 그동안은 인사를 짧게 붙들어, 바뀐 상태가 25초 뒤가 아니라 바로 화면에 보이게 한다 */
export const justAsked = (userId: string, key: string, now = Date.now()) => now - (all.get(userId)?.asked.get(key) ?? 0) < 3 * 60_000;

export function resetHelperHome() { all.clear(); }
