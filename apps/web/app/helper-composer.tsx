"use client";
import { OWN_PLAN_LINE, takeOverLine, turnKindFor, wonRange } from "../lib/turn-cost";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent, type ReactNode } from "react";
import type { LocalProject } from "../lib/project-types";
import { checkPhotos, MAX_PHOTOS, MAX_PHOTO_CHARS, photoProblemText, planPhotos, type RejectedPhoto } from "../lib/photo-rules";
import { ATTACH_PHOTO_EVENT, type AttachPhotoDetail } from "./person-post";
import { attachTotalProblem, checkDocs, checkTextFiles, fileKind, fileProblemText, MAX_DOC_CHARS, type DocFile, type RejectedFile, type TextFile } from "../lib/attach-rules";
import { COMMAND_EVENT, matchCommands, type ComposerCommand } from "../lib/composer-commands";
import TerminalHelp from "./terminal-help";
import HelperLinkChip from "./helper-link-chip";
import { AiLogin, CodingSwitch, ComputerPick, TakeoverNote, type HelperPlace } from "./helper-computer";
import { HELPER_CHANGED_EVENT } from "./helper-power";
import { canStartFromWeb } from "../lib/helper-setup";
import { isLoginFailure, type HelperLink } from "../lib/helper-link";
import { missingProviderNote, PROVIDER_LABEL, providerHint, providerOf, providersIn } from "../lib/ai-providers";
import type { HelperActivity } from "../lib/helper-activity";
import { behindLabel, type BehindTurn } from "../lib/live-rooms";
import { useVoice } from "./use-voice";
import { emptyProgress, finishedSteps, reduceProgress, type StepMark, type TurnProgress, type TurnStep } from "../lib/turn-progress";

// 달그락 연결 앱(내 컴퓨터에서 도는 앱)가 켜져 있으면 여기서 바로 대화한다.
// 답은 연결 앱이 내 ChatGPT 요금제로, 또는 내 컴퓨터의 Claude Code(내 Claude 구독)로 만들고, 이 화면은 그 답을 흘려 받는다.
// 흘러오는 답은 입력창이 아니라 대화 목록에 그린다(onLive). 입력창은 입력만 맡는다.

type Model = { slug: string; name: string };
type WebAi = { allowed: boolean; chosen: boolean; /** 연결 앱이 켜져 있어도 달그락 AI가 답하기로 골랐다 */ first?: boolean; balanceUsd: number; balanceKrw: number; usdKrw?: number; mock: boolean; estimate?: Record<import("../lib/turn-cost").TurnCostKind, import("../lib/turn-cost").TurnEstimate>; approve?: { krw: number; minUsd: number } };
// path: 지금 말하면 누가 답하는가. helper(내 컴퓨터의 연결 앱) · server(웹 안의 AI, 잔액에서 빠짐) · own(내 AI를 연결해야 답함)
// coding: 연결 앱의 코딩 권한(on·off·ask = 아직 안 물음). 연결 앱이 알려 주지 않으면 null
type Status = { online: boolean; model: string | null; account: string | null; models?: Model[]; path?: "helper" | "server" | "own"; webAi?: WebAi | null; coding?: "on" | "off" | "ask" | null; /** 켜져 있는 연결 앱이 PDF를 받을 줄 아는가 */ helperDocs?: boolean; /** 일을 맡은 연결 앱(운영체제·칩)과, 켜져 있지만 기다리는 연결 앱 수 */ device?: string | null; standby?: number; /** 연결 앱의 버전과 최신 버전. 옛 버전이면 사진·링크를 못 본다 */ version?: string | null; helperLatest?: string; helperOutdated?: boolean; /** 연결 앱의 상태 한 가지(lib/helper-link.ts) */ link?: HelperLink; /** 여러 일을 함께 하는 연결 앱이면 뒤에서 함께 할 수 있는 수 */ lanes?: number; turns?: OpenTurn[]; behind?: BehindTurn[] } & Omit<HelperPlace, "online" | "coding" | "link">;
/** 아직 끝나지 않은, 사람이 건 말. 다른 기기나 새로 연 화면은 이것으로 답에 이어 붙는다 */
export type OpenTurn = { id: string; projectId: string | null; channel: string; askId: string | null; text: string; startedAt: number };
type RelayEvent = { type: "delta"; text: string } | { type: "status"; text: string; step?: StepMark; phase?: "think"; stage?: string; eta?: string } | { type: "done"; text: string } | { type: "error"; code: string; message: string } | { type: "usage"; usd: number; balanceUsd: number; stopped: string | null }
  | ({ type: "activity" } & HelperActivity) | { type: "approval"; state: string; kind: string; label: string; web?: boolean };
const APPROVAL_LABEL: Record<string, string> = { coding: "코딩 권한", command: "명령 실행", upload: "보드에 펌웨어 올리기", library: "Arduino 라이브러리 받기", device: "같은 네트워크의 기기에 설치·실행", network: "인터넷 연결", other: "사람 확인이 필요한 일" };
// 환율은 서버가 상태와 함께 준다(요금 화면과 같은 값). 받기 전에는 어림 기본값.
const krwAt = (rate: number) => (usd: number) => { const won = Math.round(usd * rate); return usd > 0 && won < 10 ? "10원 미만" : `약 ${won.toLocaleString("ko-KR")}원`; };
/** 달그락 AI 쪽 까닭(잔액·한도·자리)으로 멈춘 뒤에 연결 앱을 켰다: 이제 그 까닭은 사라졌고, 내 AI가 이어서 답한다 */
const OWN_NOW = { line: `연결 앱 켜짐 · ${OWN_PLAN_LINE}`, action: "다시 보내기", to: "retry" } as const;
/** 대화가 멈춘 까닭 한 줄과 할 일 하나. 긴 안내는 그 화면(요금, AI 연결)에 있다 */
const STOPPED: Record<string, { line: string; action: string; to: "plan" | "connect" | "retry" }> = {
  credit_exhausted: { line: "잔액 없음", action: "요금 보기", to: "plan" },
  // 잔액이 남아 있지만 이번 답(또는 설계 받기)을 시작하기에는 모자란다. 모델을 부르지 않았고 비용도 없다
  credit_short: { line: "잔액 부족", action: "요금 보기", to: "plan" },
  user_limit: { line: "한도 도달", action: "한도 올리기", to: "plan" },
  // 운영자 전체 상한에 닿았다: 왜 못 하는지와 언제 다시 되는지를 그 줄에 적는다
  spend_cap: { line: "오늘 분량 끝 · 내일 오전 9시에 열려요", action: "내 AI 연결", to: "connect" },
  // 다른 사람의 답을 만드는 중이라 잠깐 자리가 없다: 화면이 알아서 다시 보낸다
  spend_wait: { line: "자리 나는 중 · 곧 다시 보내요", action: "지금 다시", to: "retry" },
  web_ai_unavailable: { line: "달그락 AI 꺼짐", action: "내 AI 연결", to: "connect" }
};
// 한 번 말을 거는 일(보내고 → 답을 받기)에 붙는 id. 다시 보내기는 같은 id를 그대로 쓰므로,
// 화면은 먼저 그린 실패한 턴을 지우고 새 결과로 갈아 끼운다. 같은 말이 두 줄로 남지 않는다.
// waiting: 연결 앱 창에서 사람의 확인을 기다리는 일(없으면 null). lastAt·startedAt: 마지막 소식과 시작 시각(이 기기의 시계)
// progress: 이번 답에서 한 일의 목록과 지금 단계(lib/turn-progress.ts). 실제로 온 사건으로만 채운다
export type HelperLive = { turnId: string; user: string; text: string; step: string; waiting?: string | null; lastAt?: number; startedAt?: number; progress?: TurnProgress; /** 물은 말의 id. 답은 그 말 바로 아래에 그린다 */ askId?: string | null; projectId?: string | null; /** 이 화면이 보낸 말이 아니라, 돌고 있던 턴에 이어 붙었다 */ joined?: boolean };
// work: 연결 앱이 이 턴에 내 컴퓨터에서 한 일(명령 원문 포함). 기록에는 요약만 남으므로 이 화면에서만 들고 있는다
export type HelperTurn = { turnId: string; user: string; assistant: string | null; error: string | null; hadProject: boolean; /** 이 턴을 보낸 때(브라우저 시계, ms) */ startedAt?: number; work?: { jobId: string; activity: HelperActivity } | null; /** 이 턴에 한 일(화면의 진행 목록 그대로). 답 아래에 접어 둔다 */ steps?: TurnStep[] };
/** 보냈지만 아직 기록에 적히지 않은 말 */
export type Saying = { projectId: string; channel: string; text: string; button?: boolean; photos: Array<{ name: string; dataUrl: string }> };
/** 실패한 말과 까닭 한 줄 */
export type AskFailed = { text: string; line: string; again: boolean };
let turnSeq = 0;
const newTurnId = () => `turn-${Date.now().toString(36)}-${++turnSeq}`;
const USAGE_URL = "https://chatgpt.com/settings/usage";
export const HELPER_REPO_URL = "https://github.com/1dyne/dalgrak-helper";
export const HELPER_COMMAND = "npx github:1dyne/dalgrak-helper";
/** 스스로 새 버전으로 바뀌는 연결 앱인가 (0.7.0부터). ZIP이나 npx로 켠 것은 스스로 바꾸지 않는다 */
const selfUpdating = (status: Status) => !!status.version && canStartFromWeb(status.version) && status.computer?.installed !== false;
const MODEL_KEY = "forge-helper-model";
type Photo = { name: string; dataUrl: string };
const CLAUDE_INSTALL = "npm install -g @anthropic-ai/claude-code";
const CLAUDE_LOGIN = "claude";
/** 보내지 못한 말. 다시 보내기를 누르면 그대로 다시 보낸다 */
type Failed = { /** 실시간 대화에서 한 말 */ live?: boolean; /** 음성으로 한 말 */ voice?: boolean; /** 화면의 단추가 대신 보낸 말이다(다시 보낼 때도 사람의 말풍선이 아니라 '누른 것 한 줄'로 남는다) */ button?: boolean; /** 자리가 없어 못 보냈을 때: 앞에 도는 턴 수와 다시 보낸 횟수 */ ahead?: number; tries?: number; turnId: string; message: string; usage: boolean; code: string; text: string; photos: Photo[]; files?: TextFile[]; docs?: DocFile[]; instruction?: boolean; /** 화면의 단추가 대신 물은 것(막혔어요 등)이 거절됐다. 물은 글은 입력창에 남겨 둔다 */ asked?: boolean; /** 쓴 글이 입력창에 그대로 있다. 연결 앱까지 갔다가 실패한 말은 입력창에서 지워졌으므로 아니다 */ kept?: boolean };

// 휴대폰 사진은 몇 MB씩 된다. 긴 변을 1,568px로 줄여(Claude가 줄이지 않고 그대로 보는 크기) JPEG로 바꿔 보낸다.
/** 대화에 남길 작은 사진(긴 변 360px). 원본은 달그락이 보는 데만 쓰고 저장하지 않는다 */
async function thumb(photo: { name: string; dataUrl: string }): Promise<{ name: string; dataUrl: string } | null> {
  try {
    const img = new Image(); img.src = photo.dataUrl; await img.decode();
    const scale = Math.min(1, 360 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas"); canvas.width = Math.max(1, Math.round(img.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d"); if (!ctx) return null;
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    const dataUrl = canvas.toDataURL("image/jpeg", 0.72);
    return dataUrl.length <= 90_000 ? { name: photo.name.slice(0, 120), dataUrl } : null;
  } catch { return null; }
}
async function shrink(file: File): Promise<Photo> {
  const url = URL.createObjectURL(file);
  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => { const el = new Image(); el.onload = () => resolve(el); el.onerror = () => reject(new Error("사진을 읽지 못했어요.")); el.src = url; });
    const scale = Math.min(1, 1568 / Math.max(img.naturalWidth, img.naturalHeight));
    const canvas = document.createElement("canvas");
    canvas.width = Math.max(1, Math.round(img.naturalWidth * scale)); canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
    const ctx = canvas.getContext("2d"); if (!ctx) throw new Error("사진을 읽지 못했어요.");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
    return { name: file.name.slice(0, 120) || "사진", dataUrl: canvas.toDataURL("image/jpeg", 0.85) };
  } finally { URL.revokeObjectURL(url); }
}

const VOICE_WORD = { off: "", listen: "듣는 중", wait: "생각 중", away: "알아보는 중", speak: "말하는 중" } as const;
const MicIcon = ({ off = false }: { off?: boolean }) => <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" /><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0M12 18v3" />{off && <path d="M4 4l16 16" />}</svg>;

function CopyRow({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <span className="copy-row"><code>{text}</code><button type="button" className="copy-button" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}>{done ? "복사됨" : "복사"}</button></span>;
}

export default function HelperComposer({ project, channel, speaker, placeholder, suggestion, onProject, onLive, onSaying, onTurnEnd, offlineOk = false, send = null, onConnect, onPlan, onPath, onActive, onCost, onJo, draft = null, costNote = null, compact = false, onBehind = null, onFailed }: {
  /** 말을 보내지 못했거나 답을 못 받았다(다시 보내는 중이면 again). 풀리면 null */
  onFailed?: (failed: AskFailed | null) => void;
  /** '펌웨어 작업 중' 줄을 누르면 그 달그락의 채팅을 연다. 휴대폰에서 프로젝트 목록을 열지 않고도 보는 길 */
  onBehind?: (() => void) | null;
  /** 휴대폰: 입력창 아래의 연결·권한 안내를 한 줄로 접는다 */
  compact?: boolean;
  /** 보내기 전에 보이는 한 줄: 이 답이 무거운 턴일 때의 예상 비용과 시간(첫 질문에 답하면 분석이 이어진다) */
  costNote?: string | null;
  /** 입력칸에 미리 적어 둘 말(보내지는 않는다). id가 바뀔 때마다 한 번 적는다 */
  draft?: { id: string; text: string } | null;
  /** 지금 누가 답하는지(연결 앱·웹 안의 AI·내 AI)를 바깥에 알린다 */
  onPath?: (path: "helper" | "server" | "own") => void;
  /** 대장이 답할 수 없을 때 조(까치 조수)에게 묻는 길. 물은 글을 넘긴다 */
  onJo?: (question: string) => void;
  /** 누가 답하는지와 잔액·예상 비용(무거운 단추 위의 한 줄이 쓴다. lib/turn-cost.ts) */
  onCost?: (status: import("../lib/turn-cost").CostStatus) => void;
  /** 서버가 알고 있는, 지금 답하고 있는 턴들(다른 대장간·자동 진행 포함). 어느 달그락이 실제로 일하는지 그리는 데 쓴다 */
  onActive?: (turns: Array<{ projectId: string | null; channel: string }>, more: { turns: OpenTurn[]; behind: BehindTurn[]; lanes: number }) => void;
  /** 화면의 버튼이 대신 보내는 말 (예: 조립 설명서). id가 바뀔 때 한 번 보낸다 */
  send?: { id: string; text: string; instruction?: boolean; /** 함께 보낼 사진 (막혔어요에 붙인 사진) */ images?: Array<{ name: string; dataUrl: string }>; /** 실시간 대화에서 말로 물은 것: 소리로 들을 답을 부탁한다 */ live?: boolean; /** 사람이 조사 카드의 '조사하기'를 눌렀다 */ research?: boolean; /** 다시 응답 받기: 기록에 있는 마지막 내 말로 답을 다시 받는다 */ regenerate?: boolean } | null;
  /** 잔액이 모자랄 때 "내 AI 연결하는 방법 보기"를 누르면 연다 */
  onConnect?: () => void;
  /** 잔액·한도에 닿았을 때 요금 화면을 연다 */
  onPlan?: () => void;
  /** 연결 앱이 꺼져 있어도 입력칸을 연다 */
  offlineOk?: boolean;
  /** 지금 이 방에서 답하는 달그락의 이름 (예: 대장 달그락) */
  speaker: string;
  project: LocalProject | null;
  channel: string;
  placeholder: string;
  /** 다음에 할 법한 말. 입력창이 비어 있을 때 흐린 글자로 보이고, 입력창을 한 번 누르면 그대로 채워진다 */
  suggestion?: string | null;
  /** 내가 보낸 말이 기록된 프로젝트를 바로 반영한다 */
  onProject: (project: LocalProject) => void;
  /** 답이 흘러오는 동안의 모습. 끝나면 null */
  onLive: (live: HelperLive | null) => void;
  /** 방금 보냈고 서버가 아직 적기 전인 말. 보내자마자 대화에 보이게 한다. 적혔거나 못 보냈으면 null */
  onSaying?: (saying: Saying | null) => void;
  /** 한 턴이 끝났다. 프로젝트 목록을 다시 읽고, 프로젝트가 없던 대화는 화면에 남긴다 */
  onTurnEnd: (turn: HelperTurn) => Promise<void> | void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [text, setText] = useState("");
  useEffect(() => { if (draft) setText(draft.text); }, [draft?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  // 거절된 말(잔액 부족 등)은 초안으로 남긴다. 화면을 다시 열어도 입력창에 그대로 있다. 보내지면 지운다.
  const draftKey = `forge-draft-${project?.id ?? "new"}-${channel}`;
  useEffect(() => { try { const kept = window.localStorage.getItem(draftKey); if (kept) setText((now) => now || kept); } catch { /* 저장소를 못 쓰면 초안 없이 간다 */ } }, [draftKey]);
  const keepDraft = (value: string | null) => { try { if (value) window.localStorage.setItem(draftKey, value); else window.localStorage.removeItem(draftKey); } catch { /* 무시 */ } };
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; usage: boolean } | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);
  useEffect(() => { onFailed?.(failed ? { text: failed.text, line: STOPPED[failed.code]?.line ?? failed.message, again: failed.code === "spend_wait" && (failed.tries ?? 0) < 8 } : null); }, [failed]); // eslint-disable-line react-hooks/exhaustive-deps
  const [terminal, setTerminal] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [files, setFiles] = useState<TextFile[]>([]);
  const [docs, setDocs] = useState<DocFile[]>([]);
  const [menu, setMenu] = useState(false);
  const [pick, setPick] = useState(0);
  const picker = useRef<HTMLInputElement>(null);
  const [model, setModel] = useState<string | null>(null);
  const alive = useRef(true);
  const box = useRef<HTMLTextAreaElement>(null);
  const refresh = useRef<() => Promise<unknown>>(async () => {});
  /** 이 화면이 이미 따라갔거나 따라가는 턴. 상태가 조금 늦게 와도 끝난 답을 다시 그리지 않는다 */
  const followed = useRef(new Set<string>());
  const sendingNow = useRef(false);
  // 웹 안의 AI가 답한 마지막 턴의 비용 (입력창 아래에 작게)
  // 음성: 받아쓰기(마이크)와 음성 대화. 듣고 읽는 일은 lib/voice-talk.ts, 답은 늘 하던 길로 받는다
  const [sentAt, setSentAt] = useState(0);
  const beforeDictation = useRef("");
  const voice = useVoice({ heard: (said) => setSpokenLine((line) => [...line, said]), draft: (said) => setText([beforeDictation.current, said].filter(Boolean).join(" ")) });
  const dictating = voice.view.mode === "dictate", talking = voice.view.mode === "talk";
  // 휴대폰: 누르는 순간 입력창이 초점을 받아 늘어나면 단추가 손가락 밑에서 비켜나 눌리지 않는다
  const still = (e: { preventDefault: () => void }) => e.preventDefault();
  const dictate = () => { if (dictating) { voice.talk.current?.stop(); box.current?.focus(); } else { beforeDictation.current = text.trim(); voice.talk.current?.start("dictate"); } };
  const [spent, setSpent] = useState<{ usd: number; balanceUsd: number } | null>(null);

  useEffect(() => {
    alive.current = true;
    try { setModel(localStorage.getItem(MODEL_KEY)); } catch { /* 저장소 없이도 된다 */ }
    let timer: ReturnType<typeof setTimeout>;
    const read = () => fetch("/api/helper/status", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((s) => { if (alive.current && s) { setStatus(s); if (s.path) onPath?.(s.path); onCost?.({ path: s.path, webAi: s.webAi }); if (Array.isArray(s.active)) onActive?.(s.active, { turns: s.turns ?? [], behind: s.behind ?? [], lanes: s.lanes ?? 0 }); } }).catch(() => {});
    refresh.current = read;
    const check = () => read().finally(() => { if (alive.current) timer = setTimeout(check, document.hidden ? 20_000 : 8_000); });
    void check();
    // 켜기·컴퓨터 고르기처럼 방금 바뀐 것은 다음 차례를 기다리지 않고 바로 다시 읽는다
    const changed = () => void read();
    window.addEventListener(HELPER_CHANGED_EVENT, changed);
    return () => { alive.current = false; clearTimeout(timer); window.removeEventListener(HELPER_CHANGED_EVENT, changed); };
  }, []);

  // 화면의 다른 곳에서 넘긴 그림(필기 쪽 등)을 사진 첨부로 받는다. 직접 고른 사진과 같은 규칙(lib/photo-rules.ts)을 쓴다.
  const photoCount = useRef(0);
  photoCount.current = photos.length;
  useEffect(() => {
    const on = (event: Event) => {
      const detail = (event as CustomEvent<AttachPhotoDetail>).detail;
      if (!detail?.dataUrl) return;
      detail.accept?.();
      const checked = checkPhotos([{ name: detail.name, dataUrl: detail.dataUrl }]);
      const rejected: RejectedPhoto[] = [...checked.rejected];
      if (checked.ok.length && photoCount.current >= MAX_PHOTOS) rejected.push({ name: detail.name, problem: "count" });
      else if (checked.ok.length) setPhotos((before) => [...before, ...checked.ok].slice(0, MAX_PHOTOS));
      if (rejected.length) setError({ message: photoProblemText(rejected).replaceAll("\n", " "), usage: false });
    };
    window.addEventListener(ATTACH_PHOTO_EVENT, on);
    return () => window.removeEventListener(ATTACH_PHOTO_EVENT, on);
  }, []);

  // 입력창은 쓴 만큼만 자란다. 사람이 높이를 끌어 맞출 일이 없게.
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    el.style.height = "auto";
    el.style.height = `${Math.min(el.scrollHeight, Math.round(window.innerHeight * 0.4))}px`;
  }, [text, status?.online]);

  const models = status?.models ?? [];
  const chosen = models.find((m) => m.slug === model)?.slug ?? status?.model ?? null;
  const pickModel = (slug: string) => { setModel(slug); try { localStorage.setItem(MODEL_KEY, slug); } catch { /* 이번 화면에서만 기억 */ } };

  // 붙이지 못한 사진은 말없이 빼지 않는다: 어느 파일이 왜 안 되는지 알리고, 되는 사진은 그대로 붙인다.
  async function addPhotos(files: FileList | File[] | null) {
    const list = [...(files ?? [])];
    if (!list.length) return;
    const plan = planPhotos(list, { room: Math.max(0, MAX_PHOTOS - photos.length) });
    const rejected: RejectedPhoto[] = [...plan.rejected];
    const made: Photo[] = [];
    for (const index of plan.take) {
      const name = list[index].name.slice(0, 120) || "사진";
      try {
        const photo = await shrink(list[index]);
        if (photo.dataUrl.length > MAX_PHOTO_CHARS) rejected.push({ name, problem: "size" }); else made.push(photo);
      } catch { rejected.push({ name, problem: "unreadable" }); }
    }
    if (made.length) setPhotos((before) => [...before, ...made].slice(0, MAX_PHOTOS));
    if (rejected.length) setError({ message: photoProblemText(rejected).replaceAll("\n", " "), usage: false });
  }

  // ＋로 고르거나 끌어다 놓은 파일을 종류별로 보낸다(lib/attach-rules.ts): 사진은 사진으로, 글 파일은 내용을 글로, PDF는 문서로, 외형 파일은 작업대의 '외형 파일'로.
  // 못 받는 파일은 말없이 빼지 않고 왜 안 되는지 알린다.
  async function addFiles(input: FileList | File[] | null) {
    const list = [...(input ?? [])];
    if (!list.length) return;
    const pictures: File[] = [], texts: TextFile[] = [], papers: DocFile[] = [], rejected: RejectedFile[] = [], notes: string[] = [];
    for (const file of list) {
      const name = file.name.slice(0, 120) || "파일";
      const kind = fileKind(file.name, file.type);
      try {
        if (kind === "image") pictures.push(file);
        else if (kind === "text") texts.push({ name, text: await file.text() });
        else if (kind === "pdf") {
          if (status?.path !== "server" && !(status?.online && status.helperDocs)) rejected.push({ name, problem: "pdf_path" });
          else if (file.size * 1.37 > MAX_DOC_CHARS) rejected.push({ name, problem: "pdf_size" });
          else papers.push({ name, dataUrl: await new Promise<string>((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).replace(/^data:[^;,]*/, "data:application/pdf")); r.onerror = () => no(r.error); r.readAsDataURL(file); }) });
        } else if (kind === "shape") {
          if (!project) rejected.push({ name, problem: "shape_no_project" });
          else {
            const response = await fetch(`/api/projects/${project.id}/uploads?name=${encodeURIComponent(file.name)}`, { method: "POST", headers: { "content-type": "application/octet-stream" }, body: file });
            const body = await response.json().catch(() => ({}));
            if (!response.ok) notes.push(`${name}: ${body.error ?? "올리지 못했어요."}`);
            else { if (body.project) onProject(body.project); window.dispatchEvent(new CustomEvent(COMMAND_EVENT, { detail: { run: "uploads" } })); notes.push(`${name}은 작업대의 '외형 파일'에 올렸어요.`); }
          }
        } else rejected.push({ name, problem: "unreadable" });
      } catch { rejected.push({ name, problem: "binary" }); }
    }
    if (pictures.length) await addPhotos(pictures);
    const t = checkTextFiles([...files, ...texts]);
    const d = checkDocs([...docs, ...papers]);
    setFiles(t.ok); setDocs(d.ok);
    rejected.push(...t.rejected, ...d.rejected);
    const message = [...notes, rejected.length ? fileProblemText(rejected).replaceAll("\n", " ") : ""].filter(Boolean).join(" ");
    if (message) setError({ message, usage: false });
  }

  // '/'로 시작하면 명령어를 고른다. 화면을 여는 명령은 바로 하고, 나머지는 문장을 채워 준다(보내는 것은 사람이 한다).
  const commands = text.startsWith("/") && !/\s/.test(text) ? matchCommands(text, !!project) : [];
  function runCommand(command: ComposerCommand) {
    setMenu(false); setPick(0);
    if (command.run === "file") { setText(""); picker.current?.click(); return; }
    if (command.run) { setText(""); window.dispatchEvent(new CustomEvent(COMMAND_EVENT, { detail: { run: command.run } })); return; }
    setText(command.fill ?? "");
    requestAnimationFrame(() => { const el = box.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  }

  async function follow(jobId: string, turnId: string, user: string, startedAt: number, where: Pick<HelperLive, "askId" | "projectId" | "joined"> = {}): Promise<{ text: string; activity: HelperActivity | null; steps: TurnStep[] }> {
    let from = 0;
    let shown = "";
    let step = ""; let activity: HelperActivity | null = null;
    // 사람 확인을 기다리는 중인가. 연결 앱이 approval 사건을 보내면 그것을 따르고, 보내지 않는 연결 앱은 진행 글로 알아본다.
    let waiting: string | null = null; let waitingFrom: "event" | "status" | null = null;
    let lastAt = Date.now();
    let progress = emptyProgress("wait");
    const show = () => { onLive({ turnId, user, text: shown, step, waiting, lastAt, startedAt, progress, ...where }); voice.talk.current?.feed(turnId, shown, progress.steps.some((s) => s.state === "run") ? step || "일" : ""); };
    followed.current.add(jobId);
    show();
    for (let misses = 0; alive.current;) {
      const response = await fetch(`/api/helper/jobs/${jobId}?from=${from}${progress.phase === "wait" ? "&untaken=1" : ""}`, { cache: "no-store" }).catch(() => null);
      if (!response?.ok) { if (++misses > 5 || response?.status === 404) throw new Error("답변을 이어 받지 못했어요. 화면을 새로고침해 기록을 확인해주세요."); await new Promise((r) => setTimeout(r, 1500)); continue; }
      misses = 0;
      const body = await response.json() as { events: RelayEvent[]; next: number; finished: boolean; taken?: boolean; lastEventAt?: number; now?: number };
      from = body.next;
      if (body.taken && progress.phase === "wait") { progress = { ...progress, phase: "taken" }; show(); }
      // 마지막 소식 시각은 서버 시계끼리 뺀 값으로 맞춘다(이 기기의 시계가 틀려도 된다).
      if (typeof body.lastEventAt === "number" && typeof body.now === "number") lastAt = Date.now() - Math.max(0, body.now - body.lastEventAt);
      for (const event of body.events) {
        if (event.type === "delta") { shown += event.text; step = ""; progress = reduceProgress(progress, { type: "delta" }); if (waitingFrom === "status") { waiting = null; waitingFrom = null; } show(); }
        else if (event.type === "status") {
          step = event.text;
          progress = reduceProgress(progress, event);
          if (/^컴퓨터의 연결 앱 창에서/.test(event.text)) { if (waitingFrom !== "event") { waiting = event.text.replace(/^컴퓨터의 연결 앱 창에서\s*(확인해 주세요:\s*)?/, ""); waitingFrom = "status"; } }
          else if (waitingFrom === "status") { waiting = null; waitingFrom = null; }
          show();
        }
        else if (event.type === "approval") {
          if (event.state === "waiting" && event.web) { waiting = null; waitingFrom = "event"; step = "허락을 기다리는 중"; voice.talk.current?.tell("화면에서 허락해 주세요."); } // 단추는 HelperAsks가 띄운다
          else if (event.state === "waiting") { waiting = `${APPROVAL_LABEL[event.kind] ?? APPROVAL_LABEL.other}${event.label ? ` · ${event.label}` : ""}`; waitingFrom = "event"; voice.talk.current?.tell("컴퓨터의 연결 앱 창에서 확인해 주세요."); }
          else { waiting = null; waitingFrom = null; if (event.kind === "coding" && (event.state === "allowed" || event.state === "denied")) setStatus((s) => s ? { ...s, coding: event.state === "allowed" ? "on" : "off" } : s); }
          show();
        }
        else if (event.type === "activity") activity = { commands: event.commands, ops: event.ops, denied: event.denied, files: event.files, removed: event.removed };
        else if (event.type === "usage") { setSpent({ usd: event.usd, balanceUsd: event.balanceUsd }); setStatus((s) => { if (!s?.webAi) return s; const next = { ...s, webAi: { ...s.webAi, balanceUsd: event.balanceUsd, balanceKrw: Math.round(event.balanceUsd * (s.webAi.usdKrw ?? 1400)) } }; queueMicrotask(() => onCost?.({ path: next.path, webAi: next.webAi })); return next; }); }
        else if (event.type === "error") throw Object.assign(new Error(event.message), { code: event.code, partial: shown });
        else if (event.type === "done") { voice.talk.current?.finishTurn(turnId, shown || event.text); return { text: event.text || shown, activity, steps: finishedSteps(reduceProgress(progress, { type: "done" })) }; }
      }
      if (body.finished) { voice.talk.current?.finishTurn(turnId, shown); return { text: shown, activity, steps: finishedSteps(reduceProgress(progress, { type: "done" })) }; }
    }
    return { text: shown, activity, steps: finishedSteps(progress) };
  }

  // 맡긴 일이 끝났다는 줄이 대화에 생기면 '작업 중' 표시도 바로 새로 읽는다(다음 8초를 기다리지 않는다)
  const ended = project?.messages?.filter((m) => m.outcome).length ?? 0;
  useEffect(() => { if (ended) void refresh.current(); }, [ended]);
  const canQueue = !!project && !!status?.online && status.path !== "server";
  const locked = busy && !canQueue;
  const retryTimer = useRef<number | undefined>(undefined);
  async function submit(e: FormEvent | null, again: Failed | null = null, starter: { text: string; instruction?: boolean; regenerate?: boolean; research?: boolean; voice?: boolean; live?: boolean; images?: Array<{ name: string; dataUrl: string }> } | null = null) {
    e?.preventDefault();
    const message = starter ? starter.text : again ? again.text : text.trim() || (photos.length ? "이 사진을 봐주세요." : files.length || docs.length ? "이 파일을 봐주세요." : "");
    // 대장이 답하는 중에도 말할 수 있다(연결 앱). 말은 바로 대화에 적히고, 앞의 답 다음에 이어서 답한다.
    const line = busy;
    if (!message || (line && (!canQueue || !!again)) || sendingNow.current) return;
    const sending = starter ? (starter.images ?? []) as typeof photos : again ? again.photos : photos;
    const sendFiles = starter ? [] : again ? again.files ?? [] : files;
    const sendDocs = starter ? [] : again ? again.docs ?? [] : docs;
    const spoken = !!(starter?.voice || again?.voice), live = !!(starter?.live || again?.live);
    const pressed = (!!starter && !starter.regenerate && !starter.voice) || !!again?.button;
    const instruction = starter?.instruction ?? again?.instruction ?? false;
    const tooBig = attachTotalProblem([...sending, ...sendDocs]);
    if (tooBig) { setError({ message: tooBig, usage: false }); return; }
    const turnId = again ? again.turnId : newTurnId();
    setFailed(null);
    const hadProject = !!project;
    if (compact) box.current?.blur(); // 휴대폰: 보내면 키보드를 내려 답이 보이게
    if (!line) setBusy(true);
    setError(null); sendingNow.current = true;
    const startedAt = Date.now();
    // 보낸 말은 서버의 대답을 기다리지 않고 바로 대화에 그린다. 이미 기록에 있는 말(다시 보내기, 다시 응답 받기)은 또 그리지 않는다.
    const typed = !again && !starter;
    const written = !!starter?.regenerate || !!again && !!project?.messages.filter((m) => (m.channel ?? "main") === channel).slice(-4).some((m) => m.role === "user" && m.text.startsWith(message));
    if (project && !written) onSaying?.({ projectId: project.id, channel, text: message, photos: sending, ...(pressed ? { button: true } : {}) });
    if (typed && dictating) voice.talk.current?.stop();
    if (typed) { setText(""); setPhotos([]); setFiles([]); setDocs([]); }
    // 보내지 못했으면 입력창에 되돌린다(그사이 새로 쓴 글이 있으면 그 글을 지우지 않는다)
    const giveBack = () => { if (!typed) return; setText((now) => now || text); setPhotos((now) => now.length ? now : photos); setFiles((now) => now.length ? now : files); setDocs((now) => now.length ? now : docs); };
    if (!line) onLive({ projectId: project?.id ?? null, turnId, user: message, text: "", step: `${speaker}에게 전하는 중`, lastAt: startedAt, startedAt, progress: emptyProgress("send") });
    try {
      const thumbs = (await Promise.all(sending.map(thumb))).filter((t): t is { name: string; dataUrl: string } => !!t);
      const response = await fetch("/api/helper/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: project?.id ?? null, text: message, channel, ...(pressed ? { button: true } : {}), ...(chosen ? { model: chosen } : {}), ...(sending.length ? { images: sending, thumbs } : {}), ...(sendFiles.length ? { files: sendFiles } : {}), ...(sendDocs.length ? { docs: sendDocs } : {}), ...(again ? { retry: true } : {}), ...(instruction ? { instruction: true } : {}), ...(starter?.regenerate ? { regenerate: true } : {}), ...(starter?.research ? { research: true } : {}), ...(spoken || live ? { voice: true } : {}), ...(live ? { live: true } : {}) }) });
      if (response.status === 401) { giveBack(); if (typed && text.trim()) keepDraft(text); window.location.assign("/login"); return; }
      const body = await response.json();
      sendingNow.current = false;
      if (!response.ok) { if (body.code === "offline") setStatus((s) => ({ ...(s ?? { model: null, account: null }), online: false })); if (body.project) onProject(body.project); throw Object.assign(new Error(body.error ?? "보내지 못했어요."), { code: body.code ?? "", retryAfterSec: body.retryAfterSec, ahead: body.ahead }); }
      if (typed) keepDraft(null);
      onSaying?.(null);
      if (body.project) onProject(body.project);
      if (!body.jobId) return; // 서버가 바로 처리한 말 (AI 호출 없음)
      if (line) { void refresh.current(); return; } // 앞의 답이 끝나면 아래의 이어 붙기가 이 말의 답을 받는다
      const answer = await follow(body.jobId, turnId, message, startedAt, { askId: body.askId ?? null, projectId: project?.id ?? null });
      await onTurnEnd({ turnId, user: message, assistant: answer.text, error: null, hadProject, startedAt, work: answer.activity ? { jobId: body.jobId, activity: answer.activity } : null, steps: answer.steps });
    } catch (caught) {
      const code = (caught as { code?: string }).code ?? "";
      const message2 = caught instanceof Error ? caught.message : "답변을 받지 못했어요.";
      // 보내지 못한 말은 버리지 않는다. 전송 실패로 남기고 다시 보낼 수 있게 한다.
      const asked = !!starter && !instruction && !starter.regenerate && !starter.voice;
      voice.talk.current?.failTurn("답을 받지 못했어요. 화면을 봐 주세요.");
      const failedNow: Failed = { ...(live ? { live: true } : {}), ...(spoken ? { voice: true } : {}), ...(pressed ? { button: true } : {}), turnId, message: message2, usage: code.includes("usage"), code, text: message, photos: sending, files: sendFiles, docs: sendDocs, instruction, asked, kept: again ? !!again.kept : !starter, ...(code === "spend_wait" ? { ahead: (caught as { ahead?: number }).ahead ?? 0, tries: (again?.tries ?? 0) + 1 } : {}) };
      setFailed(failedNow);
      // 자리가 없어 못 보낸 말은 화면이 알아서 다시 보낸다(여덟 번까지). 사람이 다시 누르지 않아도 된다.
      if (code === "spend_wait" && (failedNow.tries ?? 0) < 8) {
        const wait = Math.max(15, Math.min(120, (caught as { retryAfterSec?: number }).retryAfterSec ?? 45)) * 1000;
        window.clearTimeout(retryTimer.current);
        retryTimer.current = window.setTimeout(() => { if (alive.current) void submit(null, failedNow); }, wait);
        return;
      }
      // 잔액·한도 때문에 시작하지 못한 말: 대화에 남기지 않고(서버도 적지 않았다) 입력창에 초안으로 둔다. 위의 한 줄이 까닭과 할 일을 말한다.
      // 단추가 대신 물은 것(막혔어요)도 버리지 않는다: 물은 글을 입력창에 넣어 둔다.
      // 단추가 대신 물은 것(막혔어요, 조립 가이드 등)은 입력창에 넣지 않는다: 사람이 쓰지 않은 글이 입력창에 남으면 실수로 보내게 된다. 위의 줄에서 '다시'로 보낸다.
      if (STOPPED[code]) { giveBack(); if (starter?.voice) { setText((now) => now || message); keepDraft(message); } if (!asked && !again && !starter && text.trim()) keepDraft(text); return; }
      if (!line) await onTurnEnd({ turnId, user: message, assistant: (caught as { partial?: string }).partial || null, error: message2, hadProject });
    } finally {
      sendingNow.current = false; onSaying?.(null); setSentAt((n) => n + 1);
      if (!line) { onLive(null); if (alive.current) { setBusy(false); void refresh.current(); } }
    }
  }

  // 음성으로 들은 말은 차례로 보낸다. 지금 보낼 수 없으면(앞의 말을 보내는 중, 웹 안의 AI가 답하는 중) 버리지 않고 기다렸다가 이어서 보낸다.
  const [spokenLine, setSpokenLine] = useState<string[]>([]);
  useEffect(() => {
    if (!spokenLine.length || locked || sendingNow.current) return;
    const said = spokenLine.join(" ").slice(0, 4000); setSpokenLine([]);
    const images = photos; if (images.length) setPhotos([]); // 붙여 둔 사진도 함께: "이거 맞아?"
    void submit(null, null, { text: said, voice: true, images });
  }, [spokenLine, locked, sentAt]); // eslint-disable-line react-hooks/exhaustive-deps
  // 다른 대장간이나 다른 달그락의 방으로 옮기면 음성을 끈다. 처음 말한 아이디어로 대장간이 생긴 것은 이어진다
  const voiceAt = useRef({ project: project?.id ?? null, channel });
  useEffect(() => { const was = voiceAt.current, now = { project: project?.id ?? null, channel }; voiceAt.current = now; if ((was.project && was.project !== now.project) || was.channel !== now.channel) { setSpokenLine([]); voice.talk.current?.stop(); } }, [project?.id, channel]); // eslint-disable-line react-hooks/exhaustive-deps

  // 이미 돌고 있는 턴에 이어 붙는다: 새로 고친 화면, 다른 기기, 답하는 중에 더 보낸 말.
  // 서버가 그 턴에서 지금까지 한 말과 하던 일을 처음부터 다시 주므로, 어느 화면에서 열어도 같은 것이 보인다.
  const joinable = busy ? null : (status?.turns ?? []).find((turn) => turn.projectId === (project?.id ?? null) && turn.channel === channel && !followed.current.has(turn.id)) ?? null;
  useEffect(() => {
    if (!joinable) return;
    const turn = joinable, turnId = newTurnId(), hadProject = !!project;
    followed.current.add(turn.id);
    setBusy(true);
    void (async () => {
      try {
        const answer = await follow(turn.id, turnId, turn.text, turn.startedAt, { askId: turn.askId, projectId: turn.projectId, joined: true });
        await onTurnEnd({ turnId, user: turn.text, assistant: answer.text, error: null, hadProject, startedAt: turn.startedAt, work: answer.activity ? { jobId: turn.id, activity: answer.activity } : null, steps: answer.steps });
      } catch (caught) {
        // 그때까지 한 말은 서버가 대화에 남긴다. 여기서는 까닭과 다시 보낼 길만 보인다.
        voice.talk.current?.failTurn("답을 받지 못했어요. 화면을 봐 주세요.");
        const message = caught instanceof Error ? caught.message : "답변을 받지 못했어요.", code = (caught as { code?: string }).code ?? "";
        if (code) setFailed({ turnId, message, usage: code.includes("usage"), code, text: turn.text, photos: [] });
        await onTurnEnd({ turnId, user: turn.text, assistant: (caught as { partial?: string }).partial || null, error: message, hadProject });
      } finally { onLive(null); if (alive.current) { setBusy(false); void refresh.current(); } }
    })();
  }, [joinable?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  // 누가 답할지 바꾼다: server = 연결 앱이 켜져 있어도 달그락 AI, mine = 그 전으로 돌아가기. 계정에 저장되므로 다음 말과 다른 기기에서도 같다.
  const [switching, setSwitching] = useState(false);
  async function switchPath(path: "server" | "mine"): Promise<boolean> {
    setSwitching(true); setError(null);
    try {
      const response = await fetch("/api/me/ai-path", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path }) });
      const body = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(body.error ?? "바꾸지 못했어요. 다시 눌러 주세요.");
      setStatus((s) => s ? { ...s, path: body.path, webAi: body.webAi } : s);
      if (body.path) onPath?.(body.path);
      onCost?.({ path: body.path, webAi: body.webAi });
      return true;
    } catch (caught) { setError({ message: caught instanceof Error ? caught.message : "바꾸지 못했어요. 다시 눌러 주세요.", usage: false }); return false; }
    finally { if (alive.current) setSwitching(false); }
  }
  // 내 AI가 답하지 못한 말을 달그락 AI로 다시 보낸다. 잔액이 드는 길이라 사람이 누를 때만 간다.
  async function takeOver(again: Failed) { if (!busy && !switching && await switchPath("server")) await submit(null, again); }

  // 화면의 버튼(조립 설명서 등)이 보낸 말. 같은 id는 한 번만 보낸다.
  const sentStarter = useRef<string | null>(null);
  useEffect(() => () => window.clearTimeout(retryTimer.current), []);
  const usable = !!status && (status.online || status.path === "server" || offlineOk);
  useEffect(() => {
    if (!send || !usable || (busy && (!canQueue || send.instruction || send.regenerate || send.research)) || sentStarter.current === send.id) return;
    sentStarter.current = send.id;
    void submit(null, null, send);
  }, [send?.id, usable, busy, canQueue]); // eslint-disable-line react-hooks/exhaustive-deps -- busy: 앞의 답이 끝나면 기다리던 단추의 말을 보낸다

  if (!status) return <div className="connector-composer" aria-busy="true"><p>…</p></div>;
  const krw = krwAt(status.webAi?.usdKrw ?? 1400);
  const why = failed?.code ? STOPPED[failed.code] : undefined, stopped = why && status.online && status.path !== "server" ? OWN_NOW : why;
  // 내 AI가 로그인·사용 한도 때문에 답하지 못했다: 달그락 AI로 받을 수 있다(운영자가 막은 계정이면 null)
  const loginOut = !!failed && isLoginFailure(failed.code);
  const takeOverCost = failed && (loginOut || failed.usage) && status.path !== "server" ? takeOverLine(status.webAi, turnKindFor(project, channel, failed.instruction)) : null;
  const stopAct = stopped ? (stopped.to === "retry" ? () => { if (failed) { window.clearTimeout(retryTimer.current); void submit(null, failed); } } : stopped.to === "plan" ? onPlan ?? onConnect : onConnect) : undefined;
  const fixSteps = <ol className="fix-steps">
    <li>내 컴퓨터에서 <button type="button" className="term-link" onClick={() => setTerminal(failed?.code === "claude_missing" ? CLAUDE_INSTALL : CLAUDE_LOGIN)}>터미널(윈도우는 명령 프롬프트)</button>을 새로 하나 열어요. 달그락 연결 앱이 켜져 있는 창은 그대로 두세요.</li>
    {failed?.code === "claude_missing" && <li>아래를 붙여넣고 Enter를 눌러 Claude Code를 설치해요.<CopyRow text={CLAUDE_INSTALL} /></li>}
    <li>아래를 붙여넣고 Enter를 눌러요. 로그인 안내가 나오면 브라우저에서 Claude 계정으로 로그인해요.<CopyRow text={CLAUDE_LOGIN} /></li>
    <li>“무엇을 도와드릴까요” 같은 입력 줄이 보이면 로그인된 거예요. 그 창은 닫아도 돼요. 여기로 돌아와 <b>다시 보내기</b>를 눌러요.</li>
  </ol>;
  // 대화할 AI가 꺼져 있을 때. 켜는 방법(내 AI 연결)은 설정 안에 있고, 여기서는 그리로 가는 길 하나만 둔다.
  if (!status.online && status.path !== "server" && !offlineOk) return <div className="connector-composer is-quiet">
    {/* 연결 앱을 붙여 둔 사람에게는 그 상태를 그대로 보인다: 다시 연결 중이면 기다리면 되고, 꺼졌으면 할 일 하나 */}
    {status.link && status.link !== "none"
      ? <HelperLinkChip link={status.link} name={status.computer?.name} version={status.computer?.version} onSetup={() => setTerminal(HELPER_COMMAND)} />
      : <><p>대장이 쉬는 중이에요.</p>{onConnect && <button type="button" className="retry" onClick={onConnect}>설정 열기</button>}</>}
    {terminal && <TerminalHelp command={terminal} onClose={() => setTerminal(null)} />}
  </div>;
  const needsLogin = status.online && status.link === "login";
  const hasExtras = status.online || (!!status.webAi?.first && status.link !== "none");
  const foldExtras = (extras: ReactNode) => !compact ? extras : hasExtras ? <details className="composer-more"><summary>{status.path === "server" ? "달그락 AI" : "내 AI"}</summary>{extras}</details> : null;
  return <>
    {/* 잔액·한도에 닿았을 때: 한 줄과 할 일 하나. 설명은 그 화면에 있다 */}
    {failed && stopped && <div role="alert" className="send-stopped"><b>{stopped.line}{stopped !== OWN_NOW && failed.code === "spend_wait" && (failed.ahead ?? 0) > 0 ? ` · 앞에 ${failed.ahead}건` : ""}<small>{stopped === OWN_NOW ? "" : failed.code === "credit_short" ? failed.message : failed.code === "credit_exhausted" || failed.code === "user_limit" ? "내 AI 연결은 컴퓨터에 앱을 깔고, Claude·ChatGPT 구독이 따로 있어야 해요." : ""}{failed.instruction || !failed.kept || failed.code === "spend_wait" ? "" : " 쓴 글은 입력창에 그대로 있어요."}</small></b>{!failed.kept && !failed.instruction && failed.code !== "spend_wait" && stopped !== OWN_NOW && <button type="button" data-call="ask-again" disabled={busy} onClick={() => void submit(null, failed)}>다시</button>}{failed.asked && onJo && <button type="button" data-call="ask-jo" onClick={() => { onJo(failed.text); }}>조에게 묻기</button>}{stopAct && <button type="button" className="strong" onClick={stopAct}>{stopped.action}</button>}<button type="button" className="icon-button" aria-label="닫기" onClick={() => setFailed(null)}><svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18" /></svg></button></div>}
    {failed && !stopped && <div role="alert" className="send-failed">
      <div className="send-failed-head"><b>{loginOut ? "로그인 필요" : failed.usage ? "사용 한도" : "전송 실패"}</b><span className="send-failed-text" title={failed.text}>{failed.text}</span><button type="button" className="retry" disabled={busy} onClick={() => void submit(null, failed)}>다시 보내기</button><button type="button" className="link-button" onClick={() => setFailed(null)}>지우기</button></div>
      <p className="send-failed-message">{failed.message} {failed.usage && !failed.code.startsWith("claude") && <a href={USAGE_URL} target="_blank" rel="noreferrer noopener">사용량 관리</a>}</p>
      {takeOverCost && <div className="take-over"><button type="button" className="strong" data-call="take-over" disabled={busy || switching || takeOverCost.short} onClick={() => void takeOver(failed)}>달그락 AI로 받기</button><small>{takeOverCost.line}</small>{takeOverCost.short && onPlan && <button type="button" className="link-button" onClick={onPlan}>요금 보기</button>}</div>}
      {failed.code === "claude_signed_out" ? <details className="fix-more"><summary>컴퓨터에서 로그인하는 법</summary>{fixSteps}</details> : failed.code === "claude_missing" && fixSteps}
      {failed.code === "offline" && <p className="helper-coding"><HelperLinkChip link={status.online ? "connected" : status.link ?? "off"} name={status.computer?.name} version={status.computer?.version} onSetup={() => setTerminal(HELPER_COMMAND)} /></p>}
    </div>}
    {terminal && <TerminalHelp command={terminal} onClose={() => setTerminal(null)} />}
    {error && <p role="alert" className="helper-live-error">{error.message} {error.usage && <a href={USAGE_URL} target="_blank" rel="noreferrer noopener">사용량 관리</a>} <button type="button" onClick={() => setError(null)}>닫기</button></p>}
    {costNote && !busy && <p className="composer-cost" data-cost-note>{costNote}</p>}
    {(() => { const label = behindLabel(status.behind ?? [], project?.id); if (!label) return null; const title = "달그락이 뒤에서 하는 일이에요. 그동안에도 대장과 이야기할 수 있어요."; return onBehind ? <button type="button" className="composer-cost behind-now" title={title} aria-label={`${label} · 채팅 보기`} onClick={onBehind}>{label}</button> : <p className="composer-cost behind-now" role="status" title={title}>{label}</p>; })()}
    <form className="composer helper-composer" onSubmit={submit} onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }} onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void addFiles(e.dataTransfer.files); } }}>
      {photos.length > 0 && <div className="photo-strip">{photos.map((photo, index) => <span key={index} className="photo-chip"><img src={photo.dataUrl} alt={photo.name} /><button type="button" aria-label={`${photo.name} 빼기`} onClick={() => setPhotos((before) => before.filter((_, i) => i !== index))}>×</button></span>)}</div>}
      {(files.length > 0 || docs.length > 0) && <div className="file-strip">{files.map((file, index) => <span key={`t${index}`} className="file-chip"><b>{file.name}</b><button type="button" aria-label={`${file.name} 빼기`} onClick={() => setFiles((before) => before.filter((_, i) => i !== index))}>×</button></span>)}{docs.map((doc, index) => <span key={`d${index}`} className="file-chip"><b>{doc.name}</b><button type="button" aria-label={`${doc.name} 빼기`} onClick={() => setDocs((before) => before.filter((_, i) => i !== index))}>×</button></span>)}</div>}
      {commands.length > 0 && <ul className="command-list" role="listbox" aria-label="명령어">{commands.map((command, index) => <li key={command.name} role="option" aria-selected={index === pick}><button type="button" className={index === pick ? "is-picked" : ""} onMouseDown={(e) => { e.preventDefault(); runCommand(command); }}><b>/{command.name}</b><span>{command.hint}</span></button></li>)}</ul>}
      {talking && <div className={`voice-bar is-${voice.view.muted ? "muted" : voice.view.state}`} data-voice={voice.view.muted ? "muted" : voice.view.state} onMouseDown={still}>
        <i className="voice-wave" aria-hidden="true"><b /><b /><b /><b /></i>
        <p><b role="status">{voice.view.muted ? "마이크 꺼짐" : VOICE_WORD[voice.view.state]}</b>{voice.view.heard && <span>{voice.view.heard}</span>}</p>
        {voice.view.state === "speak" && <button type="button" onClick={() => voice.talk.current?.interrupt()}>그만 듣기</button>}
        <button type="button" className="voice-mic" aria-label={voice.view.muted ? "마이크 켜기" : "마이크 끄기"} title={voice.view.muted ? "마이크 켜기" : "마이크 끄기"} aria-pressed={voice.view.muted} onClick={() => voice.talk.current?.mute()}><MicIcon off={voice.view.muted} /></button>
        <button type="button" className="voice-end" onClick={() => voice.talk.current?.stop()}>끝내기</button>
      </div>}
      {voice.view.error && <p role="alert" className="voice-error">{voice.view.error}</p>}
      <textarea ref={box} rows={1} value={text} aria-label={project ? "채팅 메시지" : "아이디어 입력"} placeholder={locked ? `${speaker}이 답하는 중이에요…` : suggestion ?? placeholder} onChange={(e) => { setText(e.target.value); setPick(0); }} onPaste={(e) => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); void addFiles(files); } }} onKeyDown={(e) => { if (commands.length) { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setPick((n) => (n + (e.key === "ArrowDown" ? 1 : commands.length - 1)) % commands.length); return; } if ((e.key === "Enter" && !e.nativeEvent.isComposing) || e.key === "Tab") { e.preventDefault(); runCommand(commands[Math.min(pick, commands.length - 1)]); return; } if (e.key === "Escape") { setText(""); return; } } if (e.key === "Tab" && !e.shiftKey && !text && suggestion && !busy) { e.preventDefault(); setText(suggestion); return; } if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !(typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches)) { e.preventDefault(); if (!locked) void submit(e); } }} readOnly={locked} aria-busy={busy} />
      <div className="composer-tools">
        <input ref={picker} type="file" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
        <span className="attach-wrap">
          <button type="button" className="attach" aria-label="파일·링크·명령어 더하기" aria-expanded={menu} title="파일·사진·링크·명령어" disabled={locked} onClick={() => setMenu((open) => !open)}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button>
          {menu && <span className="attach-menu" role="menu" onMouseLeave={() => setMenu(false)}>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); picker.current?.click(); }}><b>파일·사진 추가</b><span>사진, 글·코드·표, PDF, 외형 파일(STL·3MF·STEP·GLB·OBJ)</span></button>
            <button type="button" role="menuitem" onClick={() => runCommand({ name: "링크", hint: "", fill: "이 링크를 참고해 주세요: " })}><b>링크 가져오기</b><span>GitHub 저장소·이슈, 참고할 제품이나 글</span></button>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); setText("/"); box.current?.focus(); }}><b>명령어</b><span>입력창에 / 를 쳐도 돼요</span></button>
          </span>}
        </span>
        {status.path === "server"
          ? <span className="composer-hint web-ai-hint" title="쓴 만큼 잔액에서 빠져요.">{status.webAi?.mock ? "연습 모드" : `잔액 ${krw(status.webAi?.balanceUsd ?? 0)}`}{!status.webAi?.mock && (spent
            // 방금 받은 답의 값. 답이 없어 받지 않았으면 그렇게 말한다
            ? <> · {spent.usd > 0 ? `이번 답 ${krw(spent.usd)}` : "이번 답 비용 없음"}</>
            // 보내기 전: 답 한 번의 어림
            : status.webAi?.estimate?.turn ? <> · 답 한 번 약 {wonRange(status.webAi.estimate.turn.minKrw, status.webAi.estimate.turn.maxKrw)}</> : null)}</span>
          : (() => { const hint = providerHint(chosen); return <span className="composer-hint" title={hint.title}>{hint.text}{hint.provider === "chatgpt" && <> · <a href={USAGE_URL} target="_blank" rel="noreferrer noopener">사용량 관리</a></>}</span>; })()}
        {!status.online || status.path === "server" ? null : models.length > 1
          ? <select className="model-select" aria-label="모델 선택" value={chosen ?? ""} disabled={busy} onChange={(e) => pickModel(e.target.value)}>{providersIn(models).length > 1 ? providersIn(models).map((p) => <optgroup key={p} label={PROVIDER_LABEL[p]}>{models.filter((m) => providerOf(m.slug) === p).map((m) => <option key={m.slug} value={m.slug}>{m.name}</option>)}</optgroup>) : models.map((m) => <option key={m.slug} value={m.slug}>{m.name}</option>)}</select>
          : chosen && <span className="composer-hint">{chosen}</span>}
        {voice.canHear && !talking && <button type="button" className={`mic${dictating ? " is-on" : ""}`} aria-label={dictating ? "받아쓰기 끝내기" : "받아쓰기"} title="받아쓰기 · 말소리는 브라우저 회사의 서버에서 글로 바뀌어요" aria-pressed={dictating} disabled={locked && !dictating} onMouseDown={still} onClick={dictate}><MicIcon /></button>}
        {/* 입력창이 비어 있으면 보내기 자리에 음성 대화가 온다 */}
        {voice.canTalk && !talking && !dictating && !text.trim() && !photos.length && !files.length && !docs.length
          ? <button type="button" className="send talk" aria-label="음성 대화" title="음성 대화 · 말소리는 브라우저 회사의 서버에서 글로 바뀌어요" onMouseDown={still} onClick={() => voice.talk.current?.start("talk")}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" aria-hidden="true"><path d="M4 10v4M8 7v10M12 4v16M16 7v10M20 10v4" /></svg></button>
          : <button type="submit" className="send" aria-label="메시지 보내기" disabled={locked || (!text.trim() && !photos.length && !files.length && !docs.length)}><svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M12 19V5M6 11l6-6 6 6" /></svg></button>}
      </div>
      {/* 휴대폰: 연결·권한·다른 AI 안내는 한 줄로 접어 둔다. 사람이 할 일이 있는 것(로그인 필요, 다시 설치)은 접지 않는다 */}
      <TakeoverNote status={status} />
      {compact && needsLogin && !status.computer?.home && <p className="helper-coding"><HelperLinkChip link={status.link ?? "connected"} hideWhenNone /> <ComputerPick status={status} /></p>}
      <AiLogin status={status} onSetup={() => setTerminal(HELPER_COMMAND)} />
      {status.online && status.updated && <p className="helper-coding" role="status">연결 앱을 새 버전({status.updated.to})으로 바꿨어요.</p>}
      {/* 0.7.0부터는 연결 앱이 스스로 새 버전으로 바뀐다. 그 전 것만 사람이 다시 설치해야 한다 */}
      {status.online && status.helperOutdated && (selfUpdating(status)
        ? <p className="helper-coding" role="status">새 버전({status.helperLatest})으로 곧 바뀌어요.</p>
        : <p className="helper-outdated" role="status"><b>{(status.computers?.length ?? 0) > 1 && status.computer ? `${status.computer.name}의 ` : ""}연결 앱이 옛 버전이에요 ({status.version ?? "알 수 없음"} → {status.helperLatest}).</b> 한 번만 다시 설치하면 그 뒤로는 스스로 바꿔요. <button type="button" className="link-button" onClick={() => setTerminal(HELPER_COMMAND)}>다시 설치</button></p>)}
      {foldExtras(<>
        {(() => { const note = missingProviderNote(status.online && status.path !== "server", models, status.model); return note && status.computer?.ais ? <p className="helper-coding"><button type="button" className="helper-mini" onClick={() => setTerminal(HELPER_COMMAND)}>다른 AI도 연결</button></p> : note ? compact ? <p className="helper-coding">{note}</p> : <details className="helper-providers"><summary>{PROVIDER_LABEL[providersIn(models, status.model)[0]]}만 보여요 · 다른 AI도 쓰려면</summary><p>{note}</p></details> : null; })()}
        {status.online && !(compact && needsLogin) && <p className="helper-coding"><HelperLinkChip link={status.link ?? "connected"} hideWhenNone /> <ComputerPick status={status} />{status.version && <span title="그 컴퓨터에서 돌고 있는 연결 앱의 버전이에요."> {status.version}</span>}</p>}
        {/* 연결 앱이 있는데 사람이 달그락 AI를 골라 두었다: 돌아오는 단추 하나. 자동 진행은 내 AI로만 하므로 그동안 쉰다(lib/dispatcher.ts) */}
        {status.webAi?.first && status.link !== "none" && <p className="path-back"><span>달그락 AI가 답해요{project?.board?.auto?.on ? " · 자동 진행 쉼" : ""}</span><button type="button" data-call="path-back" disabled={busy || switching} onClick={() => void switchPath("mine")}>내 AI로 돌아가기</button></p>}
        {status.online && status.path !== "server" && project && <CodingSwitch status={status} onSetup={() => setTerminal(HELPER_COMMAND)} />}
      </>)}
    </form>
  </>;
}
