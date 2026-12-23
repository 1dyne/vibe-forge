"use client";
import { useEffect, useLayoutEffect, useRef, useState, type FormEvent } from "react";
import type { LocalProject } from "../lib/project-types";
import { checkPhotos, MAX_PHOTOS, MAX_PHOTO_CHARS, photoProblemText, planPhotos, type RejectedPhoto } from "../lib/photo-rules";
import { ATTACH_PHOTO_EVENT, type AttachPhotoDetail } from "./person-post";
import { attachTotalProblem, checkDocs, checkTextFiles, fileKind, fileProblemText, MAX_DOC_CHARS, type DocFile, type RejectedFile, type TextFile } from "../lib/attach-rules";
import { COMMAND_EVENT, matchCommands, type ComposerCommand } from "../lib/composer-commands";
import TerminalHelp from "./terminal-help";
import { missingProviderNote, PROVIDER_LABEL, providerHint, providerOf, providersIn } from "../lib/ai-providers";
import type { HelperActivity } from "../lib/helper-activity";
import { codingLine } from "./helper-work";
import { draftKey, readDraft, writeDraft } from "../lib/composer-draft";
import { emptyProgress, finishedSteps, reduceProgress, type StepMark, type TurnProgress, type TurnStep } from "../lib/turn-progress";

// 달그락 연결 앱(내 컴퓨터에서 도는 앱)가 켜져 있으면 여기서 바로 대화한다.
// 답은 연결 앱이 내 ChatGPT 요금제로, 또는 내 컴퓨터의 Claude Code(내 Claude 구독)로 만들고, 이 화면은 그 답을 흘려 받는다.
// 흘러오는 답은 입력창이 아니라 대화 목록에 그린다(onLive). 입력창은 입력만 맡는다.

type Model = { slug: string; name: string };
type WebAi = { allowed: boolean; chosen: boolean; balanceUsd: number; balanceKrw: number; mock: boolean; /** 잔액이 모자라 보낼 수 없다 */ exhausted?: boolean };
// path: 지금 말하면 누가 답하는가. helper(내 컴퓨터의 연결 앱) · server(웹 안의 AI, 잔액에서 빠짐) · own(내 AI를 연결해야 답함)
// coding: 연결 앱의 코딩 권한(on·off·ask = 아직 안 물음). 연결 앱이 알려 주지 않으면 null
type Status = { online: boolean; model: string | null; account: string | null; models?: Model[]; path?: "helper" | "server" | "own"; webAi?: WebAi | null; coding?: "on" | "off" | "ask" | null; /** 연결 앱이 이 계정에 마지막으로 로그인한 때. 없으면 아직 한 번도 켜지 않았다 */ linkedAt?: string | null; /** 켜져 있는 연결 앱이 PDF를 받을 줄 아는가 */ helperDocs?: boolean; /** 일을 맡은 연결 앱(운영체제·칩)과, 켜져 있지만 기다리는 연결 앱 수 */ device?: string | null; standby?: number; /** 연결 앱의 버전과 최신 버전. 옛 버전이면 사진·링크를 못 본다 */ version?: string | null; helperLatest?: string; helperOutdated?: boolean };
type RelayEvent = { type: "delta"; text: string } | { type: "status"; text: string; step?: StepMark; phase?: "think" } | { type: "done"; text: string } | { type: "error"; code: string; message: string } | { type: "usage"; usd: number; balanceUsd: number; stopped: string | null }
  | ({ type: "activity" } & HelperActivity) | { type: "approval"; state: string; kind: string; label: string };
const APPROVAL_LABEL: Record<string, string> = { coding: "코딩 권한", command: "명령 실행", upload: "보드에 펌웨어 올리기", library: "Arduino 라이브러리 받기", device: "같은 네트워크의 기기에 설치·실행", network: "인터넷 연결", other: "사람 확인이 필요한 일" };
const krw = (usd: number) => { const won = Math.round(usd * 1400); return usd > 0 && won < 10 ? "10원 미만" : `약 ${won.toLocaleString("ko-KR")}원`; };
// 한 번 말을 거는 일(보내고 → 답을 받기)에 붙는 id. 다시 보내기는 같은 id를 그대로 쓰므로,
// 화면은 먼저 그린 실패한 턴을 지우고 새 결과로 갈아 끼운다. 같은 말이 두 줄로 남지 않는다.
// waiting: 연결 앱 창에서 사람의 확인을 기다리는 일(없으면 null). lastAt·startedAt: 마지막 소식과 시작 시각(이 기기의 시계)
// progress: 이번 답에서 한 일의 목록과 지금 단계(lib/turn-progress.ts). 실제로 온 사건으로만 채운다
export type HelperLive = { turnId: string; user: string; text: string; step: string; waiting?: string | null; lastAt?: number; startedAt?: number; progress?: TurnProgress };
// work: 연결 앱이 이 턴에 내 컴퓨터에서 한 일(명령 원문 포함). 기록에는 요약만 남으므로 이 화면에서만 들고 있는다
export type HelperTurn = { turnId: string; user: string; assistant: string | null; error: string | null; hadProject: boolean; /** 이 턴을 보낸 때(브라우저 시계, ms) */ startedAt?: number; work?: { jobId: string; activity: HelperActivity } | null; /** 이 턴에 한 일(화면의 진행 목록 그대로). 답 아래에 접어 둔다 */ steps?: TurnStep[] };
let turnSeq = 0;
const newTurnId = () => `turn-${Date.now().toString(36)}-${++turnSeq}`;
const USAGE_URL = "https://chatgpt.com/settings/usage";
export const HELPER_REPO_URL = "https://github.com/1dyne/dalgrak-helper";
export const HELPER_COMMAND = "npx github:1dyne/dalgrak-helper";
const MODEL_KEY = "forge-helper-model";
type Photo = { name: string; dataUrl: string };
const CLAUDE_INSTALL = "npm install -g @anthropic-ai/claude-code";
const CLAUDE_LOGIN = "claude";
/** 보내지 못한 말. 다시 보내기를 누르면 그대로 다시 보낸다 */
type Failed = { turnId: string; message: string; usage: boolean; code: string; text: string; photos: Photo[]; files?: TextFile[]; docs?: DocFile[]; instruction?: boolean };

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

function CopyRow({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <span className="copy-row"><code>{text}</code><button type="button" className="copy-button" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}>{done ? "복사됨" : "복사"}</button></span>;
}

export default function HelperComposer({ project, channel, speaker, placeholder, suggestion, onProject, onLive, onTurnEnd, offlineOk = false, send = null, onConnect, onPath, onActive }: {
  /** 지금 누가 답하는지(연결 앱·웹 안의 AI·내 AI)를 바깥에 알린다 */
  onPath?: (path: "helper" | "server" | "own") => void;
  /** 서버가 알고 있는, 지금 답하고 있는 턴들(다른 대장간·자동 진행 포함). 어느 달그락이 실제로 일하는지 그리는 데 쓴다 */
  onActive?: (turns: Array<{ projectId: string | null; channel: string }>) => void;
  /** 화면의 버튼이 대신 보내는 말 (예: 조립 설명서). id가 바뀔 때 한 번 보낸다 */
  send?: { id: string; text: string; instruction?: boolean; /** 다시 응답 받기: 기록에 있는 마지막 내 말로 답을 다시 받는다 */ regenerate?: boolean } | null;
  /** 잔액이 모자랄 때 "내 AI 연결하는 방법 보기"를 누르면 연다 */
  onConnect?: () => void;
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
  /** 한 턴이 끝났다. 프로젝트 목록을 다시 읽고, 프로젝트가 없던 대화는 화면에 남긴다 */
  onTurnEnd: (turn: HelperTurn) => Promise<void> | void;
}) {
  const [status, setStatus] = useState<Status | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ message: string; usage: boolean } | null>(null);
  const [failed, setFailed] = useState<Failed | null>(null);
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
  // 적던 글·첨부·보내지 못한 말은 프로젝트(와 대장간)마다 따로 둔다. 전에는 프로젝트를 바꿔도 그대로 남아
  // 다른 프로젝트로 보내질 수 있었다. 글은 이 탭에 저장하고(lib/composer-draft.ts) 나머지는 떠 있는 동안만 기억한다.
  const key = draftKey(project?.id ?? null, channel);
  const here = useRef(key);
  const stash = useRef(new Map<string, { photos: Photo[]; files: TextFile[]; docs: DocFile[]; failed: Failed | null }>());
  // 이 턴이 새 프로젝트를 만들어 화면이 그리로 넘어가는 중인가. 그때는 답을 기다리며 적던 다음 말을 들고 간다.
  const moving = useRef(false);
  /** 화면이 새 프로젝트로 넘어갈 틈을 준 뒤 거둔다. 남겨 두면 나중에 직접 옮길 때도 글이 따라간다 */
  const settle = () => setTimeout(() => { moving.current = false; }, 1000);
  const box = useRef<HTMLTextAreaElement>(null);
  // 웹 안의 AI가 답한 마지막 턴의 비용 (입력창 아래에 작게)
  const [spent, setSpent] = useState<{ usd: number; balanceUsd: number } | null>(null);

  useEffect(() => {
    alive.current = true;
    try { setModel(localStorage.getItem(MODEL_KEY)); } catch { /* 저장소 없이도 된다 */ }
    let timer: ReturnType<typeof setTimeout>;
    const check = () => fetch("/api/helper/status", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((s) => { if (alive.current && s) { setStatus(s); if (s.path) onPath?.(s.path); if (Array.isArray(s.active)) onActive?.(s.active); } }).catch(() => {}).finally(() => { if (alive.current) timer = setTimeout(check, document.hidden ? 20_000 : 8_000); });
    void check();
    return () => { alive.current = false; clearTimeout(timer); };
  }, []);

  useLayoutEffect(() => {
    const before = here.current;
    if (before === key) { const saved = readDraft(key); if (saved) setText((now) => now || saved); return; }
    here.current = key;
    if (moving.current && before.startsWith("new:")) { moving.current = false; writeDraft(before, ""); writeDraft(key, text); return; }
    stash.current.set(before, { photos, files, docs, failed });
    const next = stash.current.get(key);
    stash.current.delete(key);
    setText(readDraft(key)); setPhotos(next?.photos ?? []); setFiles(next?.files ?? []); setDocs(next?.docs ?? []); setFailed(next?.failed ?? null);
    setError(null); setMenu(false); setPick(0);
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  // 조에게 맡긴 말(app/jo-briefing.tsx)이 지금 열려 있는 대화의 것이면 입력창에 바로 올린다
  useEffect(() => { const onDraft = (e: Event) => { if ((e as CustomEvent<string>).detail === here.current) setText(readDraft(here.current)); }; window.addEventListener("dalgrak-draft", onDraft); return () => window.removeEventListener("dalgrak-draft", onDraft); }, []);
  /** 글을 바꾸고 바로 저장한다. 화면의 글은 모두 이것으로 바꾼다 */
  const write = (value: string) => { setText(value); writeDraft(here.current, value); };
  const latest = useRef(text);
  latest.current = text;
  /** 보낸 것만 비운다. 응답을 기다리는 사이 새로 적은 글·붙인 첨부와, 옮겨 간 다른 프로젝트의 글은 건드리지 않는다 */
  const clearSent = (from: string, sent: { text: string; photos: Photo[]; files: TextFile[]; docs: DocFile[] }) => {
    const photosLeft = (all: Photo[]) => all.filter((x) => !sent.photos.includes(x));
    const filesLeft = (all: TextFile[]) => all.filter((x) => !sent.files.includes(x));
    const docsLeft = (all: DocFile[]) => all.filter((x) => !sent.docs.includes(x));
    if (here.current === from) { if (latest.current === sent.text) write(""); setPhotos(photosLeft); setFiles(filesLeft); setDocs(docsLeft); return; }
    if (readDraft(from) === sent.text) writeDraft(from, "");
    const kept = stash.current.get(from);
    if (kept) stash.current.set(from, { ...kept, photos: photosLeft(kept.photos), files: filesLeft(kept.files), docs: docsLeft(kept.docs) });
  };
  const keepFailed = (from: string, value: Failed) => {
    if (here.current === from) setFailed(value);
    else stash.current.set(from, { ...(stash.current.get(from) ?? { photos: [], files: [], docs: [] }), failed: value });
  };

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
    if (command.run === "file") { write(""); picker.current?.click(); return; }
    if (command.run) { write(""); window.dispatchEvent(new CustomEvent(COMMAND_EVENT, { detail: { run: command.run } })); return; }
    write(command.fill ?? "");
    requestAnimationFrame(() => { const el = box.current; if (el) { el.focus(); el.setSelectionRange(el.value.length, el.value.length); } });
  }

  async function follow(jobId: string, turnId: string, user: string, startedAt: number): Promise<{ text: string; activity: HelperActivity | null; steps: TurnStep[] }> {
    let from = 0;
    let shown = "";
    let step = ""; let activity: HelperActivity | null = null;
    // 사람 확인을 기다리는 중인가. 연결 앱이 approval 사건을 보내면 그것을 따르고, 보내지 않는 연결 앱은 진행 글로 알아본다.
    let waiting: string | null = null; let waitingFrom: "event" | "status" | null = null;
    let lastAt = Date.now();
    let progress = emptyProgress("wait");
    const show = () => onLive({ turnId, user, text: shown, step, waiting, lastAt, startedAt, progress });
    show();
    for (let misses = 0; alive.current;) {
      const response = await fetch(`/api/helper/jobs/${jobId}?from=${from}`, { cache: "no-store" }).catch(() => null);
      if (!response?.ok) { if (++misses > 5 || response?.status === 404) throw new Error("답변을 이어 받지 못했어요. 화면을 새로고침해 기록을 확인해주세요."); await new Promise((r) => setTimeout(r, 1500)); continue; }
      misses = 0;
      const body = await response.json() as { events: RelayEvent[]; next: number; finished: boolean; lastEventAt?: number; now?: number };
      from = body.next;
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
          if (event.state === "waiting") { waiting = `${APPROVAL_LABEL[event.kind] ?? APPROVAL_LABEL.other}${event.label ? ` · ${event.label}` : ""}`; waitingFrom = "event"; }
          else { waiting = null; waitingFrom = null; if (event.kind === "coding" && (event.state === "allowed" || event.state === "denied")) setStatus((s) => s ? { ...s, coding: event.state === "allowed" ? "on" : "off" } : s); }
          show();
        }
        else if (event.type === "activity") activity = { commands: event.commands, ops: event.ops, denied: event.denied, files: event.files, removed: event.removed };
        else if (event.type === "usage") { setSpent({ usd: event.usd, balanceUsd: event.balanceUsd }); setStatus((s) => s?.webAi ? { ...s, webAi: { ...s.webAi, balanceUsd: event.balanceUsd, balanceKrw: Math.round(event.balanceUsd * 1400) } } : s); }
        else if (event.type === "error") throw Object.assign(new Error(event.message), { code: event.code, partial: shown });
        else if (event.type === "done") return { text: event.text || shown, activity, steps: finishedSteps(reduceProgress(progress, { type: "done" })) };
      }
      if (body.finished) return { text: shown, activity, steps: finishedSteps(reduceProgress(progress, { type: "done" })) };
    }
    return { text: shown, activity, steps: finishedSteps(progress) };
  }

  async function submit(e: FormEvent | null, again: Failed | null = null, starter: { text: string; instruction?: boolean; regenerate?: boolean } | null = null) {
    e?.preventDefault();
    const message = starter ? starter.text : again ? again.text : text.trim() || (photos.length ? "이 사진을 봐주세요." : files.length || docs.length ? "이 파일을 봐주세요." : "");
    if (!message || busy || (broke && !starter)) return;
    const sending = starter ? [] : again ? again.photos : photos;
    const sendFiles = starter ? [] : again ? again.files ?? [] : files;
    const sendDocs = starter ? [] : again ? again.docs ?? [] : docs;
    const instruction = starter?.instruction ?? again?.instruction ?? false;
    const tooBig = attachTotalProblem([...sending, ...sendDocs]);
    if (tooBig) { setError({ message: tooBig, usage: false }); return; }
    const turnId = again ? again.turnId : newTurnId();
    // 보낸 자리. 답을 기다리는 사이 다른 프로젝트로 옮겨도 결과는 이 자리에 남긴다
    let from = here.current;
    const typed = { text, photos, files, docs };
    moving.current = false;
    setFailed(null);
    const hadProject = !!project;
    setBusy(true); setError(null);
    const startedAt = Date.now();
    onLive({ turnId, user: message, text: "", step: `${speaker}에게 전하는 중`, lastAt: startedAt, startedAt, progress: emptyProgress("send") });
    try {
      const thumbs = (await Promise.all(sending.map(thumb))).filter((t): t is { name: string; dataUrl: string } => !!t);
      const response = await fetch("/api/helper/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: project?.id ?? null, text: message, channel, ...(chosen ? { model: chosen } : {}), ...(sending.length ? { images: sending, thumbs } : {}), ...(sendFiles.length ? { files: sendFiles } : {}), ...(sendDocs.length ? { docs: sendDocs } : {}), ...(again ? { retry: true } : {}), ...(instruction ? { instruction: true } : {}), ...(starter?.regenerate ? { regenerate: true } : {}) }) });
      if (response.status === 401) { window.location.assign("/login"); return; }
      const body = await response.json();
      if (!response.ok) { if (body.code === "offline") setStatus((s) => ({ ...(s ?? { model: null, account: null }), online: false })); throw Object.assign(new Error(body.error ?? "보내지 못했어요."), { code: body.code ?? "" }); }
      if (!again && !starter) clearSent(from, typed);
      if (body.project) {
        if (!hadProject && here.current === from) { moving.current = true; from = draftKey(body.project.id, channel); }
        onProject(body.project);
        settle();
      }
      if (!body.jobId) return; // 서버가 바로 처리한 말 (AI 호출 없음)
      const answer = await follow(body.jobId, turnId, message, startedAt);
      if (!hadProject && here.current === from) moving.current = true;
      await onTurnEnd({ turnId, user: message, assistant: answer.text, error: null, hadProject, startedAt, work: answer.activity ? { jobId: body.jobId, activity: answer.activity } : null, steps: answer.steps });
      settle();
    } catch (caught) {
      const code = (caught as { code?: string }).code ?? "";
      const message2 = caught instanceof Error ? caught.message : "답변을 받지 못했어요.";
      // 보내지 못한 말은 버리지 않는다. 전송 실패로 남기고 다시 보낼 수 있게 한다.
      keepFailed(from, { turnId, message: message2, usage: code.includes("usage"), code, text: message, photos: sending, files: sendFiles, docs: sendDocs, instruction });
      if (!again && !starter) clearSent(from, typed);
      if (!hadProject && here.current === from) moving.current = true;
      await onTurnEnd({ turnId, user: message, assistant: (caught as { partial?: string }).partial || null, error: message2, hadProject });
      settle();
    } finally {
      onLive(null);
      if (alive.current) setBusy(false);
    }
  }

  // 화면의 버튼(조립 설명서 등)이 보낸 말. 같은 id는 한 번만 보낸다.
  const sentStarter = useRef<string | null>(null);
  const usable = !!status && (status.online || status.path === "server" || offlineOk);
  useEffect(() => {
    if (!send || !usable || busy || sentStarter.current === send.id) return;
    sentStarter.current = send.id;
    void submit(null, null, send);
  }, [send?.id, usable]); // eslint-disable-line react-hooks/exhaustive-deps

  // 웹 안의 AI로 답하는데 잔액이 없다. 보내면 늘 거절되므로, 적는 것은 두고 보내기만 잠근다
  const broke = !!status && !status.online && status.path === "server" && !!status.webAi?.exhausted;
  if (!status) return <div className="connector-composer"><p>연결 상태를 확인하고 있어요…</p></div>;
  if (!status.online && status.path !== "server" && !offlineOk) return <div className="connector-composer">
    {status.linkedAt
      ? <><strong>연결 앱이 꺼져 있어요</strong><p>컴퓨터 바탕화면의 <b>달그락 연결 앱</b>을 두 번 눌러 켜 주세요. 켜지면 이 화면이 저절로 바뀌어요.{text.trim() ? " 적던 글은 그대로 있어요." : ""}</p></>
      : <><strong>내 컴퓨터를 연결하면 바로 대화할 수 있어요</strong><p>작은 연결 앱을 한 번만 켜면, 내 ChatGPT·Claude 요금제로 여기서 대화해요. 휴대폰에서도 돼요.</p></>}
    <p><button type="button" className="primary" onClick={() => setTerminal(HELPER_COMMAND)}>{status.linkedAt ? "바로가기가 없어요 · 다시 설치하기" : "연결 앱 켜기"}</button></p>
    <details className="sw-help"><summary>연결 앱이 하는 일 · 다른 방법</summary><ul>
      <li>꺼져 있어도 기록·설계·파일 보기, 승인, 구매·측정 기록은 여기서 그대로 할 수 있어요. <a href={HELPER_REPO_URL + "/blob/main/SECURITY.md"} target="_blank" rel="noreferrer noopener">이 앱이 하는 일과 하지 않는 일(보안 안내)</a></li>
      <li>Claude·ChatGPT 앱에 달그락 커넥터를 붙여 쓰고 있다면 이 입력창은 필요 없어요. 대화는 그 앱에서 하고, 결과는 이 화면에 나타나요.</li>
    </ul></details>
    {status.webAi?.allowed && !status.webAi.chosen && <p>연결 앱 없이 바로 쓰고 싶으면 <b>내 계정 → AI 연결</b>에서 “웹에서 바로”를 고르세요. 달그락 AI가 답하고, 쓴 만큼 잔액에서 빠져요.{onConnect && <> <button type="button" className="link-button" onClick={onConnect}>바꾸러 가기</button></>}</p>}
    {terminal && <TerminalHelp command={terminal} onClose={() => setTerminal(null)} />}
  </div>;
  return <>
    {broke && <div className="credit-out" role="status"><strong>달그락 AI 잔액을 다 썼어요</strong><p>내 ChatGPT·Claude 요금제를 연결하면 이어서 대화할 수 있어요. 적던 글과 기록은 그대로 있어요.</p>
      <div className="credit-out-row"><button type="button" className="primary" onClick={() => setTerminal(HELPER_COMMAND)}>연결 앱 켜기</button>{onConnect && <button type="button" onClick={onConnect}>다른 연결 방법 보기</button>}</div></div>}
    {failed && <div role="alert" className="send-failed">
      <div className="send-failed-head"><b>전송 실패</b><span className="send-failed-text" title={failed.text}>{failed.text}</span><button type="button" className="retry" disabled={busy || broke} onClick={() => void submit(null, failed)}>↻ 다시 보내기</button><button type="button" className="link-button" onClick={() => setFailed(null)}>지우기</button></div>
      <p className="send-failed-message">{failed.message} {failed.usage && <a href={USAGE_URL} target="_blank" rel="noreferrer noopener">사용량 관리</a>}</p>
      {(failed.code === "credit_exhausted" || failed.code === "spend_cap" || failed.code === "web_ai_unavailable") && onConnect && <p><button type="button" className="retry" onClick={onConnect}>내 AI 연결하는 방법 보기</button></p>}
      {(failed.code === "claude_signed_out" || failed.code === "claude_missing") && <ol className="fix-steps">
        <li>내 컴퓨터에서 <button type="button" className="term-link" onClick={() => setTerminal(failed.code === "claude_missing" ? CLAUDE_INSTALL : CLAUDE_LOGIN)}>터미널(윈도우는 명령 프롬프트)</button>을 새로 하나 열어요. 달그락 연결 앱이 켜져 있는 창은 그대로 두세요.</li>
        {failed.code === "claude_missing" && <li>아래를 붙여넣고 Enter를 눌러 Claude Code를 설치해요.<CopyRow text={CLAUDE_INSTALL} /></li>}
        <li>아래를 붙여넣고 Enter를 눌러요. 로그인 안내가 나오면 브라우저에서 Claude 계정으로 로그인해요.<CopyRow text={CLAUDE_LOGIN} /></li>
        <li>“무엇을 도와드릴까요” 같은 입력 줄이 보이면 로그인된 거예요. 그 창은 닫아도 돼요. 여기로 돌아와 <b>다시 보내기</b>를 눌러요.</li>
      </ol>}
      {failed.code === "offline" && <p>컴퓨터에서 연결 앱을 다시 켠 뒤 다시 보내주세요. 켜는 법이 기억나지 않으면 <button type="button" className="term-link" onClick={() => setTerminal(HELPER_COMMAND)}>연결 앱 켜는 법</button>을 눌러 주세요.</p>}
    </div>}
    {terminal && <TerminalHelp command={terminal} onClose={() => setTerminal(null)} />}
    {error && <p role="alert" className="helper-live-error">{error.message} {error.usage && <a href={USAGE_URL} target="_blank" rel="noreferrer noopener">사용량 관리</a>} <button type="button" onClick={() => setError(null)}>닫기</button></p>}
    <form className="composer helper-composer" onSubmit={submit} onDragOver={(e) => { if (e.dataTransfer.types.includes("Files")) e.preventDefault(); }} onDrop={(e) => { if (e.dataTransfer.files.length) { e.preventDefault(); void addFiles(e.dataTransfer.files); } }}>
      {photos.length > 0 && <div className="photo-strip">{photos.map((photo, index) => <span key={index} className="photo-chip"><img src={photo.dataUrl} alt={photo.name} /><button type="button" aria-label={`${photo.name} 빼기`} onClick={() => setPhotos((before) => before.filter((_, i) => i !== index))}>×</button></span>)}</div>}
      {(files.length > 0 || docs.length > 0) && <div className="file-strip">{files.map((file, index) => <span key={`t${index}`} className="file-chip"><b>{file.name}</b><button type="button" aria-label={`${file.name} 빼기`} onClick={() => setFiles((before) => before.filter((_, i) => i !== index))}>×</button></span>)}{docs.map((doc, index) => <span key={`d${index}`} className="file-chip"><b>{doc.name}</b><button type="button" aria-label={`${doc.name} 빼기`} onClick={() => setDocs((before) => before.filter((_, i) => i !== index))}>×</button></span>)}</div>}
      {commands.length > 0 && <ul className="command-list" role="listbox" aria-label="명령어">{commands.map((command, index) => <li key={command.name} role="option" aria-selected={index === pick}><button type="button" className={index === pick ? "is-picked" : ""} onMouseDown={(e) => { e.preventDefault(); runCommand(command); }}><b>/{command.name}</b><span>{command.hint}</span></button></li>)}</ul>}
      <textarea ref={box} rows={1} value={text} aria-label={project ? "채팅 메시지" : "아이디어 입력"} placeholder={busy ? `${speaker}이 답하는 중이에요…` : suggestion ?? placeholder} onChange={(e) => { write(e.target.value); setPick(0); }} onPaste={(e) => { const files = [...e.clipboardData.files]; if (files.length) { e.preventDefault(); void addFiles(files); } }} onKeyDown={(e) => { if (commands.length) { if (e.key === "ArrowDown" || e.key === "ArrowUp") { e.preventDefault(); setPick((n) => (n + (e.key === "ArrowDown" ? 1 : commands.length - 1)) % commands.length); return; } if ((e.key === "Enter" && !e.nativeEvent.isComposing) || e.key === "Tab") { e.preventDefault(); runCommand(commands[Math.min(pick, commands.length - 1)]); return; } if (e.key === "Escape") { setText(""); return; } } if (e.key === "Tab" && !e.shiftKey && !text && suggestion) { e.preventDefault(); write(suggestion); return; } if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !(typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches)) { e.preventDefault(); if (!busy) void submit(e); } }} disabled={busy} />
      <div className="composer-tools">
        <input ref={picker} type="file" multiple hidden onChange={(e) => { void addFiles(e.target.files); e.target.value = ""; }} />
        <span className="attach-wrap">
          <button type="button" className="attach" aria-label="파일·링크·명령어 더하기" aria-expanded={menu} title="파일·사진·링크·명령어" disabled={busy} onClick={() => setMenu((open) => !open)}>＋</button>
          {menu && <span className="attach-menu" role="menu" onMouseLeave={() => setMenu(false)}>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); picker.current?.click(); }}><b>파일·사진 추가</b><span>사진, 글·코드·표, PDF, 외형 파일(STL·3MF·STEP·GLB·OBJ)</span></button>
            <button type="button" role="menuitem" onClick={() => runCommand({ name: "링크", hint: "", fill: "이 링크를 참고해 주세요: " })}><b>링크 가져오기</b><span>GitHub 저장소·이슈, 참고할 제품이나 글</span></button>
            <button type="button" role="menuitem" onClick={() => { setMenu(false); write("/"); box.current?.focus(); }}><b>명령어</b><span>입력창에 / 를 쳐도 돼요</span></button>
          </span>}
        </span>
        {!status.online && status.path === "server"
          ? <span className="composer-hint web-ai-hint" title="달그락이 AI 비용을 먼저 내고, 실제로 쓴 만큼 잔액에서 빠져요. 내 AI(커넥터·연결 앱)로 쓰면 줄지 않아요.">{status.webAi?.mock ? "달그락 AI · 연습 모드라 비용이 들지 않아요" : `달그락 AI · 남은 잔액 $${(status.webAi?.balanceUsd ?? 0).toFixed(2)} (${krw(status.webAi?.balanceUsd ?? 0)})`}{spent && !status.webAi?.mock && <> · 이번 답 ${spent.usd.toFixed(3)} ({krw(spent.usd)})</>}</span>
          : (() => { const hint = providerHint(chosen); return <span className="composer-hint" title={hint.title}>{hint.text}{hint.provider === "chatgpt" && <> · <a href={USAGE_URL} target="_blank" rel="noreferrer noopener">사용량 관리</a></>}</span>; })()}
        {!status.online ? null : models.length > 1
          ? <select className="model-select" aria-label="모델 선택" value={chosen ?? ""} disabled={busy} onChange={(e) => pickModel(e.target.value)}>{providersIn(models).length > 1 ? providersIn(models).map((p) => <optgroup key={p} label={PROVIDER_LABEL[p]}>{models.filter((m) => providerOf(m.slug) === p).map((m) => <option key={m.slug} value={m.slug}>{m.name}</option>)}</optgroup>) : models.map((m) => <option key={m.slug} value={m.slug}>{m.name}</option>)}</select>
          : chosen && <span className="composer-hint">{chosen}</span>}
        <button type="submit" className="send" aria-label="메시지 보내기" disabled={busy || broke || (!text.trim() && !photos.length && !files.length && !docs.length)}>↑</button>
      </div>
      {(() => { const note = missingProviderNote(status.online, models, status.model); return note ? <details className="helper-providers"><summary>{PROVIDER_LABEL[providersIn(models, status.model)[0]]}만 보여요 · 다른 AI도 쓰려면</summary><p>{note}</p></details> : null; })()}
      {status.online && status.helperOutdated && <p className="helper-outdated" role="status"><b>컴퓨터의 연결 앱이 옛 버전이에요 ({status.version ?? "알 수 없음"} → {status.helperLatest}).</b> 사진이나 참고 링크를 달그락이 못 볼 수 있어요. 컴퓨터에서 연결 앱 창을 닫고 다시 켜 주세요. 다시 켜도 그대로면 <code>npx github:1dyne/dalgrak-helper#main</code> 으로 켜 주세요.</p>}
      {status.online && !status.helperOutdated && status.version && <p className="helper-coding" title="내 컴퓨터에서 돌고 있는 연결 앱의 버전이에요.">연결 앱 {status.version}</p>}
      {status.online && (status.standby ?? 0) > 0 && <p className="helper-coding" title="가장 나중에 켠 연결 앱이 일을 맡아요. 다른 컴퓨터로 받으려면 그 컴퓨터의 연결 앱을 껐다 켜 주세요.">연결 앱 {(status.standby ?? 0) + 1}대가 켜져 있어요 · 지금은 {status.device ?? "나중에 켠 쪽"}에서 받아요</p>}
      {status.online && project && (() => { const c = codingLine(status.coding); return <p className={`helper-coding coding-${status.coding ?? "unknown"}`} title="코딩 권한은 내 컴퓨터의 연결 앱에서만 켜고 꺼요. 이 화면에서는 바꿀 수 없어요.">코딩 권한: <b>{c.label}</b> <span>· {c.tail}</span></p>; })()}
    </form>
  </>;
}
