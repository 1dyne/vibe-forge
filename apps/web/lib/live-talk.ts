// 만들기 화면의 실시간 대화: 통화처럼 말로 묻고, 필요할 때 카메라로 한 장만 보여 준다.
// 듣기·읽기는 lib/voice-talk.ts, 화면은 app/build-guide/live-call.tsx. 여기는 카메라, 셈과 촬영, 보여 달라는 말 가르기만 맡는다.
// 영상은 이 기기 밖으로 나가지 않는다. 나가는 것은 사람이 보낸 정지 화면 한 장뿐이다.

export type Shot = { name: string; dataUrl: string };

/** 설계나 화면 속의 것을 봐 달라는 말: 카메라가 아니라 대장이 읽으면 된다 */
const ON_SCREEN = /설계|회로도|코드|펌웨어|목록|링크|주소|화면|파일|가격|메일|기록|설명서|도면|그림|3d|자료|채팅|일정/i;
const PLEASE = "(?:줘|줘요|주라|줄래|줄래요|주세요|주실래요|주시겠어요|줄 수 있어|줄 수 있어요|주실 수 있어요|줄게)";
/** 카메라로 보여 주겠다는 말이 확실한가. 아리송하면 아니라고 한다: 그때는 '보여 주기' 단추가 있다 */
export function wantsLook(heard: string): boolean {
  const said = heard.toLowerCase().replace(/[^\p{L}\p{N}\s]/gu, " ").replace(/\s+/g, " ").trim();
  if (!said || /(^|\s)안\s?(봐|보)/.test(said)) return false;
  if (ON_SCREEN.test(said.replace(/(설계도?|회로도|그림|도면|화면)(대로|처럼|이랑|하고|와|과)/g, ""))) return false;
  if (/(보여\s?(줄게|줄게요|드릴게|드릴게요)|카메라로\s?(봐|보).*|사진\s?(좀\s)?찍어\s?(줘|줘요|주세요|봐))$/.test(said)) return true;
  if (/^((이거|이것|여기|지금|이제)\s)?(잘\s)?보(여|여요|이지|이죠|이니|이나요)$/.test(said)) return true;
  const look = new RegExp(`^(.*?)(봐\\s?(?:좀\\s)?${PLEASE}|봐\\s?봐(?:요)?|봐 보세요|봐)$`).exec(said);
  if (!look) return false;
  // '찾아봐 줘', '해 봐'의 '봐'는 보는 것이 아니다. '살펴봐 줘'는 본다
  const before = look[1].trimEnd(), word = before.split(" ").at(-1) ?? "";
  if (/(살펴|들여다)$/.test(word)) return true;
  if (/[아어여해려와워겨쳐켜꿔러써꺼빼]$/.test(word)) return false;
  // '봐' 하나로 끝나면 무엇을 가리킬 때만
  return look[2] !== "봐" || /^(이거|이것|여기|이쪽|이 부분)( 좀)?$/.test(before);
}
/** 찍은 것을 보여 주는 동안의 말 */
export function shotCommand(heard: string): "retake" | "send" | "cancel" | null {
  const t = heard.replace(/[^\p{L}\p{N}]/gu, "");
  if (/^(사진)?(다시|한번더)(사진)?(찍(어|을게|을래|자))?(줘|줘요|주세요|요)?$/.test(t)) return "retake";
  if (/^(응|네|그래)?(이거|이걸로)?(보내|됐어)(줘|줘요|주세요|요)?$/.test(t)) return "send";
  if (/^(취소|보내지마)(해|해줘|해주세요|요|세요)?$/.test(t)) return "cancel";
  return null;
}

/** 얼마나 또렷한가: 옆 칸과의 차이가 얼마나 고르지 않은지(라플라시안의 분산). 흔들리면 작아진다 */
export function sharpness(rgba: ArrayLike<number>, width: number, height: number): number {
  const gray = new Float32Array(width * height);
  for (let i = 0; i < gray.length; i++) gray[i] = rgba[i * 4] * 0.299 + rgba[i * 4 + 1] * 0.587 + rgba[i * 4 + 2] * 0.114;
  let sum = 0, square = 0, n = 0;
  for (let y = 1; y < height - 1; y++) for (let x = 1; x < width - 1; x++) {
    const i = y * width + x, v = gray[i - 1] + gray[i + 1] + gray[i - width] + gray[i + width] - 4 * gray[i];
    sum += v; square += v * v; n++;
  }
  return n ? square / n - (sum / n) ** 2 : 0;
}

// ── 카메라 ──
type Track = { stop(): void; onended?: ((e: never) => unknown) | null };
type Stream = { getTracks(): Track[] };
export type Facing = "environment" | "user";
export type CameraState = "off" | "asking" | "on" | "denied" | "none" | "busy";
export type CameraView<S> = { state: CameraState; facing: Facing; stream: S | null };
/** 사람이 켤 때만 켜고, 끄면 그 자리에서 놓는다. 허락을 기다리는 사이에 껐으면 늦게 온 카메라도 바로 놓는다 */
export class Camera<S extends Stream> {
  view: CameraView<S> = { state: "off", facing: "environment", stream: null };
  private run = 0;
  constructor(private get: ((want: MediaStreamConstraints) => Promise<S>) | null, private onView: (view: CameraView<S>) => void) {}
  private show(part: Partial<CameraView<S>>) { this.view = { ...this.view, ...part }; this.onView(this.view); }
  private drop() { for (const track of this.view.stream?.getTracks() ?? []) { track.onended = null; track.stop(); } }
  async open(facing: Facing = this.view.facing): Promise<boolean> {
    const run = ++this.run; this.drop(); // 휴대폰은 카메라를 한 번에 하나만 연다: 앞의 것을 먼저 놓는다
    if (!this.get) { this.show({ state: "none", stream: null, facing }); return false; }
    this.show({ state: "asking", stream: null, facing });
    try {
      const stream = await this.get({ audio: false, video: { facingMode: { ideal: facing }, width: { ideal: 1920 }, height: { ideal: 1080 } } });
      if (run !== this.run) { for (const track of stream.getTracks()) track.stop(); return false; }
      for (const track of stream.getTracks()) track.onended = () => { if (run === this.run) this.close(); };
      this.show({ state: "on", stream }); return true;
    } catch (caught) {
      if (run !== this.run) return false;
      const name = (caught as { name?: string })?.name ?? "";
      this.show({ state: /NotAllowed|Security/.test(name) ? "denied" : /NotFound|Overconstrained/.test(name) ? "none" : "busy", stream: null }); return false;
    }
  }
  flip() { return this.open(this.view.facing === "environment" ? "user" : "environment"); }
  close() { this.run++; this.drop(); this.show({ state: "off", stream: null }); }
}

// ── 한 장 찍기 ──
export type SnapView = { state: "idle" | "count" | "grab" | "show"; n: number; shot: Shot | null; question: string };
const BEAT_MS = 700, LATE_MS = 2200, SHOW_MS = 3500, HOLD_MS = 12_000;
export const COUNT_LINES = ["가만히 있어 주세요. 셋.", "둘.", "하나."];
type SnapDeps = { /** 마디마다 말하고, 그 마디를 말하기 시작할 때와 다 말했을 때 부른다. 찍는 순간에는 말하지 않는다: 아이폰은 말하는 동안 영상이 멈춘다 */ say: (lines: string[], begin: (at: number) => void) => void; grab: () => Promise<Shot | null>; /** 사람이 말하는 중이면 보내기를 잠깐 미룬다 */ talking: () => boolean; onView: (view: SnapView) => void; onSend: (question: string, shot: Shot) => void; onFail: (question: string) => void };
/** 셋·둘·하나 → 한 장 → 잠깐 보여 주고 보낸다. 셈은 소리에 맞추되, 소리가 없거나 끊겨도 멈추지 않는다 */
export class Snap {
  view: SnapView = { state: "idle", n: 0, shot: null, question: "" };
  private run = 0; private timer?: ReturnType<typeof setTimeout>;
  constructor(private deps: SnapDeps) {}
  private show(part: Partial<SnapView>) { this.view = { ...this.view, ...part }; this.deps.onView(this.view); }
  get active() { return this.view.state !== "idle"; }
  start(question: string) {
    clearTimeout(this.timer); const run = ++this.run; let heard = 0, waited = 0;
    this.show({ state: "count", n: 3, shot: null, question });
    this.deps.say(COUNT_LINES, (at) => { heard = at; });
    const beat = () => {
      if (run !== this.run) return; waited += 100;
      if ((heard > 3 - this.view.n && waited >= BEAT_MS) || waited >= LATE_MS) { waited = 0; if (this.view.n === 1) { void this.shoot(run); return; } this.show({ n: this.view.n - 1 }); }
      this.timer = setTimeout(beat, 100);
    };
    this.timer = setTimeout(beat, 100);
  }
  private async shoot(run: number) {
    this.show({ state: "grab", n: 0 });
    const shot = await this.deps.grab().catch(() => null);
    if (run !== this.run) return;
    if (!shot) { const { question } = this.view; this.cancel(); this.deps.onFail(question); return; }
    this.show({ state: "show", shot });
    let waited = 0;
    const wait = (ms: number) => { this.timer = setTimeout(() => { waited += ms; if (this.deps.talking() && waited < HOLD_MS) wait(500); else this.send(); }, ms); };
    wait(SHOW_MS);
  }
  /** 찍는 동안 더 한 말은 그 사진의 물음에 붙인다 */
  add(said: string) { if (this.active) this.show({ question: `${this.view.question} ${said}`.trim() }); }
  retake() { this.start(this.view.question); }
  send() { const { shot, question } = this.view; if (this.view.state !== "show" || !shot) return; this.cancel(); this.deps.onSend(question, shot); }
  cancel() { clearTimeout(this.timer); this.run++; this.show({ state: "idle", n: 0, shot: null, question: "" }); }
}

/** 흐르던 답이 끝났을 때 마저 읽을 글. 기록에 남은 답이 흘러온 글을 잇고 있으면 그 답이 온전하다 */
export const wholeAnswer = (streamed: string, kept: string | null | undefined): string => !kept ? streamed : !streamed || kept.startsWith(streamed.trim()) ? kept : streamed;
