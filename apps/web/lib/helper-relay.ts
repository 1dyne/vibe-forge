import { MAX_PHOTOS, MAX_PHOTO_CHARS } from "./photo-rules";
import { MAX_DOCS } from "./attach-rules";
import { randomUUID } from "node:crypto";
import { clipActivity, type ApprovalKind, type ApprovalState, type HelperActivity } from "./helper-activity";
import type { Shape3dEvent, Shape3dMime, Shape3dStatus, Shape3dStep } from "./shape3d";
import { isLoginFailure, readHelperError, type HelperState } from "./helper-link";
import { chosenComputer, hasWish, justAsked, keyOf, nameOf, noteComputer, noteLead, placesOf, resetHelperHome, type Computer, type HelperHome } from "./helper-home";

// 달그락 연결 앱(사용자 컴퓨터에서 도는 오픈소스 앱)와 이 서버 사이의 우체통.
//
// AI 호출과 ChatGPT 로그인은 연결 앱이 맡는다. 서버는 로그인 토큰을 받지도, 보지도
// 않는다. 서버가 하는 일은 두 가지뿐이다: 화면(어느 기기든)에서 온 말을 연결 앱에게
// 건네고, 연결 앱이 돌려주는 답을 화면으로 흘려보낸다.
//
// 지금은 메모리에만 둔다. 서버가 한 대일 때만 맞는 구조이고, 재시작하면 진행 중이던
// 한 턴이 끊긴다(대화 기록은 프로젝트에 저장되므로 남는다). 서버를 여러 대로 늘리면
// 이 우체통을 Postgres나 Redis로 옮겨야 한다.

export type HelperEvent =
  | { type: "delta"; text: string }
  /** 진행 글. step·phase는 웹 안의 AI만 붙인다(도구 한 번의 시작·끝, 모델을 기다리는 중). lib/turn-progress.ts */
  | { type: "status"; text: string; step?: import("./turn-progress").StepMark; phase?: "think"; stage?: string; eta?: string }
  | { type: "done"; text: string }
  | { type: "error"; code: string; message: string }
  /** 일하는 도중에 사람이 그 달그락에게 직접 한 말을 AI가 읽었다 (id는 그 말) */
  /** 열린 프로젝트의 대화가 새 프로젝트를 만들었다: 턴이 끝나면 화면이 그리로 옮긴다 */
  | { type: "moved"; projectId: string }
  | { type: "heard"; id: string }
  /** 코드 작업 턴에서 실행한 명령·연결 앱이 한 일·하지 않은 것·바뀐 파일 (lib/helper-activity.ts) */
  | ({ type: "activity" } & HelperActivity)
  /** 사람의 확인을 기다린다(waiting) → 답이 났다. web이면 화면에 허락 단추가 떠 있다 */
  | { type: "approval"; state: ApprovalState; kind: ApprovalKind; label: string; web?: boolean }
  /** 그림으로 외형 만들기의 진행(lib/shape3d.ts). done·failed가 그 일의 끝이다 */
  | Shape3dEvent
  /** 웹 안의 AI가 답한 턴의 비용(서버가 답할 때만). 화면이 "이번 답 약 N원 · 남은 잔액"을 그린다 */
  | { type: "usage"; usd: number; balanceUsd: number; stopped: string | null };

export type CrewSay = { id: string; /** 사람이 쓴 그대로. 제목에 쓴다 */ said: string; /** AI에게 건넬 글 */ text: string; images: HelperImage[]; sentAt?: number; heard?: true };
export type HelperJob = {
  id: string;
  userId: string;
  projectId: string | null;
  channel: string;
  text: string;
  /** 사용자가 화면에서 고른 모델. 연결 앱이 쓸 수 있는 것일 때만 따른다 */
  model: string | null;
  /** 이번 말에 붙인 사진. 연결 앱에게 건네는 동안만 메모리에 있고 저장하지 않는다 */
  /** 다시 보내기·다시 응답 받기일 때, 기록에 있는 그 말. 답을 남길 때 같은 말의 옛 답을 바꾼다 */
  redoOf?: string;
  /** 서버(웹 안의 AI)가 답하는 일. 이 일의 성공·실패는 연결 앱의 상태를 바꾸지 않는다 */
  server?: true;
  /** 이 일을 가져간 연결 앱(여러 대일 때) */
  deviceId?: string;
  /** 대장이 다른 달그락에게 맡긴 일. 사람이 한 말보다 늦게 가고, 사람의 말을 막지 않는다 */
  background?: true;
  /** 사람이 하위 달그락의 채팅에서 직접 한 말로 시작한 턴. ids는 대화에 적힌 그 말들. 맡긴 일의 자리(수)를 차지하지 않는다 (lib/crew-say.ts) */
  talk?: { ids: string[]; title: string };
  /** 이 일을 하는 도중에 사람이 직접 한 말. heard가 없는 채 끝나면 다음 턴으로 이어 보낸다 */
  says?: CrewSay[];
  /** 맡긴 작업 카드 */
  card?: { id: string; title: string };
  /** 이 턴에서 담당에게 넘긴 일: 담당 → 카드 (lib/handoff.ts) */
  handed?: Partial<Record<string, string>>;
  /** 맡긴 일이 report_progress로 알린 지금 하는 일. 대장의 진행 표시(liveStatus)를 덮지 않게 여기 둔다 */
  doing?: string;
  /** 대화에 적힌 그 말의 id. 답을 그 말 바로 아래에 남긴다(사이에 다른 말을 보냈어도 순서가 바뀌지 않게) */
  askId?: string;
  /** 연결 앱이 가져간 때의 사건 수. 그 뒤로 소식이 없으면 가져가다 끊긴 것이라 한 번 다시 줄에 세운다 */
  eventsAtClaim?: number;
  requeued?: true;
  /** 답이나 하다 만 답을 대화에 남겼다 (lib/turn-save.ts) */
  saved?: true;
  images: HelperImage[];
  docs?: HelperDoc[];
  createdAt: number;
  claimedAt: number | null;
  /** 마지막으로 소식(사건)이 온 때. 소식이 올 때마다 유효 시간이 늘어난다 */
  lastEventAt: number;
  /** 이 턴에서 받은 activity(마지막 것). 답의 끝을 기록할 때 요약해 함께 남긴다 */
  activity: HelperActivity | null;
  activityCount: number;
  /** 그림으로 외형 만들기 일이면 있다. 그림은 연결 앱이 가져가면 메모리에서 지운다(저장하지 않는다) */
  shape3d?: { image: { name: string; mime: Shape3dMime; base64: string }; options: { faces?: number }; step: Shape3dStep | null; uploadId: string | null; /** 사람이 화면에서 취소를 눌렀다. 연결 앱의 다음 사건 응답에 cancel: true로 알린다 */ cancel: boolean };
  events: HelperEvent[];
  finished: boolean;
  watchers: Set<() => void>;
};

export type HelperImage = { name: string; dataUrl: string };
/** 이번 말에 붙인 PDF. 사진처럼 연결 앱에게 건네는 동안만 메모리에 있고 저장하지 않는다 */
export type HelperDoc = { name: string; dataUrl: string };
export const MAX_IMAGES = MAX_PHOTOS;
export const MAX_IMAGE_CHARS = MAX_PHOTO_CHARS;
export type HelperModel = { slug: string; name: string };
/** 연결 앱의 코딩 권한. on = 켜짐, off = 꺼짐, ask = 아직 묻지 않음(처음 코드 작업 때 연결 앱 창에서 묻는다), null = 연결 앱이 알려 주지 않음 */
export type CodingState = "on" | "off" | "ask";
type Presence = { lastSeen: number; model: string | null; version: string | null; account: string | null; models: HelperModel[]; coding: CodingState | null; shape3d: Shape3dStatus | null; /** 연결 앱이 알린 상태(ok·login·updating). 알리지 않는 옛 연결 앱은 null. 답이 로그인 때문에 실패하면 서버가 login으로 적는다(noteLogin) */ state?: HelperState | null; /** 위의 것들을 알린 기기 */ device?: string; /** 사람과 이야기하면서 뒤에서 함께 할 수 있는 일의 수. 0이면 한 번에 하나만 하는 옛 연결 앱 */ lanes?: number };
/** 한 사람이 켜 둔 연결 앱 한 대(노트북, 키링 등). startedAt은 그 연결 앱이 켜진 때 */
type Device = { startedAt: number; lastSeen: number; label: string | null; /** 일하는 동안에도 계속 인사하는 연결 앱. 인사가 끊기면 꺼진 것이다 */ lanes?: boolean; say?: boolean; /** 이름표를 싣기 전의 첫 인사 */ greeting?: boolean; /** 서버가 이 연결 앱을 처음 본 때 */ since: number; /** 그 컴퓨터의 이름과 상태(lib/helper-home.ts) */ home?: HelperHome; /** 이 연결 앱이 알린 것들. 다른 컴퓨터로 넘어가면 이것이 화면에 보인다 */ info: Partial<Omit<Presence, "lastSeen">>; /** bye = 끄면서 알렸다(다시 살아나지 않는다), replaced = 같은 컴퓨터에서 새로 켠 것이 자리를 이었다 */ gone?: "bye" | "replaced" };
export type HelperDevice = { id: string; startedAt?: number | null; label?: string | null; lanes?: boolean; /** 일하는 도중에 사람의 말을 받는다 */ say?: boolean; greeting?: boolean; home?: HelperHome | null };
const awake = (d: Device, now: number) => !d.gone && now - d.lastSeen < ONLINE_WINDOW_MS;
type State = { devices: Map<string, Map<string, Device>>; presence: Map<string, Presence>; queues: Map<string, HelperJob[]>; jobs: Map<string, HelperJob>; pollers: Map<string, Set<() => void>>; /** 맡긴 일이 실패한 사람: 이때까지 새로 맡기지 않는다 */ rest?: Map<string, number>; /** 끊겨 끝났는데 하다 만 답을 아직 대화에 남기지 못한 일 */ cut?: HelperJob[] };

// Next가 라우트마다 모듈을 따로 묶어도 우체통은 하나여야 한다.
const globalKey = Symbol.for("dalgeurak.helperRelay");
const state: State = ((globalThis as Record<symbol, unknown>)[globalKey] as State | undefined) ?? { devices: new Map(), presence: new Map(), queues: new Map(), jobs: new Map(), pollers: new Map() };
(globalThis as Record<symbol, unknown>)[globalKey] = state;

/**
 * 이 서버가 연결 앱에게서 받을 수 있는 것. 연결 앱은 여기 있는 것만 보낸다(옛 서버는 모르는 사건을 거절한다).
 *   activity = 코드 작업에서 한 일 목록, approval = 사람 확인을 기다리는 상태, coding = 인사(hello)의 코딩 권한 상태,
 *   approval_web = 허락을 화면의 단추로 받는다(lib/helper-asks.ts). 그때 approval 사건에 web: true가 붙는다
 *   shape3d = 인사의 shape3d 상태와 shape3d 사건, kind가 "shape3d"인 일 (docs/SHAPE3D.md)
 *   state = 인사의 상태 한 가지(ok·login·updating). 화면의 작은 표시가 읽는다 (lib/helper-link.ts)
 *   home = 인사의 home(컴퓨터 이름, 함께 켜기, AI 로그인)을 받고, 사람이 화면에서 누른 부탁(wish)을 응답에 싣는다 (lib/helper-home.ts)
 *   ais = home에 AI마다의 상태(ChatGPT·Claude)를 받는다. 이것을 아는 연결 앱은 Claude가 없으면 login_claude 부탁에 설치까지 한다 (lib/helper-setup.ts)
 *   lanes = 여러 일을 함께 한다. 인사의 lanes(뒤에서 함께 할 수 있는 수, 지금 하는 일의 id)를 받고, 일하는 동안에도 인사를 받는다
 *   compile_device = 컴파일 물음(/api/helper/compile/next)에 컴퓨터 번호를 받는다
 */
export const HELPER_FEATURES = ["activity", "approval", "approval_web", "coding", "shape3d", "device", "state", "compile_device", "lanes", "home", "say", "ais"] as const;

/**
 * 맡긴 일은 많아야 둘이 함께 돈다. 자리는 모두 셋이고 맡긴 일은 둘까지만 차지하므로,
 * 달그락들이 일하는 동안에도 사람이 한 말이 들어갈 자리가 하나 남는다.
 */
export const MAX_BACKGROUND = 2;
/** 맡긴 일이 실패하면(사용 한도, 로그인 등) 이만큼 쉬었다가 다시 맡긴다. 같은 까닭으로 카드들이 줄줄이 실패하지 않게 */
export const BACKGROUND_REST_MS = 10 * 60_000;

export const ONLINE_WINDOW_MS = 45_000;
/** 일을 맡은 연결 앱은 이만큼 조용해도 켜져 있는 것으로 본다(연결 앱이 조용한 동안 보내는 소식의 간격 4분 + 여유) */
export const WORKING_WINDOW_MS = 5 * 60_000;
export const POLL_WAIT_MS = 25_000;
/** 소식(사건)이 이만큼 끊기면 멈춘 것으로 본다. 소식이 올 때마다 다시 센다 */
export const JOB_IDLE_MS = 15 * 60_000;
/**
 * 한 턴의 절대 상한. 소식이 계속 와도 이 시간을 넘기지 않는다.
 * 연결 앱의 코드 작업 턴 제한(claude-code.mjs의 CODING_TIMEOUT_MS = 60분)에, 턴을 열 때 코딩 권한을
 * 묻는 시간(5분)·설계 내려놓기·닫을 때의 기록을 더한 여유 15분을 붙였다.
 */
export const JOB_MAX_MS = 75 * 60_000;
/** 답의 끝(done) 글의 상한. 연결 앱은 20,000자에서 자른다. 넘치면 거절하지 않고 잘라 담는다 */
export const DONE_MAX_CHARS = 20_000;
/** 한 턴에 받는 activity 수. 사건 수 상한(MAX_EVENTS)이 찬 뒤에도 이만큼은 받는다 */
const MAX_ACTIVITY_EVENTS = 5;
const CLAIM_TIMEOUT_MS = 60_000;
const MAX_QUEUED = 3;
const MAX_EVENTS = 4000;

// 시간은 연결 앱이 가져간 때부터 센다. 줄에서 기다린 시간은 일한 시간이 아니다.
// 맡긴 일은 같은 작업 폴더의 앞 일이 끝나기를 기다렸다 시작할 수 있어 두 배까지 둔다.
const tooLong = (job: HelperJob, now: number) => now - (job.claimedAt ?? job.createdAt) > (job.background ? 2 : 1) * JOB_MAX_MS;
// 아직 아무도 가져가지 않은 일은 조용한 것이 당연하다. 연결 앱이 켜져 있으면 차례를 기다리는 중이다.
const expired = (job: HelperJob, now: number) => tooLong(job, now) || (now - job.lastEventAt > JOB_IDLE_MS && (job.claimedAt != null || !helperStatus(job.userId, now).online));
/** 유효 시간이 지난 일을 끝낸다. 끝냈으면 true */
function expire(job: HelperJob, now = Date.now()): boolean {
  if (job.finished || !expired(job, now)) return false;
  finish(job, tooLong(job, now)
    ? { type: "error", code: "timeout", message: "한 번에 할 수 있는 시간을 넘겨 멈췄어요. 일을 나누어 다시 말해 주세요." }
    : { type: "error", code: "timeout", message: "연결 앱에서 오랫동안 소식이 없어 멈췄어요. 컴퓨터의 연결 앱 창을 확인하고 다시 보내주세요." });
  return true;
}
function sweep(now = Date.now()) {
  for (const [id, job] of state.jobs) {
    if (expired(job, now)) { expire(job, now); state.jobs.delete(id); }
  }
}

function finish(job: HelperJob, event: HelperEvent) {
  job.events.push(event);
  job.finished = true;
  job.images = []; delete job.docs;
  if (job.shape3d) job.shape3d.image.base64 = "";
  // 끊겨 끝난 일: 그때까지 한 말을 잃지 않게 적어 둔다. 기록을 열 수 있는 다음 요청이 대화에 남긴다 (lib/turn-save.ts)
  if (event.type === "error" && !job.server && !job.shape3d) (state.cut ??= []).push(job);
  // 읽지 못하고 끝난 말은 다음 턴으로 이어 보낸다: 사람의 말이 사라지지 않게
  const missed = (job.says ?? []).filter((say) => !say.heard);
  delete job.says;
  if (missed.length) queueTalk(job.userId, job.projectId, job.channel, missed);
  for (const wake of job.watchers) wake();
  job.watchers.clear();
  wakePollers(job.userId); // 자리가 하나 비었다: 기다리던 일이 있으면 바로 건넨다
}
const wakePollers = (userId: string) => { for (const wake of [...(state.pollers.get(userId) ?? [])]) wake(); };
/** 끊겨 끝난 일을 꺼낸다(한 번만). 대화에 남기는 쪽이 부른다 */
export function takeCutJobs(userId: string): HelperJob[] {
  sweep();
  const mine = (state.cut ?? []).filter((job) => job.userId === userId);
  if (mine.length) state.cut = state.cut!.filter((job) => job.userId !== userId);
  return mine;
}
/** 지금까지 흘러나온 답의 글 */
export const spokenSoFar = (job: HelperJob) => job.events.map((event) => (event.type === "delta" ? event.text : "")).join("").trim();

/**
 * 연결 앱이 여러 대 켜져 있을 때 누가 일을 맡는가: 사람이 화면에서 고른 컴퓨터, 고르지 않았거나 그 컴퓨터가 꺼져 있으면 가장 나중에 켠 것.
 * "키링으로 접속했으면 키링이 맡는다"가 되려면 나중에 켠 쪽이 이겨야 한다. 그쪽이 꺼지면(소식이 끊기면) 남은 것 중 가장 나중에 켠 것이 이어받는다.
 * 기기를 알리지 않는 옛 연결 앱은 "legacy" 한 대로 보고, 켜진 때를 모르니 가장 먼저 켠 것으로 친다.
 */
export function leadDevice(userId: string, now = Date.now()): { id: string; label: string | null; standby: number } | null {
  const devices = (state.devices ??= new Map()).get(userId);
  if (!devices) return null;
  let lead: [string, Device] | null = null;
  let online = 0;
  const chosen = chosenComputer(userId);
  const picked = ([id, d]: [string, Device]) => chosen !== null && keyOf(id, d.home) === chosen;
  for (const entry of devices) {
    if (!awake(entry[1], now)) continue;
    online++;
    if (!lead || (picked(entry) === picked(lead) ? entry[1].startedAt > lead[1].startedAt : picked(entry))) lead = entry;
  }
  return lead ? { id: lead[0], label: lead[1].label, standby: online - 1 } : null;
}
function seeDevice(userId: string, device: HelperDevice, info: Partial<Omit<Presence, "lastSeen">>, now = Date.now()) {
  const devices = (state.devices ??= new Map()).get(userId) ?? new Map<string, Device>();
  state.devices.set(userId, devices);
  for (const [id, d] of devices) if (now - d.lastSeen > 10 * ONLINE_WINDOW_MS) devices.delete(id);
  // 새 연결 앱의 첫 인사는 이름표가 없다. 이름표를 단 인사가 오면 같은 앱이므로 한 대로 센다(켜자마자 '2대가 켜져 있어요'로 보이지 않게)
  if (device.id !== "legacy" && devices.get("legacy")?.greeting) devices.delete("legacy");
  const before = devices.get(device.id);
  // 껐다고 알린 연결 앱은 그 앞에 붙들고 있던 인사가 뒤늦게 끝나도 다시 살아나지 않는다. 자리를 내준 것은 새 인사를 해야 산다
  if (before?.gone === "bye" || (before?.gone && !Object.keys(info).length)) return;
  const startedAt = before?.startedAt ?? Math.min(now, Math.max(0, Number(device.startedAt) || 0));
  devices.set(device.id, { startedAt, lastSeen: now, label: device.label ?? before?.label ?? null, lanes: device.lanes ?? before?.lanes, say: device.say ?? before?.say, greeting: device.greeting ?? before?.greeting, since: before?.since ?? now, home: device.home ?? before?.home, info: { ...before?.info, ...Object.fromEntries(Object.entries(info).filter(([, value]) => value != null)) }, ...(device.home?.bye ? { gone: "bye" as const } : {}) });
  // 같은 컴퓨터에서 껐다 켠 것이다: 방금 꺼진 앞의 것을 '다른 한 대'로 세지 않는다
  if (device.home) for (const [id, d] of devices) if (id !== device.id && d.home?.id === device.home.id && !d.gone && d.startedAt <= startedAt) d.gone = "replaced";
  if (!devices.get(device.id)!.greeting) noteComputer(userId, computerOf(device.id, devices.get(device.id)!), now, versionAtLeast);
}
const computerOf = (id: string, d: Device): Computer => ({ key: keyOf(id, d.home), name: nameOf(d.label, d.home), version: d.info.version ?? null });
/** 맡은 컴퓨터가 바뀌었으면 화면에 보이는 모델·버전·권한도 그 컴퓨터의 것으로 바꾼다. 앞 컴퓨터의 상태를 새 컴퓨터의 것으로 보이지 않게 */
function settleLead(userId: string, now = Date.now()) {
  const devices = state.devices?.get(userId), lead = leadDevice(userId, now);
  const device = lead && devices?.get(lead.id);
  if (!lead || !device || device.greeting) return;
  noteLead(userId, { ...computerOf(lead.id, device), since: device.since }, (key) => [...devices!].some(([id, d]) => awake(d, now) && keyOf(id, d.home) === key));
  const p = state.presence.get(userId);
  if (p?.device && p.device !== lead.id && Object.keys(device.info).length) state.presence.set(userId, { model: null, version: null, account: null, models: [], coding: null, shape3d: null, state: null, lanes: 0, ...device.info, lastSeen: device.lastSeen, device: lead.id });
}
/** 켜져 있는 컴퓨터들과 지금 맡은 컴퓨터. 꺼져 있으면 마지막에 쓰던 컴퓨터를 online: false로 준다 */
export function helperPlaces(userId: string, now = Date.now()) {
  settleLead(userId, now);
  const lead = leadDevice(userId, now), devices = [...(state.devices?.get(userId) ?? [])].filter(([, d]) => awake(d, now) && !d.greeting);
  const { last, seen, chosen, ...notes } = placesOf(userId, now);
  const on = devices.map(([id, d]) => ({ ...computerOf(id, d), online: true, current: id === lead?.id, home: !!d.home, autostart: d.home?.autostart ?? null, ai: d.home?.ai ?? null, ais: d.home?.ais ?? null, installed: d.home?.installed ?? null }));
  const current = on.find((c) => c.current) ?? null;
  const computers = [...on, ...seen.filter((c) => !on.some((o) => o.key === c.key)).map((c) => ({ ...c, online: false, current: false, home: false, autostart: null, ai: null, ais: null, installed: null }))];
  return { computer: current ?? computers.find((c) => c.key === last?.key) ?? null, computers, chosen: chosen !== null && computers.some((c) => c.key === chosen) ? chosen : null, ...notes };
}
/** 부탁을 받을 수 있는 컴퓨터인가. 켜져 있고, 부탁을 아는 연결 앱(0.7.0부터)이어야 한다. key가 없으면 지금 맡은 컴퓨터 */
export function wishTarget(userId: string, key?: string | null): { key: string } | "off" | "old" {
  const { computers } = helperPlaces(userId);
  const target = computers.find((c) => c.online && (key ? c.key === key : c.current));
  return !target ? "off" : target.home ? { key: target.key } : "old";
}
const keyOfDevice = (userId: string, deviceId: string) => keyOf(deviceId, state.devices?.get(userId)?.get(deviceId)?.home);
/** 인사를 얼마나 붙들까. 부탁을 막 건넨 컴퓨터는 짧게 */
export const pollWait = (userId: string, deviceId: string) => (justAsked(userId, keyOfDevice(userId, deviceId)) ? 3000 : POLL_WAIT_MS);
/** 고른 컴퓨터가 바뀌었거나 부탁이 왔다: 붙들고 있던 인사를 깨운다 */
export function nudgeHelpers(userId: string) { settleLead(userId); wakePollers(userId); }
/** 이 연결 앱이 지금 일을 맡는 쪽인가 */
export const isLead = (userId: string, deviceId: string) => leadDevice(userId)?.id === deviceId;

export function touchHelper(userId: string, info: Partial<Omit<Presence, "lastSeen">> = {}, device?: HelperDevice) {
  // 기다리는 쪽(맡지 않은 연결 앱)의 인사는 그 기기가 살아 있다는 것만 적는다. 화면에 보이는 모델·버전은 맡은 쪽의 것이다.
  const seenBefore = device ? state.devices?.get(userId)?.get(device.id)?.lastSeen ?? null : null;
  if (device) {
    seeDevice(userId, device, info);
    settleLead(userId);
    if (device.home?.bye) { endJobsOf(userId, device.id); wakePollers(userId); }
    if (!isLead(userId, device.id)) return;
  }
  const before = state.presence.get(userId);
  // 연결 앱이 새로 켜졌으면(이름표는 켤 때마다 새로 만든다) 앞의 연결 앱의 상태를 물려받지 않는다: 다시 로그인하고 켰을 수 있다.
  // 이름표가 없는 옛 연결 앱은 늘 "legacy"라서, 소식이 끊겼다가 다시 온 것을 새로 켠 것으로 본다.
  const restarted = !!device && !!before?.device && (before.device !== device.id || (device.id === "legacy" && seenBefore != null && Date.now() - seenBefore > ONLINE_WINDOW_MS));
  state.presence.set(userId, { lastSeen: Date.now(), model: info.model ?? before?.model ?? null, version: info.version ?? before?.version ?? null, account: info.account ?? before?.account ?? null, models: info.models ?? before?.models ?? [], coding: info.coding ?? before?.coding ?? null, shape3d: info.shape3d ?? before?.shape3d ?? null, state: info.state ?? (restarted ? null : before?.state) ?? null, device: device?.id ?? before?.device, lanes: info.lanes ?? before?.lanes ?? 0 });
}

/** 맡은 연결 앱이 사람과 이야기하면서 뒤에서 함께 할 수 있는 일의 수. 꺼져 있거나 한 번에 하나만 하는 옛 연결 앱이면 0 */
export function helperLanes(userId: string): number {
  return helperStatus(userId).online ? Math.min(MAX_BACKGROUND, state.presence.get(userId)?.lanes ?? 0) : 0;
}

/** 화면의 상태 표시가 쓰는 것: 연결 앱이 알린 상태와 마지막으로 소식이 온 때. 한 번도 못 봤으면(서버가 막 켜짐) seenAt은 null */
export function helperSeen(userId: string): { state: HelperState | null; seenAt: number | null; stopped?: boolean } {
  const p = state.presence.get(userId);
  const devices = [...(state.devices?.get(userId)?.values() ?? [])];
  const seenAt = Math.max(p?.lastSeen ?? 0, ...devices.map((d) => d.lastSeen));
  // 사람이 껐다: 다시 이어지기를 기다리지 않고 바로 '꺼짐'으로 보인다
  const stopped = devices.length > 0 && devices.every((d) => d.gone) && devices.some((d) => d.gone === "bye");
  return { state: p?.state ?? null, seenAt: seenAt > 0 ? seenAt : null, ...(stopped ? { stopped } : {}) };
}

export function helperStatus(userId: string, now = Date.now()): { online: boolean; model: string | null; version: string | null; account: string | null; models: HelperModel[]; coding: CodingState | null; shape3d: Shape3dStatus | null; device: string | null; standby: number } {
  settleLead(userId, now);
  const p = state.presence.get(userId);
  const lead = leadDevice(userId, now);
  const goneOf = (id?: string) => !!id && !!state.devices?.get(userId)?.get(id)?.gone;
  // 답을 만드는 동안 연결 앱은 인사를 하지 않고, 오래 걸리는 일에서는 몇 분씩 조용하다.
  // 45초만 세면 일하는 중에 '꺼져 있어요'로 바뀌고 입력창이 사라진다. 맡은 일이 있는 동안은 더 기다린다.
  const working = !!p && [...state.jobs.values()].some((job) => job.userId === userId && !!job.deviceId && !goneOf(job.deviceId) && !job.finished && now - job.lastEventAt < WORKING_WINDOW_MS);
  return { online: (!!p && !goneOf(p.device) && now - p.lastSeen < ONLINE_WINDOW_MS) || (!!p && !!lead) || working, model: p?.model ?? null, version: p?.version ?? null, account: p?.account ?? null, models: p?.models ?? [], coding: p?.coding ?? null, shape3d: p?.shape3d ?? null, device: lead?.label ?? null, standby: lead?.standby ?? 0 };
}

export class RelayError extends Error {
  constructor(public code: "offline" | "busy" | "not_found" | "not_ready", message: string) { super(message); }
}

/**
 * 프로젝트를 열지 않은 대화의 문. 그 대화가 도는 동안 AI는 이 대화에서 새로 만든 프로젝트에만 쓸 수 있다.
 * 이미 있는 프로젝트를 AI가 골라 쓰면, 사람은 보고 있지도 않은 프로젝트가 바뀌고 화면은 엉뚱한 곳으로 넘어간다.
 * made: 이 대화에서 create_project로 만든 프로젝트.
 */
const looseMade = new WeakMap<HelperJob, Set<string>>();
/** 도구를 부른 턴. 여러 턴이 함께 돌면 '그 사람의 지금 턴'이 하나가 아니라서, 연결 앱이 도구 호출에 자기 일의 id를 싣는다 */
export function turnOf(userId: string, jobId?: string | null): HelperJob | null {
  const job = jobId ? state.jobs.get(jobId) : null;
  return job && job.userId === userId && !job.finished ? job : null;
}
const looseJob = (userId: string, jobId?: string | null) => { sweep(); const own = turnOf(userId, jobId); if (own) return own.projectId === null && !own.shape3d ? own : null; return [...state.jobs.values()].find((job) => job.userId === userId && !job.finished && !job.shape3d && job.projectId === null) ?? null; };
/** 그 대화가 만든 프로젝트를 적어 두고, 그 턴에 사람이 실제로 보낸 말을 돌려준다(없으면 null). */
export function noteLooseCreated(userId: string, projectId: string, jobId?: string | null): string | null {
  const job = looseJob(userId, jobId); if (!job) return null;
  looseMade.set(job, (looseMade.get(job) ?? new Set()).add(projectId));
  return job.text.trim() || null;
}
/**
 * 프로젝트 없이 시작한 대화가 이 턴에 만든 프로젝트(여럿이면 마지막 것). 그 턴의 답을 이 프로젝트의 대화에 남기는 데 쓴다.
 * 예전에는 답을 남길 곳(job.projectId)이 없다고 보고 버려서, 화면이 새 프로젝트로 넘어가는 순간 방금 본 답이 사라졌다.
 */
export function looseCreatedIn(job: HelperJob): string | null {
  if (job.projectId !== null) return null;
  const made = [...(looseMade.get(job) ?? [])];
  return made.length ? made[made.length - 1] : null;
}
const boundMade = new WeakMap<HelperJob, string>();
/**
 * 열린 프로젝트의 대화가 다른 물건을 새 프로젝트로 만들었다. 적어 두고 화면에 알린다. 그 턴에 사람이 실제로 보낸 말을 돌려준다.
 * 쓰는 권한은 여기서 늘지 않는다: 이 턴이 쓸 수 있는 프로젝트는 그대로 지금 열린 것이고(mcp-tools.ts), 다음 말부터 새 프로젝트의 대화가 된다.
 * 뒤에서 도는 일과 조와의 채팅은 화면을 옮기지 않는다.
 */
export function noteBoundCreated(userId: string, projectId: string, jobId?: string | null): string | null {
  const job = turnOf(userId, jobId);
  if (!job || job.projectId === null || job.projectId === projectId || job.background || job.shape3d || !["main", "chief"].includes(job.channel)) return null;
  boundMade.set(job, projectId);
  pushJobEvent(job.id, userId, { type: "moved", projectId });
  return job.text.trim() || null;
}
/** 이 프로젝트는 이 턴이 방금 만든 것인가 */
export const madeByTurn = (userId: string, projectId: string, jobId?: string | null): boolean => { const job = turnOf(userId, jobId); return !!job && boundMade.get(job) === projectId; };
/** 이 턴이 만들어 옮겨 갈 새 프로젝트 */
export const movedTo = (job: HelperJob): string | null => boundMade.get(job) ?? null;
/**
 * 턴의 답을 프로젝트 대화에 남긴다. 이 턴이 방금 만든 프로젝트라면 create_project가 넣어 둔 한 줄 요약(plan.reply)이
 * 마지막 말로 있으니, 그 자리를 실제 답으로 바꾼다(요약과 답이 연달아 두 번 보이지 않게).
 *
 * 다시 보내기·다시 응답 받기(redoOf: 그때 기록된 내 말)라면, 같은 말에 대한 답이 이미 끝에 기록돼 있을 수 있다
 * (답은 기록됐는데 화면이 받지 못해 다시 보낸 경우, 또는 사람이 답을 다시 받겠다고 한 경우).
 * 그때는 새 답을 덧붙이지 않고 그 답의 자리를 바꾼다. 한 말에 답이 두 번 남지 않게.
 */
export function putTurnAnswer<M extends { role: string; text: string; channel?: string; auto?: boolean }>(messages: M[], answer: M, justCreated: boolean, redoOf?: string | null): void {
  const last = messages[messages.length - 1];
  if (justCreated && messages.length === 2 && last?.role === "assistant") { messages[messages.length - 1] = answer; return; }
  if (redoOf != null) {
    const room = (m: M) => (m.channel ?? "main") === (answer.channel ?? "main");
    const here = messages.map((m, index) => ({ m, index })).filter(({ m }) => room(m));
    const tail = here[here.length - 1];
    const before = here[here.length - 2];
    if (tail && before && tail.m.role === "assistant" && !tail.m.auto && before.m.role === "user" && before.m.text === redoOf) { messages[tail.index] = answer; return; }
  }
  messages.push(answer);
}
// 방금 붙인 사진을 다음 말에서도 보게 한다.
// 사진은 붙인 그 턴에만 모델에 갔다. 그래서 사진을 보내고 다음 말로 "이걸로 디자인해 줘"라고 하면 달그락은 사진을 다시 붙여 달라고 했다.
// 사진을 프로젝트에 저장하지는 않는다. 서버 메모리에 그 사람의 가장 최근 사진 묶음 하나만, 한 시간 동안 들고 있다가 같은 대장간의 다음 말에 함께 보낸다.
// 서버가 다시 켜지면 사라진다. 그때는 달그락이 다시 붙여 달라고 한다.
export const PHOTO_CARRY_MS = 60 * 60_000;
type Carried = { projectId: string | null; channel: string; images: HelperImage[]; at: number };
const carriedKey = Symbol.for("dalgeurak.helper-relay.photos");
const carried: Map<string, Carried> = ((globalThis as Record<symbol, unknown>)[carriedKey] as Map<string, Carried> | undefined) ?? new Map();
(globalThis as Record<symbol, unknown>)[carriedKey] = carried;
/** 이번 말의 사진을 기억하거나(붙였을 때), 앞선 말의 사진을 돌려준다(안 붙였을 때). carriedOver는 앞선 말의 사진이라는 뜻 */
export function photosForTurn(userId: string, projectId: string | null, channel: string, images: HelperImage[], now = Date.now()): { images: HelperImage[]; carriedOver: boolean } {
  if (images.length) { carried.set(userId, { projectId, channel, images: images.slice(0, MAX_IMAGES), at: now }); return { images, carriedOver: false }; }
  const kept = carried.get(userId);
  if (!kept) return { images: [], carriedOver: false };
  if (now - kept.at > PHOTO_CARRY_MS) { carried.delete(userId); return { images: [], carriedOver: false }; }
  // 프로젝트 없이 시작한 대화가 프로젝트를 만든 뒤에도 이어지게, 프로젝트 없이 붙인 사진은 그 사람의 대장 대화로 이어진다
  const same = kept.channel === channel && (kept.projectId === projectId || kept.projectId === null);
  if (!same) return { images: [], carriedOver: false };
  if (kept.projectId === null && projectId) kept.projectId = projectId;
  return { images: kept.images, carriedOver: true };
}
export const carriedNote = (count: number) => `\n\n(달그락 서버 알림: 사용자가 앞선 말에 붙인 사진 ${count}장을 이번에도 함께 보내요. 이번 말에 새로 붙인 것은 아니에요. 사진에서 본 생김새처럼 설계에 필요한 사실은 도구로 기록해 두세요.)`;
/** 프로젝트 없는 대화 중에 이 프로젝트에 쓰면 안 되는가 */
export function looseWriteBlocked(userId: string, projectId: string, jobId?: string | null): boolean {
  const job = looseJob(userId, jobId);
  return !!job && !looseMade.get(job)?.has(projectId);
}

/** 이 연결 앱이 PDF를 받을 줄 아는가 (0.6.1부터 일의 docs를 읽는다. 그 전 것은 모르고 버린다) */
export const helperReadsDocs = (version: string | null | undefined): boolean => versionAtLeast(version, "0.6.1");
/** 이 연결 앱이 붙인 사진을 AI에 넘기는가 (0.6.1부터. 그 전 것은 사진을 버리고 "볼 수 없어요"라고만 한다) */
export const helperSeesPhotos = (version: string | null | undefined): boolean => versionAtLeast(version, "0.6.1");
const parts = (version: string | null | undefined) => { const m = /^(\d+)\.(\d+)\.(\d+)/.exec(String(version ?? "")); return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null; };
/** 버전 비교. 읽을 수 없는 버전은 옛것으로 본다 */
export function versionAtLeast(version: string | null | undefined, need: string): boolean {
  const have = parts(version); const want = parts(need);
  if (!have || !want) return false;
  for (let i = 0; i < 3; i++) if (have[i] !== want[i]) return have[i] > want[i];
  return true;
}

// 연결 앱의 최신 버전. 연결 앱은 내 컴퓨터에서 도는 프로그램이라 서버를 배포해도 저절로 새것이 되지 않는다.
// 옛 연결 앱은 사진을 버리고 링크를 열지 못하면서도 화면에는 그냥 '연결됨'으로 보였다. 최신 버전을 알아야 화면이 알려 줄 수 있다.
// 연결 앱 저장소(공개)의 package.json에서 읽고 10분 동안 기억한다. 읽지 못하면 아래 값(이 서버가 아는 가장 낮은 권장 버전)을 쓴다.
export const HELPER_KNOWN_VERSION = "0.8.0";
const LATEST_URL = "https://raw.githubusercontent.com/1dyne/dalgrak-helper/main/package.json";
const latest = { version: HELPER_KNOWN_VERSION, at: 0, loading: false };
/** 지금 아는 최신 버전을 바로 돌려주고, 오래됐으면 뒤에서 다시 읽는다 (요청을 기다리게 하지 않는다) */
export function latestHelperVersion(now = Date.now(), fetchImpl: typeof fetch = fetch): string {
  if (now - latest.at > 10 * 60_000 && !latest.loading && process.env.APP_MODE !== "mock" && process.env.NODE_ENV !== "test") {
    latest.loading = true;
    fetchImpl(LATEST_URL, { signal: AbortSignal.timeout(5000) }).then((r) => (r.ok ? r.json() : null)).then((pkg: { version?: unknown } | null) => {
      const v = typeof pkg?.version === "string" ? pkg.version : null;
      if (v && versionAtLeast(v, HELPER_KNOWN_VERSION)) latest.version = v;
    }).catch(() => {}).finally(() => { latest.at = Date.now(); latest.loading = false; });
  }
  return latest.version;
}

export function enqueueJob(input: { userId: string; projectId: string | null; channel: string; text: string; model?: string | null; images?: HelperImage[]; docs?: HelperDoc[]; redoOf?: string | null; background?: boolean; card?: { id: string; title: string }; askId?: string | null }): HelperJob {
  sweep();
  if (!helperStatus(input.userId).online) throw new RelayError("offline", "컴퓨터의 달그락 연결 앱이 꺼져 있어요. 연결 앱을 켜면 여기서 바로 대화할 수 있어요.");
  const queue = state.queues.get(input.userId) ?? [];
  // 달그락들이 맡아 하는 일은 세지 않는다: 사람의 말이 그것 때문에 거절되면 안 된다 (맡기는 수는 dispatcher가 지킨다)
  const active = [...state.jobs.values()].filter((job) => job.userId === input.userId && !job.finished && !job.background).length;
  if (!input.background && active >= MAX_QUEUED) throw new RelayError("busy", "앞서 보낸 말에 답하는 중이에요. 답이 끝나면 다시 보내주세요.");
  const job: HelperJob = { id: randomUUID(), userId: input.userId, projectId: input.projectId, channel: input.channel, text: input.text, model: input.model ?? null, images: (input.images ?? []).slice(0, MAX_IMAGES), ...(input.docs?.length ? { docs: input.docs.slice(0, MAX_DOCS) } : {}), ...(input.redoOf != null ? { redoOf: input.redoOf } : {}), ...(input.background ? { background: true as const } : {}), ...(input.card ? { card: input.card } : {}), ...(input.askId ? { askId: input.askId } : {}), createdAt: Date.now(), claimedAt: null, lastEventAt: Date.now(), activity: null, activityCount: 0, events: [], finished: false, watchers: new Set() };
  state.jobs.set(job.id, job);
  queue.push(job);
  state.queues.set(input.userId, queue);
  // 바로 받을 자리가 없으면 왜 기다리는지 화면에 알린다(꺼진 것이 아니다)
  const lanes = helperLanes(input.userId);
  if (!job.background && (lanes ? !hasRoom(job, lanes) || queue.some((other) => other !== job && !other.background && !other.finished && laneKey(other) === laneKey(job)) : [...state.jobs.values()].some((other) => other !== job && other.userId === job.userId && held(other)))) job.events.push({ type: "status", text: "앞의 일을 마치면 바로 답해요" });
  wakePollers(input.userId);
  return job;
}

/**
 * 그림으로 외형 만들기 일을 연결 앱의 우체통에 넣는다. 사람이 화면의 단추로만 부른다(AI 도구에는 없다).
 * 연결 앱이 "ready"라고 알린 때에만 받는다. 그림은 메모리에만 두고, 연결 앱이 가져가면 지운다.
 */
export function enqueueShape3dJob(input: { userId: string; projectId: string; image: { name: string; mime: Shape3dMime; base64: string }; options?: { faces?: number } }): HelperJob {
  sweep();
  const status = helperStatus(input.userId);
  if (!status.online) throw new RelayError("offline", "컴퓨터의 달그락 연결 앱이 꺼져 있어요. 연결 앱을 켠 뒤 다시 해 주세요.");
  // unknown은 연결 앱이 그래픽카드를 확인하지 못한 것이다. 설치돼 있으면 연결 앱이 시도하고, 안 되면 실패 code로 알려 준다
  if (status.shape3d?.state !== "ready" && status.shape3d?.state !== "unknown") throw new RelayError("not_ready", "연결 앱이 아직 그림으로 외형을 만들 준비가 되지 않았어요. 화면의 안내를 확인해 주세요.");
  const mine = [...state.jobs.values()].filter((job) => job.userId === input.userId && !job.finished && !job.background);
  if (mine.some((job) => job.shape3d)) throw new RelayError("busy", "그림으로 외형을 만드는 일이 이미 하나 돌고 있어요. 끝난 뒤에 다시 해 주세요.");
  if (mine.length >= MAX_QUEUED) throw new RelayError("busy", "연결 앱이 앞선 일을 하는 중이에요. 끝나면 다시 해 주세요.");
  const job: HelperJob = { id: randomUUID(), userId: input.userId, projectId: input.projectId, channel: "main", text: "", model: null, images: [], createdAt: Date.now(), claimedAt: null, lastEventAt: Date.now(), activity: null, activityCount: 0, shape3d: { image: input.image, options: input.options ?? {}, step: null, uploadId: null, cancel: false }, events: [], finished: false, watchers: new Set() };
  state.jobs.set(job.id, job);
  const queue = state.queues.get(input.userId) ?? [];
  queue.push(job);
  state.queues.set(input.userId, queue);
  wakePollers(input.userId);
  return job;
}

/** 그 사람의 아직 끝나지 않은 그림으로 외형 만들기 일. projectId를 주면 그 프로젝트의 것만 */
export function activeShape3dJob(userId: string, projectId?: string): HelperJob | null {
  sweep();
  return [...state.jobs.values()].find((job) => job.userId === userId && !job.finished && !!job.shape3d && (!projectId || job.projectId === projectId)) ?? null;
}

/**
 * 사람이 화면에서 그림으로 외형 만들기를 취소한다. 연결 앱이 아직 가져가지 않았으면 바로 끝내고,
 * 가져갔으면 표시만 해 둔다: 연결 앱이 다음 사건을 올릴 때 응답의 cancel: true를 보고 멈춘 뒤 failed(cancelled)를 보낸다.
 */
export function cancelShape3dJob(jobId: string, userId: string): HelperJob {
  const job = jobFor(jobId, userId);
  if (!job.shape3d || job.finished) return job;
  job.shape3d.cancel = true;
  if (!job.claimedAt) finish(job, { type: "shape3d", state: "failed", code: "cancelled", note: "시작하기 전에 취소했어요." });
  else { for (const wake of job.watchers) wake(); job.watchers.clear(); }
  return job;
}

/** 서버(웹 안의 AI)가 답할 일. 연결 앱 우체통에 넣지 않고 바로 맡은 상태로 만든다(lib/web-ai/server-turn.ts) */
export function openServerJob(input: { userId: string; projectId: string | null; channel: string; text: string; askId?: string | null }): HelperJob {
  sweep();
  const job: HelperJob = { id: randomUUID(), userId: input.userId, projectId: input.projectId, channel: input.channel, text: input.text, server: true, ...(input.askId ? { askId: input.askId } : {}), model: null, images: [], createdAt: Date.now(), claimedAt: Date.now(), lastEventAt: Date.now(), activity: null, activityCount: 0, events: [], finished: false, watchers: new Set() };
  state.jobs.set(job.id, job);
  return job;
}

// ── 하위 달그락에게 직접 하는 말 (lib/crew-say.ts) ───────────────────────────
const talkText = (says: CrewSay[]) => says.map((say) => say.text).join("\n\n");
/** 사람이 직접 한 말로 그 달그락의 턴을 하나 세운다 */
function queueTalk(userId: string, projectId: string | null, channel: string, says: CrewSay[]): HelperJob {
  const now = Date.now(), title = says[0].said.replace(/\s+/g, " ").trim().slice(0, 40) || "사진";
  const job: HelperJob = { id: randomUUID(), userId, projectId, channel, text: talkText(says), background: true, talk: { ids: says.map((say) => say.id), title }, model: null, images: says.flatMap((say) => say.images).slice(0, MAX_IMAGES), createdAt: now, claimedAt: null, lastEventAt: now, activity: null, activityCount: 0, events: [], finished: false, watchers: new Set() };
  state.jobs.set(job.id, job);
  state.queues.set(userId, [...(state.queues.get(userId) ?? []), job]);
  return job;
}
/**
 * 하위 달그락에게 직접 말한다. 그 방이 일하는 중이면 하던 일에 끼워 넣고(연결 앱이 받을 줄 알면 도중에 읽는다), 쉬고 있으면 새 턴을 세운다.
 * read: now = 하던 일 도중에 읽는다 · after = 하던 일을 마치면 읽는다 · new = 바로 시작한다
 */
export function sayToRoom(input: { userId: string; projectId: string; channel: string; id: string; said: string; text: string; images?: HelperImage[] }): { jobId: string; read: "now" | "after" | "new" } {
  sweep();
  if (!helperStatus(input.userId).online) throw new RelayError("offline", "컴퓨터의 달그락 연결 앱이 꺼져 있어요. 켜면 여기서 바로 말할 수 있어요.");
  const say: CrewSay = { id: input.id, said: input.said, text: input.text, images: (input.images ?? []).slice(0, MAX_IMAGES) };
  const room = [...state.jobs.values()].filter((job) => job.userId === input.userId && job.projectId === input.projectId && job.channel === input.channel && !job.finished && !job.saved && !job.server);
  const job = room.find((j) => held(j)) ?? room.find((j) => j.claimedAt == null);
  if (!job) { const made = queueTalk(input.userId, input.projectId, input.channel, [say]); wakePollers(input.userId); return { jobId: made.id, read: "new" }; }
  if ((job.says ??= []).filter((s) => !s.heard).length >= MAX_SAYS) throw new RelayError("busy", "앞서 보낸 말을 아직 읽는 중이에요. 잠시 뒤에 다시 보내 주세요.");
  job.says.push(say);
  const live = job.claimedAt == null || hearsNow(input.userId, job.deviceId);
  wakePollers(input.userId);
  return { jobId: job.id, read: live ? "now" : "after" };
}
const MAX_SAYS = 12, SAY_AGAIN_MS = 20_000;
const hearsNow = (userId: string, deviceId?: string) => !!(deviceId && state.devices?.get(userId)?.get(deviceId)?.say);
const unsent = (userId: string, deviceId: string | undefined, now = Date.now()) => !hearsNow(userId, deviceId) ? [] : [...state.jobs.values()].filter((job) => job.userId === userId && job.deviceId === deviceId && !job.finished && job.claimedAt != null).flatMap((job) => (job.says ?? []).filter((say) => !say.heard && now - (say.sentAt ?? 0) > SAY_AGAIN_MS).map((say) => ({ job, say })));
/** 이 연결 앱이 하고 있는 일에 끼워 넣을 말. 읽었다는 소식이 없으면 조금 뒤에 다시 건넨다 */
export function takeSays(userId: string, deviceId?: string): Array<{ jobId: string; id: string; text: string; images: HelperImage[] }> {
  return unsent(userId, deviceId).map(({ job, say }) => { say.sentAt = Date.now(); return { jobId: job.id, id: say.id, text: `[사용자가 직접 한 말]\n${say.text}`, images: say.images }; });
}
/** 줄에 서 있는 동안 온 말은 그 일을 건넬 때 함께 준다 */
export function withSays(job: HelperJob): { text: string; images: HelperImage[]; ids: string[] } {
  const says = (job.says ?? []).filter((say) => !say.heard && !say.sentAt);
  for (const say of says) say.heard = true;
  return { text: says.length ? `${job.text}\n\n[사용자가 직접 한 말]\n${talkText(says)}` : job.text, images: [...job.images, ...says.flatMap((say) => say.images)].slice(0, MAX_IMAGES), ids: says.map((say) => say.id) };
}

// ── 자리: 여러 일을 함께 하는 연결 앱 ─────────────────────────────────────────
// 같은 프로젝트의 같은 방은 한 번에 하나만 한다(앞의 답을 보고 이어 간다).
// 대장 자신에게 맡긴 일은 대장과의 대화와 다른 자리로 본다: 사람의 말이 그것을 기다리지 않게.
const laneKey = (job: HelperJob) => `${job.projectId ?? "none"}:${job.channel}${job.background && job.channel === "main" ? ":behind" : ""}`;
/** 지금 실제로 하고 있는 일인가. 하던 연결 앱이 꺼졌으면 그 일은 자리를 차지하지 않는다 */
function held(job: HelperJob, now = Date.now()): boolean {
  if (job.finished || job.claimedAt == null || job.server) return false;
  const device = job.deviceId ? state.devices?.get(job.userId)?.get(job.deviceId) : null;
  if (!device) return now - job.lastEventAt < WORKING_WINDOW_MS;
  return awake(device, now) || (!device.lanes && !device.gone && now - job.lastEventAt < WORKING_WINDOW_MS);
}
/** 이 일을 지금 건네도 되는가 */
function hasRoom(job: HelperJob, lanes: number): boolean {
  const now = [...state.jobs.values()].filter((other) => other !== job && other.userId === job.userId && held(other));
  // 그림으로 외형 만들기는 AI가 아니라 그래픽카드가 한다. 대화 자리를 차지하지 않고, 한 번에 하나만 한다.
  if (job.shape3d) return !now.some((other) => other.shape3d);
  const talks = now.filter((other) => !other.shape3d);
  if (talks.some((other) => laneKey(other) === laneKey(job))) return false;
  // 사람이 하위 달그락에게 직접 한 말은 바로 간다. 다른 일의 자리를 차지하지도 않는다
  if (job.talk) return true;
  const crowd = talks.filter((other) => !other.talk);
  if (job.background && crowd.filter((other) => other.background).length >= lanes) return false;
  return crowd.length < lanes + 1;
}

/** 도는 중이거나 줄에 선 턴들. dispatcher가 다음에 맡길 방을 고를 때 본다 */
export function turnsInFlight(userId: string): Array<{ projectId: string | null; channel: string; background: boolean; talk: boolean; cardId: string | null; title: string | null; doing: string | null; claimed: boolean; since: number }> {
  sweep();
  return [...state.jobs.values()].filter((job) => job.userId === userId && !job.finished && !job.shape3d && (job.claimedAt == null || job.server || held(job))).map((job) => ({ projectId: job.projectId, channel: job.channel, background: !!job.background, talk: !!job.talk, cardId: job.card?.id ?? null, title: job.card?.title ?? job.talk?.title ?? null, doing: job.doing ?? null, claimed: job.claimedAt != null, since: job.claimedAt ?? job.createdAt }));
}
export const backgroundResting = (userId: string, now = Date.now()) => (state.rest?.get(userId) ?? 0) > now;
/** 사람이나 대장이 직접 맡기면 쉬던 것을 푼다 */
export const wakeBackground = (userId: string) => { state.rest?.delete(userId); };

/**
 * 여러 일을 함께 하는 연결 앱은 인사할 때마다 지금 하는 일의 id를 알린다. 서버가 맡겼다고 아는 것과 다르면 바로잡는다.
 * - 건넸는데 받지 못했다(응답이 끊김): 한 번 다시 줄에 세운다.
 * - 하던 일이 사라졌다(연결 앱이 다시 켜짐): 끊긴 일로 끝낸다. 두면 같은 방의 말이 15분 동안 기다린다.
 */
export function syncRunning(userId: string, deviceId: string, running: string[], now = Date.now()) {
  for (const job of [...state.jobs.values()]) {
    if (job.userId !== userId || job.finished || job.server || job.claimedAt == null) continue;
    if (running.includes(job.id)) { job.deviceId = deviceId; continue; }
    const mine = job.deviceId === deviceId;
    const gone = !!job.deviceId && !mine && !!state.devices?.get(userId)?.get(job.deviceId)?.lanes && !held(job, now);
    if (!mine && !gone) continue;
    // 같은 컴퓨터에서 막 다시 켜진 것이면, 꺼진 앞의 것이 붙들고 있던 인사가 받아 간 말도 다시 줄에 세운다(아무도 받지 못했다)
    const replaced = !!job.deviceId && state.devices?.get(userId)?.get(job.deviceId)?.gone === "replaced";
    if ((mine || replaced) && !job.requeued && !job.shape3d && job.events.length === (job.eventsAtClaim ?? 0)) {
      job.requeued = true; job.claimedAt = null; delete job.deviceId; job.lastEventAt = now;
      state.queues.set(userId, [job, ...(state.queues.get(userId) ?? [])]);
      continue;
    }
    finish(job, job.shape3d
      ? { type: "shape3d", state: "failed", code: "tool_error", note: "연결 앱이 다시 켜져서 하던 일이 끊겼어요." }
      : { type: "error", code: "helper_lost", message: "연결 앱이 다시 켜져서 하던 일이 끊겼어요. 다시 보내 주세요." });
  }
}

/** 연결 앱이 꺼졌다고 알렸다. 하던 일을 기다리게 두지 않고 끝낸다(하다 만 답은 lib/turn-save.ts가 남긴다) */
function endJobsOf(userId: string, deviceId: string) {
  for (const job of [...state.jobs.values()]) if (job.userId === userId && job.deviceId === deviceId && !job.finished && job.claimedAt != null)
    finish(job, job.shape3d ? { type: "shape3d", state: "failed", code: "tool_error", note: "연결 앱이 꺼져서 멈췄어요." } : { type: "error", code: "helper_lost", message: "연결 앱이 꺼져서 하던 일이 끊겼어요. 다시 켜고 보내 주세요." });
}

/**
 * 연결 앱이 일을 가져간다. 없으면 waitMs까지 기다렸다가 null.
 * 사람이 한 말이 늘 먼저다. lanes(뒤에서 함께 할 수 있는 수)가 있으면 자리가 있는 일만 건넨다.
 */
export async function claimJob(userId: string, waitMs = POLL_WAIT_MS, deviceId?: string, lanes = 0): Promise<HelperJob | null> {
  const take = () => {
    // 맡지 않은 연결 앱에게는 일을 주지 않는다. 기다리다가 맡은 쪽이 꺼지면 그때 받는다.
    if (deviceId && !isLead(userId, deviceId)) return null;
    const queue = (state.queues.get(userId) ?? []).filter((job) => !job.finished);
    state.queues.set(userId, queue);
    const job = [...queue.filter((j) => !j.background), ...queue.filter((j) => j.talk), ...queue.filter((j) => j.background && !j.talk)].find((j) => !lanes || hasRoom(j, Math.min(lanes, MAX_BACKGROUND)));
    if (!job) return null;
    queue.splice(queue.indexOf(job), 1);
    job.claimedAt = job.lastEventAt = Date.now();
    job.eventsAtClaim = job.events.length;
    if (deviceId) job.deviceId = deviceId;
    // 받아 갔다는 것을 화면이 바로 알게 한다
    for (const seen of job.watchers) seen();
    return job;
  };
  const ready = take();
  // 사람이 누른 부탁이 있으면 붙들지 않는다. 빈손으로 돌려보내며 부탁을 싣는다(poll 라우트)
  const asked = () => !!deviceId && (hasWish(userId, keyOfDevice(userId, deviceId)) || unsent(userId, deviceId).length > 0);
  const gone = () => !!deviceId && state.devices?.get(userId)?.get(deviceId)?.gone === "bye";
  if (ready || waitMs <= 0 || asked()) return ready;
  return new Promise((resolve) => {
    const pollers = state.pollers.get(userId) ?? new Set();
    state.pollers.set(userId, pollers);
    const end = (job: HelperJob | null) => { clearTimeout(timer); pollers.delete(wake); resolve(job); };
    // 깨어났는데 건넬 것이 없으면(자리가 없거나 다른 쪽이 먼저 가져감) 남은 시간을 마저 기다린다
    const wake = () => { const job = take(); if (job || asked() || gone()) end(job); };
    const timer = setTimeout(() => end(take()), waitMs);
    pollers.add(wake);
  });
}

export function jobFor(jobId: string, userId: string): HelperJob {
  const job = state.jobs.get(jobId);
  if (!job || job.userId !== userId) throw new RelayError("not_found", "대화 요청을 찾을 수 없어요.");
  return job;
}

/**
 * 답의 끝을 보고 그 연결 앱의 AI 로그인 상태를 적는다. 로그인 때문에 실패했으면 login, 답을 만들었으면 login을 푼다.
 * 그 사이 다른 연결 앱이 일을 맡았으면 적지 않는다(그 컴퓨터의 일이 아니다).
 */
function noteLogin(job: HelperJob, event: HelperEvent) {
  if (job.server || job.shape3d) return;
  const p = state.presence.get(job.userId);
  if (!p || (job.deviceId && p.device && job.deviceId !== p.device)) return;
  if (event.type === "error" && isLoginFailure(event.code)) p.state = "login";
  else if (event.type === "done" && p.state === "login") p.state = "ok";
}

export function pushJobEvent(jobId: string, userId: string, event: HelperEvent): HelperJob {
  const job = jobFor(jobId, userId);
  if (job.finished || expire(job)) return job;
  // 소식이 왔다: 유효 시간을 다시 센다(절대 상한 JOB_MAX_MS는 넘지 않는다).
  job.lastEventAt = Date.now();
  // 일하는 동안에는 연결 앱이 인사를 하지 않는다. 일의 소식이 그 기기가 살아 있다는 표시다.
  const working = job.deviceId ? state.devices?.get(userId)?.get(job.deviceId) : null;
  if (working) working.lastSeen = Date.now();
  if (event.type === "error" && !job.server) event = { type: "error", ...readHelperError(event.code, event.message) };
  noteLogin(job, event);
  if (event.type === "heard") { const { id } = event, say = job.says?.find((s) => s.id === id); if (!say || say.heard) return job; say.heard = true; say.images = []; }
  if (job.background && !job.talk && event.type === "error") (state.rest ??= new Map()).set(userId, Date.now() + BACKGROUND_REST_MS);
  if (event.type === "done" || event.type === "error") { finish(job, event.type === "done" ? { ...event, text: event.text.slice(0, DONE_MAX_CHARS) } : event); return job; }
  if (event.type === "shape3d") {
    // 그림으로 외형 만들기가 아닌 일에 온 shape3d 사건은 버린다
    if (!job.shape3d) return job;
    const clean: Shape3dEvent = { type: "shape3d", state: event.state, ...(event.note ? { note: event.note.replace(/\s+/g, " ").trim().slice(0, 300) } : {}), ...(event.uploadId ?? job.shape3d.uploadId ? { uploadId: event.uploadId ?? job.shape3d.uploadId! } : {}), ...(event.code ? { code: event.code } : {}) };
    job.shape3d.step = clean.state;
    if (clean.uploadId) job.shape3d.uploadId = clean.uploadId;
    if (clean.state === "done" || clean.state === "failed") { finish(job, clean); return job; }
    event = clean;
    if (job.events.length >= MAX_EVENTS) return job;
  } else if (event.type === "activity") {
    if (job.activityCount >= MAX_ACTIVITY_EVENTS) return job;
    job.activityCount++;
    const clipped = clipActivity(event);
    job.activity = clipped;
    event = { type: "activity", ...clipped };
  } else if (event.type === "approval") {
    event = { ...event, label: event.label.replace(/\s+/g, " ").trim().slice(0, 300) };
    // 코딩 권한을 물은 결과는 연결 앱의 상태로도 기억한다(화면의 "코딩 권한: 켜짐/꺼짐").
    if (event.kind === "coding" && (event.state === "allowed" || event.state === "denied")) { const p = state.presence.get(userId); if (p) p.coding = event.state === "allowed" ? "on" : "off"; }
    if (job.events.length >= MAX_EVENTS) return job;
  } else if (job.events.length >= MAX_EVENTS) return job;
  job.events.push(event);
  for (const wake of job.watchers) wake();
  job.watchers.clear();
  return job;
}

/** 화면이 from번째 이후의 사건을 읽는다. 새 사건이 없으면 waitMs까지 기다린다. */
export async function readJobEvents(jobId: string, userId: string, from: number, waitMs = 20_000, /** 화면이 아직 "받았어요"를 못 봤다: 연결 앱이 가져가면 바로 알려 준다 */ untaken = false): Promise<{ events: HelperEvent[]; next: number; finished: boolean; /** 연결 앱(또는 서버)이 이 말을 받아 갔는가 */ taken: boolean; lastEventAt: number; now: number }> {
  const job = jobFor(jobId, userId);
  // lastEventAt·now: 화면이 "마지막 소식 N분 전"을 그릴 때 쓴다(서버 시계끼리 빼므로 기기 시계가 틀려도 맞다).
  const snapshot = () => ({ events: job.events.slice(from), next: job.events.length, finished: job.finished, taken: job.claimedAt != null, lastEventAt: job.lastEventAt, now: Date.now() });
  expire(job);
  // 연결 앱이 가져가지 않은 채 오래 남았고 연결 앱의 소식도 없으면, 연결 앱이 꺼진 것이다.
  // 소식이 있으면 앞의 일이 끝나기를 기다리는 중이다. 켜져 있는 연결 앱을 꺼졌다고 하지 않는다.
  if (!job.finished && !job.claimedAt && Date.now() - job.createdAt > CLAIM_TIMEOUT_MS && !helperStatus(userId).online) finish(job, { type: "error", code: "offline", message: "컴퓨터의 달그락 연결 앱이 응답하지 않아요. 연결 앱이 켜져 있는지 확인해주세요." });
  if (job.events.length > from || job.finished || (untaken && job.claimedAt != null) || waitMs <= 0) return snapshot();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); job.watchers.delete(done); resolve(snapshot()); };
    const timer = setTimeout(done, waitMs);
    job.watchers.add(done);
  });
}

export function resetHelperRelay() {
  carried.clear(); state.devices?.clear(); state.presence.clear(); state.queues.clear(); state.jobs.clear(); state.pollers.clear(); state.rest?.clear(); state.cut = []; resetHelperHome();
}

/** 지금 누군가 맡아서 답하고 있는 턴(연결 앱이 가져갔거나 서버가 답하는 중). 줄에서 기다리는 일은 아직 '일하는 중'이 아니다 */
export function activeTurns(userId: string): Array<{ projectId: string | null; channel: string }> {
  sweep();
  return [...state.jobs.values()].filter((job) => job.userId === userId && !job.finished && job.claimedAt != null && !job.shape3d).map((job) => ({ projectId: job.projectId, channel: job.channel }));
}

/**
 * 지금 도는(또는 줄에서 기다리는) 사람의 말들. 어느 기기에서 열어도 그 답에 이어 붙을 수 있게 일의 id와 물은 말을 준다.
 * 맡긴 일(달그락들이 뒤에서 하는 것)은 대화가 아니므로 behind에 따로 준다: 무엇을 언제부터 하는지만 보인다.
 */
export function openTurns(userId: string): { turns: Array<{ id: string; projectId: string | null; channel: string; askId: string | null; text: string; startedAt: number }>; behind: Array<{ id: string; projectId: string | null; room: string; title: string | null; cardId: string | null; doing: string | null; since: number | null }> } {
  sweep();
  const mine = [...state.jobs.values()].filter((job) => job.userId === userId && !job.finished && !job.shape3d);
  return {
    turns: mine.filter((job) => !job.background && job.channel !== "jo").map((job) => ({ id: job.id, projectId: job.projectId, channel: job.channel, askId: job.askId ?? null, text: job.text.slice(0, 4000), startedAt: job.createdAt })),
    // 답을 이미 대화에 남긴 일은 끝난 것이다(마침 표시는 그 바로 뒤에 붙는다)
    behind: mine.filter((job) => job.background && !job.saved && (job.claimedAt == null || held(job))).map((job) => ({ id: job.id, projectId: job.projectId, room: job.channel === "main" ? "chief" : job.channel, title: job.card?.title ?? job.talk?.title ?? null, cardId: job.card?.id ?? null, doing: job.doing ?? null, since: job.claimedAt }))
  };
}

/** 그 사람의 연결 앱이 지금 답하고 있거나 답할 일이 쌓여 있는가 */
export function hasActiveJob(userId: string): boolean {
  sweep();
  return [...state.jobs.values()].some((job) => job.userId === userId && !job.finished);
}
