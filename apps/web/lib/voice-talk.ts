// 채팅창의 음성: 말을 글로 옮기고(받아쓰기), 답을 소리로 읽으며 주고받는다(음성 대화).
// 듣기와 읽기는 브라우저에 든 기능(SpeechRecognition, speechSynthesis)이라 달그락에도 사용자에게도 돈이 들지 않는다.
// 답은 늘 하던 길(연결 앱이나 웹 안의 AI)로 받는다. 여기는 귀와 입만 맡는다. 화면은 app/use-voice.ts, 단추는 app/helper-composer.tsx.

/** 음성으로 보낸 말 뒤에 AI에게만 붙이는 안내. 대화 기록에는 남지 않는다. 할 수 있는 일을 줄이지 않고, 말하는 방식만 정한다 */
export const VOICE_NOTE = `

(달그락 서버 알림: 이 말은 음성 대화로 왔어요. 사용자는 손을 쓰는 중이라 답을 소리로 들어요.
- 지금 아는 것으로 답할 수 있으면 바로 답해요. 두세 문장으로, 결론부터 말해요.
- 찾아보거나 도구를 써야 하면, 도구를 부르기 전에 "잠시만요, ○○을 알아보고 올게요."처럼 무엇을 알아보는지 한 문장을 먼저 말해요. 그다음 평소처럼 끝까지 알아보고, 돌아와서 알아낸 것을 말해요.
- 순서가 있는 일은 한 번에 한 동작만 말하고, 사용자가 다음을 물으면 이어 가요.
- 표·목록·코드·주소는 소리로 읽을 수 없어요. 꼭 필요하면 "화면에 적어 뒀어요"라고 말하고 답 끝에 적어요. 안전에 관한 주의는 줄이지 않아요.
- 소리를 글로 옮긴 것이라 낱말이 틀렸을 수 있어요. 앞뒤로 뜻을 짐작하되, 핀 번호·극성·전압이 헷갈리면 되물어요.)`;

/** 만들기 화면의 실시간 대화에서 온 말에 더 붙이는 안내. 카메라로 한 장을 보여 줄 수 있다는 것만 알린다 */
export const LIVE_NOTE = `

(달그락 서버 알림: 만들기 화면의 실시간 대화예요. 사용자는 작업하는 자리에 있고, 카메라로 사진 한 장을 보여 줄 수 있어요.
- 사진이 함께 왔으면 지금 무엇을 살펴보는지 한 문장 먼저 말하고, 바로 이어서 본 것과 할 일을 말해요.
- 흐리거나 가려서 안 보이는 것은 짐작하지 말고, 어디를 어떻게 비춰 달라고 말해요.
- 눈으로 봐야 알 수 있으면 보여 달라고 해도 돼요.)`;

/** 소리로 읽을 글: 꾸밈 표시·코드·표·주소를 걷어 낸다 */
export function speechText(raw: string): string {
  return raw
    .replace(/```[\s\S]*?(?:```|$)/g, " ")
    .replace(/^\s*\|.*$/gm, " ")
    .replace(/!?\[([^\]]*)\]\([^)]*\)/g, "$1")
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/^\s*(?:#{1,6}|>|[-*•])\s+/gm, "")
    .replace(/[*`]|~~|__/g, "")
    .replace(/\s*(?:→|⇒|->)\s*/g, ", ")
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/\s+/g, " ").trim();
}

/** 크롬은 긴 글을 읽다가 끊는다. 이보다 길면 쉼표나 빈칸에서 나눈다 */
const LONG = 110;
function pieces(sentence: string): string[] {
  const out: string[] = []; let rest = sentence;
  while (rest.length > LONG) {
    const head = rest.slice(0, LONG); const at = Math.max(head.lastIndexOf(", ") + 1, head.lastIndexOf("; ") + 1);
    const cut = at > 30 ? at : head.lastIndexOf(" ") > 30 ? head.lastIndexOf(" ") : LONG;
    out.push(rest.slice(0, cut).trim()); rest = rest.slice(cut).trim();
  }
  if (rest) out.push(rest);
  return out;
}

/** 흘러오는 답에서 끝난 문장만 꺼낸다. last면 남은 것까지. next는 다음에 읽을 자리 */
export function takeSentences(text: string, from: number, last = false): { say: string[]; next: number } {
  let next = from; const say: string[] = [];
  const add = (end: number) => { const s = speechText(text.slice(next, end)); if (/[\p{L}\p{N}]/u.test(s)) say.push(...pieces(s)); next = end; };
  for (let i = from; i < text.length; i++) {
    // 코드 덩어리는 닫힐 때까지 기다렸다가 통째로 건너뛴다
    if (text.startsWith("```", i)) { const close = text.indexOf("```", i + 3); if (close < 0) { if (last) add(text.length); else add(i); return { say, next }; } add(i); next = close + 3; i = next - 1; continue; }
    if (text[i] === "\n") { add(i + 1); continue; }
    // "1. 빨간 선"이나 "0.3.0"에서 자르지 않는다
    if (/[.?!。？！…]/.test(text[i]) && /\s/.test(text[i + 1] ?? "") && !(text[i] === "." && /\d/.test(text[i - 1] ?? ""))) add(i + 1);
  }
  if (last) add(text.length);
  return { say, next };
}

const bare = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{N}]/gu, "");
/** 스피커에서 나간 내 목소리가 마이크로 다시 들어온 것인가 */
export function isEcho(heard: string, spoken: string): boolean {
  const h = bare(heard), s = bare(spoken);
  if (!h || !s) return false;
  if (s.includes(h)) return true;
  if (h.length < 4) return false;
  const pairs = new Set<string>(); for (let i = 0; i < s.length - 1; i++) pairs.add(s.slice(i, i + 2));
  let same = 0; for (let i = 0; i < h.length - 1; i++) if (pairs.has(h.slice(i, i + 2))) same++;
  return same / (h.length - 1) >= 0.6;
}

/** AI에게 보내지 않고 이 화면이 바로 하는 말 */
export function voiceCommand(heard: string): "hush" | "again" | "end" | null {
  const t = bare(heard);
  if (/^(음성|대화|음성대화|실시간대화|통화)(를|을)?(끝|종료|꺼|끝내|그만)(줘|해|할게|자)?(요|줘요)?$/.test(t)) return "end";
  if (/^(그만|멈춰|스톱|조용히)(말해|해|줘|해줘)?(요)?$/.test(t)) return "hush";
  if (/^((다시|한번더)(말해|얘기해|들려)(줘|줄래|주세요)?|뭐라고(했어|했지|요)?|못들었어(요)?)$/.test(t)) return "again";
  return null;
}

/** 말없이 도구부터 부른 턴에 화면이 대신 하는 말. 하는 일(진행 글)에서 고른다 */
export function awayLine(step: string): string {
  const what = /검색|웹|링크|자료|조사/.test(step) ? "자료를 찾아보고" : /부품|재고|가격/.test(step) ? "부품을 알아보고" : /코드|펌웨어|컴파일|파일/.test(step) ? "코드를 확인하고" : /설계|프로젝트|회로|배선|핀|조립|단계/.test(step) ? "설계를 확인하고" : "알아보고";
  return `잠시만요, ${what} 올게요.`;
}

const CHECKING = "확인하고 있어요.";
/** 지금 하는 일을 소리로: 실제로 온 진행 글만 말끝을 바꾼다. 무엇을 하는지 모르는 글이면 지어내지 않는다 */
export function checkLine(step: string): string {
  const label = step.replace(/\s*\d+\/\d+$/, "").trim();
  if (!label || /^(답을?\s?(쓰|기다)|생각하|달그락 도구|작업$|일$)/.test(label)) return CHECKING;
  const doing = /^(.*[가-힣])는 중$/.exec(label)?.[1];
  // '만드는 중'처럼 ㄹ이 빠진 말은 되돌린다: 만들고 있어요
  if (doing) { const back = ({ 드: "들", 거: "걸", 여: "열", 푸: "풀", 미: "밀", 도: "돌", 다: "달" } as Record<string, string>)[doing.at(-1)!]; return `${back ? doing.slice(0, -1) + back : doing}고 있어요.`; }
  const what = /^(.*[가-힣])기$/.exec(label)?.[1]; if (what) return `${what}고 있어요.`;
  return /(계산|정리|확인|검색|조사|분석|검사|실행)$/.test(label) ? `${label} 중이에요.` : CHECKING;
}

type VoiceLike = { name: string; lang: string; localService?: boolean };
/** 한국어 목소리 가운데 가장 자연스러운 것 (엣지의 Natural → 크롬의 Google → 기기 목소리) */
export function pickVoice<T extends VoiceLike>(voices: T[]): T | null {
  const rank = (v: T) => /natural|neural/i.test(v.name) ? 0 : /google/i.test(v.name) ? 1 : /premium|enhanced|siri/i.test(v.name) ? 2 : 3;
  return voices.filter((v) => /^ko\b/i.test(v.lang.replace("_", "-"))).sort((a, b) => rank(a) - rank(b))[0] ?? null;
}

type Heard = { resultIndex: number; results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }> };
export type Recognizer = { lang: string; continuous: boolean; interimResults: boolean; onresult: ((e: Heard) => void) | null; onerror: ((e: { error: string }) => void) | null; onend: (() => void) | null; start(): void; abort(): void };
export type Mouth = { say(text: string, done: () => void): void; stop(): void };
export type VoiceState = "off" | "listen" | "wait" | "away" | "speak";
export type VoiceView = { mode: "off" | "dictate" | "talk"; state: VoiceState; heard: string; muted: boolean; error: string | null };
type Ear = { make: () => Recognizer; mouth: Mouth; /** 말하는 동안에도 듣는가. 휴대폰은 스피커 소리가 끊겨서 듣지 않는다 */ bargeIn: boolean; onView: (view: VoiceView) => void; onHeard: (text: string) => void; onDraft: (text: string) => void; /** 실시간 대화: 마이크를 못 써도 끝내지 않고(답은 계속 읽는다), 기다리는 동안 실제로 하는 일을 말한다 */ call?: boolean; now?: () => number };

const PAUSE_MS = 1200, PAUSE_ROUGH_MS = 1800, QUIET_MS = 5000, STILL_MS = 25_000, ECHO_MS = 2500, CHECK_MS = 2500, NEXT_MS = 1000, CHECKS = 6;
const DENIED = "마이크 허용 필요 · 주소창 왼쪽의 자물쇠에서 켜 주세요.";

export class VoiceTalk {
  view: VoiceView = { mode: "off", state: "off", heard: "", muted: false, error: null };
  private rec: Recognizer | null = null;
  private done = ""; private rough = ""; private sendTimer?: ReturnType<typeof setTimeout>; private retry?: ReturnType<typeof setTimeout>;
  private queue: Array<{ line: string; begin?: () => void }> = []; private talking = false; private run = 0;
  private said = ""; private saidAt = -Infinity; private answer: string[] = []; private fails = 0;
  private turn: { id: string; at: number; quiet: boolean; spoke: boolean; away: boolean; timer?: ReturnType<typeof setTimeout>; stills: number; step: string; told: string[] } | null = null;
  constructor(private ear: Ear) {}
  private now() { return (this.ear.now ?? Date.now)(); }
  private show(part: Partial<VoiceView>) { this.view = { ...this.view, ...part }; this.ear.onView(this.view); }
  private settle() { if (this.view.mode === "talk") this.show({ state: this.talking ? "speak" : this.turn ? (this.turn.away ? "away" : "wait") : "listen" }); }

  start(mode: "dictate" | "talk") {
    this.stop(); this.fails = 0;
    this.show({ mode, state: "listen", heard: "", muted: false, error: null });
    this.listen();
  }
  stop(error: string | null = null) {
    clearTimeout(this.sendTimer); clearTimeout(this.retry); clearTimeout(this.turn?.timer); this.turn = null;
    this.hush(); this.deaf(); this.done = this.rough = "";
    this.show({ mode: "off", state: "off", heard: "", muted: false, error });
  }
  mute() {
    if (this.view.mode === "off") return;
    const muted = !this.view.muted; this.show({ muted, heard: "", error: null });
    if (muted) { clearTimeout(this.sendTimer); this.done = this.rough = ""; this.deaf(); } else this.listen();
  }
  /** 읽던 것을 멈추고 듣는다 */
  interrupt() { if (this.turn) { this.turn.quiet = true; clearTimeout(this.turn.timer); } this.hush(); this.settle(); this.listen(); }

  // ── 듣기 ──
  private deaf() { const rec = this.rec; this.rec = null; if (rec) { rec.onresult = rec.onerror = rec.onend = null; try { rec.abort(); } catch { /* 이미 멈췄다 */ } } }
  /** 마이크를 쓸 수 없다. 실시간 대화는 글로 묻고 소리로 듣는 것으로 이어진다 */
  private lost(error: string) {
    if (!this.ear.call) { this.stop(error); return; }
    clearTimeout(this.sendTimer); clearTimeout(this.retry); this.deaf(); this.done = this.rough = ""; this.show({ muted: true, heard: "", error });
  }
  private listen() {
    if (this.view.mode === "off" || this.view.muted || this.rec || (this.talking && !this.ear.bargeIn)) return;
    clearTimeout(this.retry);
    let rec: Recognizer; try { rec = this.ear.make(); } catch { this.lost("이 브라우저는 말소리를 글로 옮기지 못해요."); return; }
    this.rec = rec; const from = this.now();
    rec.lang = "ko-KR"; rec.continuous = true; rec.interimResults = true;
    let kept = 0; // 이 듣기에서 이미 옮긴 결과 수. 휴대폰 크롬은 앞의 결과를 되풀이해 준다
    rec.onresult = (e) => {
      this.fails = 0; let rough = "";
      for (let i = kept; i < e.results.length; i++) { const r = e.results[i], t = r[0].transcript.trim(); if (r.isFinal) { kept = i + 1; this.take(t); } else rough += ` ${t}`; }
      this.guess(rough.trim());
    };
    rec.onerror = (e) => {
      if (e.error === "not-allowed" || e.error === "service-not-allowed") this.lost(DENIED);
      else if (e.error === "audio-capture") this.lost("마이크를 찾지 못했어요.");
      else if (e.error === "language-not-supported") this.lost("이 브라우저는 한국어 음성을 받지 못해요. 크롬이나 엣지로 열어 주세요.");
    };
    // 브라우저는 조용하면 듣기를 스스로 끝낸다. 켜 둔 동안은 다시 듣는다
    rec.onend = () => {
      if (this.rec !== rec) return; this.rec = null;
      if (this.rough) { this.take(this.rough); this.guess(""); }
      this.fails = this.now() - from < 1000 ? this.fails + 1 : 0;
      if (this.fails > 5) this.lost("음성을 받지 못했어요. 크롬이나 엣지로 열어 주세요.");
      else this.retry = setTimeout(() => this.listen(), 200 + this.fails * 400);
    };
    try { rec.start(); } catch { this.rec = null; this.lost("마이크를 켜지 못했어요."); }
  }
  private echo(text: string) { return this.view.mode === "talk" && (this.talking || this.now() - this.saidAt < ECHO_MS) && isEcho(text, this.said); }
  private take(text: string) { if (text && !this.echo(text)) this.done = `${this.done} ${text}`.trim(); }
  private guess(text: string) {
    this.rough = text && !this.echo(text) ? text : "";
    const all = `${this.done} ${this.rough}`.trim();
    if (this.view.mode === "dictate") { this.ear.onDraft(all); return; }
    if (!all) { if (this.view.heard) this.show({ heard: "" }); return; }
    if (this.talking && bare(all).length >= 2) this.interrupt(); // 말하는 중에 끼어들었다
    this.show({ heard: all });
    clearTimeout(this.sendTimer);
    this.sendTimer = setTimeout(() => this.finish(), this.rough ? PAUSE_ROUGH_MS : PAUSE_MS);
  }
  private finish() {
    const text = `${this.done} ${this.rough}`.trim(); this.done = this.rough = "";
    // 덜 옮겨진 채 보냈으면 듣기를 새로 연다. 그대로 두면 같은 말이 확정되어 한 번 더 온다
    this.deaf(); this.show({ heard: "" }); this.retry = setTimeout(() => this.listen(), 100);
    if (!text) return;
    const command = voiceCommand(text);
    if (command === "end") { this.stop(); return; }
    if (command === "hush") { this.interrupt(); return; }
    if (command === "again" && this.answer.length) { this.interrupt(); this.speak(this.answer.slice(), false); return; }
    if (this.turn) this.speak(["네, 이어서 답할게요."], false); // 앞의 일이 아직 돌고 있다
    this.ear.onHeard(text);
  }

  // ── 읽기 ──
  private hush() { this.queue = []; this.run++; if (this.talking) { this.talking = false; this.saidAt = this.now(); this.ear.mouth.stop(); } }
  private speak(lines: string[], keep = true) {
    if (this.view.mode !== "talk" || !lines.length) return;
    if (keep) this.answer.push(...lines);
    this.queue.push(...lines.map((line) => ({ line }))); if (!this.talking) this.next();
  }
  private next() {
    const item = this.queue.shift(), run = this.run;
    if (!item) { this.talking = false; this.saidAt = this.now(); this.settle(); this.listen(); this.watch(); return; }
    const { line } = item; item.begin?.();
    if (!line) { this.next(); return; }
    this.talking = true; this.said = `${this.said} ${line}`.slice(-400); if (this.turn) clearTimeout(this.turn.timer);
    if (!this.ear.bargeIn) this.deaf();
    this.settle();
    this.ear.mouth.say(line, () => { if (run === this.run) this.next(); });
  }
  /** 조용한 채로 오래 두지 않는다 */
  private watch() {
    const turn = this.turn; if (!turn || turn.quiet || this.view.mode !== "talk") return;
    clearTimeout(turn.timer);
    if (this.ear.call) { this.check(turn); return; }
    turn.timer = setTimeout(() => {
      if (this.turn !== turn || this.talking || turn.stills >= 4) return;
      if (this.done || this.rough) { this.watch(); return; } // 사람이 말하는 중이다
      const line = turn.spoke ? "아직 알아보는 중이에요." : "잠시만요.";
      turn.spoke = true; turn.stills++; this.speak([line], false);
    }, turn.spoke ? STILL_MS : QUIET_MS);
  }

  /** 실시간 대화: 아직 말하지 않은 일을 하고 있으면 곧 말하고, 모르면 확인하고 있다고만 한다 */
  private check(turn: NonNullable<VoiceTalk["turn"]>) {
    const fresh = () => !!turn.step && turn.told.length < CHECKS && !turn.told.includes(checkLine(turn.step));
    turn.timer = setTimeout(() => {
      if (this.turn !== turn || this.talking || turn.quiet) return;
      if (this.done || this.rough) { this.watch(); return; }
      if (fresh()) { this.sayStep(turn); return; }
      if (turn.stills >= 4) return;
      const line = turn.spoke ? `아직 ${CHECKING}` : CHECKING;
      turn.spoke = true; turn.stills++; this.speak([line], false);
    }, !turn.spoke ? CHECK_MS : fresh() ? NEXT_MS : STILL_MS);
  }
  private sayStep(turn: NonNullable<VoiceTalk["turn"]>) { const line = checkLine(turn.step); turn.spoke = true; turn.told.push(line); this.speak([line], false); }

  /** 답이 흘러오는 동안 부른다. text는 지금까지 온 글 전부, step은 지금 도는 도구(없으면 빈 글) */
  feed(id: string, text: string, step: string) {
    if (this.view.mode !== "talk") return;
    if (this.turn?.id !== id) {
      clearTimeout(this.turn?.timer);
      // 음성을 켰을 때 이미 흘러온 앞부분은 건너뛰고 이제부터 읽는다
      this.turn = { id, at: text.length, quiet: false, spoke: false, away: false, stills: 0, step: "", told: [] }; this.answer = [];
      this.settle(); this.watch();
    }
    const turn = this.turn!; if (turn.quiet) return;
    const { say, next } = takeSentences(text, turn.at, !!step); turn.at = next; // 도구를 부르기 시작했으면 그 앞의 글은 끝난 말이다
    if (say.length) { turn.spoke = true; this.speak(say); }
    if (!!step !== turn.away) { turn.away = !!step; this.settle(); }
    if (this.ear.call) {
      if (step === turn.step) return; turn.step = step;
      if (step && !turn.spoke) this.sayStep(turn); else if (step && !this.talking) this.watch();
      return;
    }
    if (step && !turn.spoke) { turn.spoke = true; this.speak([awayLine(step)], false); }
  }
  finishTurn(id: string, text: string) {
    const turn = this.turn; if (!turn || turn.id !== id) return;
    clearTimeout(turn.timer); this.turn = null;
    if (!turn.quiet) this.speak(takeSentences(text, Math.min(turn.at, text.length), true).say);
    this.settle();
  }
  /** 사람이 화면을 봐야 하는 일 */
  tell(line: string) { if (this.turn) { clearTimeout(this.turn.timer); this.turn.spoke = true; } this.speak([line], false); }
  /** 셈처럼 한 마디씩 맞춰 가는 말. begin은 그 마디를 말하기 시작할 때, 끝나면 마디 수로 한 번 더 부른다 */
  beat(lines: string[], begin: (at: number) => void) {
    if (this.view.mode !== "talk") return;
    this.queue.push(...lines.map((line, at) => ({ line, begin: () => begin(at) })), { line: "", begin: () => begin(lines.length) });
    if (!this.talking) this.next();
  }
  failTurn(line: string) { clearTimeout(this.turn?.timer); this.turn = null; this.speak([line], false); this.settle(); }
}
