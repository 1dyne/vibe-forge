import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Camera, COUNT_LINES, sharpness, shotCommand, Snap, wantsLook, wholeAnswer, type CameraView, type Shot, type SnapView } from "../apps/web/lib/live-talk";
import { checkLine, LIVE_NOTE, VoiceTalk, voiceCommand, type Recognizer, type VoiceView } from "../apps/web/lib/voice-talk";
import { TOOL_LABELS } from "../apps/web/lib/tool-labels";
import { liveTalkOf } from "../apps/web/app/build-guide/live-talk-of";
import { emptyProgress, reduceProgress } from "../apps/web/lib/turn-progress";

it("봐 달라는 말이 확실할 때만 찍는다", () => {
  for (const said of ["봐 줘", "이거 봐 줘.", "납땜 좀 봐줘", "이거 맞게 됐는지 봐 주세요", "잘 붙었나 봐 줄래?", "이거 봐봐", "여기 봐", "카메라로 보여 줄게", "보여줄게요", "사진 찍어 줘", "이거 보여?", "설계대로 이었는지 봐 줘", "좀 살펴봐 줘"]) expect(wantsLook(said), said).toBe(true);
  for (const said of ["", "다음은 뭐야", "설계도 봐 줘", "코드 좀 봐줘", "가격 찾아봐 줘", "한번 알아봐 줘", "먼저 해 봐", "켜 봐", "안 봐 줘도 돼", "아까 봐 줘서 고마워", "화면에 보여 줘", "불이 안 보여", "전원 켜 보고 말할게", "봐 줄 필요 없어"]) expect(wantsLook(said), said).toBe(false);
});
it("찍은 것을 보는 동안의 말", () => {
  expect(["다시", "다시 찍어 줘", "한 번 더", "보내 줘", "취소", "이 선 말이야", "다시 납땜했어"].map(shotCommand)).toEqual(["retake", "retake", "retake", "send", "cancel", null, null]);
  expect(voiceCommand("통화 끝")).toBe("end"); expect(voiceCommand("선을 끊어 줘")).toBeNull();
});
it("하는 일은 실제로 온 글에서만 말하고, 모르면 확인하고 있다고만 한다", () => {
  expect(["만들기 가이드 읽기", "프로젝트 상태 읽기", "부품 고르는 중 2/7", "모터 코드를 만드는 중", "관절 힘·무게중심 계산"].map(checkLine)).toEqual(["만들기 가이드 읽고 있어요.", "프로젝트 상태 읽고 있어요.", "부품 고르고 있어요.", "모터 코드를 만들고 있어요.", "관절 힘·무게중심 계산 중이에요."]);
  expect(["", "생각하는 중", "답을 쓰는 중", "달그락 도구 쓰기", "Bash"].map(checkLine)).toEqual(Array(5).fill("확인하고 있어요."));
  for (const label of Object.values(TOOL_LABELS)) expect(checkLine(label), label).toMatch(/요\.$/);
  const run = reduceProgress(emptyProgress(), { type: "status", text: "만들기 가이드 읽기", step: { id: "1", state: "run" } });
  expect(liveTalkOf("a", { user: "", text: "", progress: run }).step).toBe("만들기 가이드 읽기");
  const read = reduceProgress(run, { type: "status", text: "", step: { id: "1", state: "ok" } }); expect(liveTalkOf("a", { user: "", text: "", progress: read }).step).toBe("만들기 가이드 읽기"); // 읽은 것을 보는 동안
  expect(liveTalkOf("a", { user: "", text: "답", progress: reduceProgress(read, { type: "delta" }) }).step).toBe("");
  expect(liveTalkOf("a", { user: "", text: "", step: "대장에게 전하는 중", progress: emptyProgress() }).step).toBe(""); // 도구가 아니면 하는 일이 아니다
  expect(LIVE_NOTE).toContain("짐작하지 말고");
});
it("또렷한 장을 고르고, 끝난 답을 온전히 읽는다", () => {
  const make = (soft: number) => { const out: number[] = []; for (let y = 0; y < 24; y++) for (let x = 0; x < 24; x++) { const v = 128 + 100 * Math.max(-1, Math.min(1, Math.sin(x) * soft)); out.push(v, v, v, 255); } return out; };
  expect(sharpness(make(9), 24, 24)).toBeGreaterThan(sharpness(make(0.3), 24, 24)); expect(sharpness([], 0, 0)).toBe(0);
  expect(wholeAnswer("잘 됐어요. ", "잘 됐어요. 다음이에요.")).toBe("잘 됐어요. 다음이에요."); expect(wholeAnswer("", "답")).toBe("답"); expect(wholeAnswer("흘러온 답", null)).toBe("흘러온 답"); expect(wholeAnswer("흘러온 답", "다른 글")).toBe("흘러온 답");
});

describe("카메라", () => {
  const stream = () => { const track = { stop: vi.fn(), onended: null }; return { track, getTracks: () => [track] }; };
  type S = ReturnType<typeof stream>;
  const setup = (get: ((c: MediaStreamConstraints) => Promise<S>) | null) => { const views: CameraView<S>[] = []; return { views, camera: new Camera<S>(get, (v) => views.push(v)) }; };
  it("뒤쪽이 기본이고 소리는 받지 않는다. 바꾸면 앞의 것을 놓고, 끄면 바로 놓는다", async () => {
    const made: S[] = [], asked: MediaStreamConstraints[] = [];
    const { camera } = setup(async (c) => { asked.push(c); made.push(stream()); return made.at(-1)!; });
    expect(asked).toHaveLength(0); await camera.open(); expect(camera.view.state).toBe("on"); expect(asked[0]).toMatchObject({ audio: false, video: { facingMode: { ideal: "environment" } } });
    await camera.flip(); expect(made[0].track.stop).toHaveBeenCalled(); expect(asked[1]).toMatchObject({ video: { facingMode: { ideal: "user" } } });
    camera.close(); expect(made[1].track.stop).toHaveBeenCalled(); expect(camera.view).toMatchObject({ state: "off", stream: null });
  });
  it("허락을 기다리는 사이에 끝냈으면, 늦게 온 카메라도 놓는다", async () => {
    let give!: (s: S) => void; const late = stream(); const { camera } = setup(() => new Promise((r) => { give = r; }));
    const opening = camera.open(); camera.close(); give(late); expect(await opening).toBe(false); expect(late.track.stop).toHaveBeenCalled(); expect(camera.view.state).toBe("off");
  });
  it("거절과 없음을 가른다", async () => {
    const no = async (name: string) => { const { camera } = setup(async () => { throw Object.assign(new Error(name), { name }); }); await camera.open(); return camera.view.state; };
    expect([await no("NotAllowedError"), await no("NotFoundError"), await no("NotReadableError")]).toEqual(["denied", "none", "busy"]);
    const { camera } = setup(null); await camera.open(); expect(camera.view.state).toBe("none");
  });
});

describe("한 장 찍기", () => {
  beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });
  const photo: Shot = { name: "a.jpg", dataUrl: "data:," };
  function setup(grab: () => Promise<Shot | null> = async () => photo) {
    const sent: Array<[string, Shot]> = [], failed: string[] = [], lines: string[][] = []; let begin!: (at: number) => void; const now = { talking: false }; let view!: SnapView;
    const snap = new Snap({ say: (l, b) => { lines.push(l); begin = b; }, grab, talking: () => now.talking, onView: (v) => { view = v; }, onSend: (q, s) => sent.push([q, s]), onFail: (q) => failed.push(q) });
    return { snap, sent, failed, lines, now, begin: (at: number) => begin(at), view: () => view };
  }
  it("셈은 소리에 맞춰 가고, 찍은 뒤 잠깐 보여 주고 한 번만 보낸다", async () => {
    const s = setup(); s.snap.start("맞아?"); expect(s.lines[0]).toEqual(COUNT_LINES); expect(s.view().n).toBe(3);
    s.begin(0); await vi.advanceTimersByTimeAsync(1500); expect(s.view().n).toBe(3); s.begin(1); await vi.advanceTimersByTimeAsync(100); expect(s.view().n).toBe(2);
    s.begin(2); await vi.advanceTimersByTimeAsync(700); expect(s.view().n).toBe(1); s.begin(3); await vi.advanceTimersByTimeAsync(700); expect(s.view().state).toBe("show"); expect(s.sent).toEqual([]);
    await vi.advanceTimersByTimeAsync(20_000); expect(s.sent).toEqual([["맞아?", photo]]); expect(s.view().state).toBe("idle");
  });
  it("소리가 없어도 끝까지 세고, 소리가 한꺼번에 끝나도 너무 빨리 세지 않는다", async () => {
    const s = setup(); s.snap.start(""); await vi.advanceTimersByTimeAsync(7000); expect(s.view().state).toBe("show");
    const q = setup(); q.snap.start(""); q.begin(3); await vi.advanceTimersByTimeAsync(1900); expect(q.view().state).toBe("count"); await vi.advanceTimersByTimeAsync(300); expect(q.view().state).toBe("show");
  });
  it("다시 찍기와 취소는 보내지 않는다. 더 한 말은 물음에 붙고, 말하는 중이면 기다린다", async () => {
    const s = setup(); s.snap.start("이거"); await vi.advanceTimersByTimeAsync(7000); s.snap.retake(); expect(s.view()).toMatchObject({ state: "count", shot: null, question: "이거" });
    await vi.advanceTimersByTimeAsync(7000); s.now.talking = true; await vi.advanceTimersByTimeAsync(5000); expect(s.sent).toEqual([]); s.snap.add("맞아?"); s.now.talking = false; await vi.advanceTimersByTimeAsync(600); expect(s.sent).toEqual([["이거 맞아?", photo]]);
    s.snap.start("또"); await vi.advanceTimersByTimeAsync(7000); s.snap.cancel(); await vi.advanceTimersByTimeAsync(20_000); expect(s.sent).toHaveLength(1);
  });
  it("못 찍었으면 물음을 돌려준다", async () => { const s = setup(async () => null); s.snap.start("봐 줘"); await vi.advanceTimersByTimeAsync(7000); expect(s.failed).toEqual(["봐 줘"]); expect(s.view().state).toBe("idle"); });
});

describe("실시간 대화의 음성", () => {
  beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });
  function setup(make?: () => Recognizer) {
    const recs: Array<Recognizer & { live: boolean }> = [], said: string[] = [], sent: string[] = []; let view!: VoiceView, done: (() => void) | null = null;
    const talk = new VoiceTalk({ call: true, bargeIn: false, onView: (v) => { view = v; }, onHeard: (t) => sent.push(t), onDraft: () => {}, mouth: { say: (t, d) => { said.push(t); done = d; }, stop: () => { done = null; } },
      make: make ?? (() => { const r = { lang: "", continuous: false, interimResults: false, onresult: null, onerror: null, onend: null, live: false, start() { this.live = true; }, abort() { this.live = false; } } as Recognizer & { live: boolean }; recs.push(r); return r; }) });
    return { talk, said, sent, live: () => recs.filter((r) => r.live), spoke: () => { const d = done; done = null; d?.(); }, view: () => view };
  }
  it("듣는 중 → 확인 중 → 말하는 중 → 듣는 중. 흘러오는 답은 문장이 끝나는 대로 읽는다", () => {
    const s = setup(); s.talk.start("talk"); expect(s.view().state).toBe("listen"); s.talk.feed("a", "", ""); expect(s.view().state).toBe("wait");
    s.talk.feed("a", "납땜 자리를 볼게요. 가운데 핀이", ""); expect(s.said).toEqual(["납땜 자리를 볼게요."]); expect(s.view().state).toBe("speak"); expect(s.live()).toHaveLength(0);
    s.talk.finishTurn("a", "납땜 자리를 볼게요. 가운데 핀이 옆과 붙었어요."); s.spoke(); expect(s.said.at(-1)).toBe("가운데 핀이 옆과 붙었어요."); s.spoke(); expect(s.view().state).toBe("listen"); expect(s.live()).toHaveLength(1);
  });
  it("기다리는 동안 실제로 하는 일을 한 번씩 말한다", () => {
    const s = setup(); s.talk.start("talk"); s.talk.feed("a", "", ""); vi.advanceTimersByTime(2600); expect(s.said).toEqual(["확인하고 있어요."]); s.spoke();
    s.talk.feed("a", "", "만들기 가이드 읽기"); vi.advanceTimersByTime(2600); expect(s.said.at(-1)).toBe("만들기 가이드 읽고 있어요."); s.spoke();
    s.talk.feed("a", "", ""); s.talk.feed("a", "", "만들기 가이드 읽기"); vi.advanceTimersByTime(10_000); expect(s.said).toHaveLength(2); vi.advanceTimersByTime(20_000); expect(s.said.at(-1)).toBe("아직 확인하고 있어요.");
  });
  it("마이크를 못 써도 답은 읽고, 다시 켤 수 있다", () => {
    const s = setup(); s.talk.start("talk"); s.live()[0].onerror!({ error: "not-allowed" }); expect(s.view()).toMatchObject({ mode: "talk", muted: true }); expect(s.view().error).toContain("마이크"); expect(s.live()).toHaveLength(0);
    s.talk.feed("a", "", ""); s.talk.finishTurn("a", "네."); expect(s.said).toEqual(["네."]); s.spoke(); s.talk.mute(); expect(s.view()).toMatchObject({ muted: false, error: null }); expect(s.live()).toHaveLength(1);
    const none = setup(() => { throw new Error("없음"); }); none.talk.start("talk"); expect(none.view()).toMatchObject({ mode: "talk", muted: true });
  });
  it("셈은 마디마다 알리고, 끝내면 마이크도 말도 멈춘다", () => {
    const s = setup(); s.talk.start("talk"); const at: number[] = []; s.talk.beat(["셋", "둘"], (n) => at.push(n)); expect(at).toEqual([0]); s.spoke(); expect(at).toEqual([0, 1]); s.spoke(); expect(at).toEqual([0, 1, 2]); expect(s.view().state).toBe("listen");
    s.talk.stop(); expect(s.view().mode).toBe("off"); expect(s.live()).toHaveLength(0); vi.advanceTimersByTime(60_000); expect(s.live()).toHaveLength(0); expect(s.said).toEqual(["셋", "둘"]);
  });
});
