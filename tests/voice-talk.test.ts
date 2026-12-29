import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { awayLine, isEcho, pickVoice, speechText, takeSentences, voiceCommand, VoiceTalk, type Recognizer, type VoiceView } from "../apps/web/lib/voice-talk";

describe("소리로 읽을 글", () => {
  it("꾸밈·코드·표·주소를 걷어 낸다", () => {
    expect(speechText("## 다음\n- **빨간 선**은 `3V3`에 → 이어요\n| 핀 | 선 |\n|---|---|\n[안내](https://a.b/c) https://x.y/z ✅")).toBe("다음 빨간 선은 3V3에, 이어요 안내");
    expect(speechText("```c\nint a;\n```")).toBe("");
  });
  it("끝난 문장만 꺼내고, 번호와 소수점에서는 자르지 않는다", () => {
    expect(takeSentences("선은 1.5mm예요. 다음은", 0)).toEqual({ say: ["선은 1.5mm예요."], next: 11 });
    expect(takeSentences("1. 빨간 선 먼저", 0).say).toEqual([]);
    expect(takeSentences("1. 빨간 선 먼저", 0, true).say).toEqual(["1. 빨간 선 먼저"]);
  });
  it("흘러오는 대로 나눠 받아도 빠지거나 겹치는 말이 없다", () => {
    const all = "잠시만요, 핀을 알아보고 올게요.\n\n빨간 선은 3V3이에요! 코드는 화면에 적어 뒀어요.\n```c\nint a = 1. ;\n```\n끝이에요";
    let at = 0; const said: string[] = [];
    for (let n = 1; n <= all.length; n++) { const r = takeSentences(all.slice(0, n), at, n === all.length); said.push(...r.say); at = r.next; }
    expect(said).toEqual(["잠시만요, 핀을 알아보고 올게요.", "빨간 선은 3V3이에요!", "코드는 화면에 적어 뒀어요.", "끝이에요"]);
  });
  it("긴 문장은 나눠 읽는다", () => { const long = "빨간 선을 이어요, ".repeat(30); const say = takeSentences(long, 0, true).say; expect(say.length).toBeGreaterThan(2); expect(Math.max(...say.map((s) => s.length))).toBeLessThanOrEqual(110); });
});

it("내 목소리와 사용자의 말을 가른다", () => {
  const spoken = "빨간 선은 3V3 핀에 이어 주세요. 그다음 검은 선이에요.";
  expect(isEcho("빨간 선은 3V3 핀에 이어주세요", spoken)).toBe(true);
  expect(isEcho("빨간 서는 3V3 핀에 이어 주세요", spoken)).toBe(true);
  expect(isEcho("잠깐 노란 선은 어디야", spoken)).toBe(false);
});
it("화면이 바로 하는 말", () => {
  expect([voiceCommand("멈춰."), voiceCommand("다시 말해 줘"), voiceCommand("음성 대화 끝"), voiceCommand("모터를 멈춰 줘"), voiceCommand("다시 컴파일해 줘"), voiceCommand("다음")]).toEqual(["hush", "again", "end", null, null, null]);
});
it("하는 일에 맞춰 다녀온다고 말한다", () => { expect(awayLine("웹 검색")).toBe("잠시만요, 자료를 찾아보고 올게요."); expect(awayLine("무언가")).toBe("잠시만요, 알아보고 올게요."); });
it("한국어 목소리를 고른다", () => { expect(pickVoice([{ name: "Heami", lang: "ko-KR" }, { name: "Google 한국의", lang: "ko-KR" }, { name: "Aria Natural", lang: "en-US" }])?.name).toBe("Google 한국의"); expect(pickVoice([{ name: "x", lang: "en" }])).toBeNull(); });

describe("주고받기", () => {
  beforeEach(() => { vi.useFakeTimers(); }); afterEach(() => { vi.useRealTimers(); });
  function setup(bargeIn = true) {
    const recs: Array<Recognizer & { live: boolean }> = []; const sent: string[] = []; const drafts: string[] = []; const said: string[] = []; let view!: VoiceView; let done: (() => void) | null = null;
    const talk = new VoiceTalk({ bargeIn, onView: (v) => { view = v; }, onHeard: (t) => sent.push(t), onDraft: (t) => drafts.push(t),
      mouth: { say: (t, d) => { said.push(t); done = d; }, stop: () => { done = null; } },
      make: () => { const r = { lang: "", continuous: false, interimResults: false, onresult: null, onerror: null, onend: null, live: false, start() { this.live = true; }, abort() { this.live = false; } } as Recognizer & { live: boolean }; recs.push(r); return r; } });
    const live = () => recs.filter((r) => r.live);
    const hear = (text: string, isFinal = true) => live()[0].onresult!({ resultIndex: 0, results: [{ isFinal, 0: { transcript: text } }] });
    const spoke = () => { const d = done; done = null; d?.(); };
    return { talk, sent, drafts, said, hear, live, spoke, view: () => view };
  }
  it("말이 끝나면 한 번만 보낸다", () => {
    const s = setup(); s.talk.start("talk"); s.hear("다음 선은", false); vi.advanceTimersByTime(1000); s.hear("다음 선은 뭐야", false); vi.advanceTimersByTime(1000); expect(s.sent).toEqual([]);
    vi.advanceTimersByTime(2000); expect(s.sent).toEqual(["다음 선은 뭐야"]); expect(s.live()).toHaveLength(1); vi.advanceTimersByTime(5000); expect(s.sent).toHaveLength(1);
  });
  it("AI가 한 '잠시만요'를 먼저 읽고, 돌아와서 답을 읽는다", () => {
    const s = setup(); s.talk.start("talk"); s.talk.feed("a", "", ""); s.talk.feed("a", "잠시만요, 핀을 알아보고 올게요.", ""); s.talk.feed("a", "잠시만요, 핀을 알아보고 올게요.", "설계 읽기");
    expect(s.said).toEqual(["잠시만요, 핀을 알아보고 올게요."]); s.spoke(); expect(s.view().state).toBe("away");
    s.talk.finishTurn("a", "잠시만요, 핀을 알아보고 올게요.\n\n4번 핀이에요"); expect(s.said.at(-1)).toBe("4번 핀이에요"); s.spoke(); expect(s.view().state).toBe("listen"); expect(s.said).toHaveLength(2);
  });
  it("말없이 도구부터 부르면 화면이 대신 말하고, 오래 걸리면 한 번씩 알린다", () => {
    const s = setup(); s.talk.start("talk"); s.talk.feed("a", "", ""); s.talk.feed("a", "", "웹 검색"); expect(s.said).toEqual(["잠시만요, 자료를 찾아보고 올게요."]); s.spoke();
    vi.advanceTimersByTime(25_100); expect(s.said.at(-1)).toBe("아직 알아보는 중이에요."); s.spoke(); s.talk.finishTurn("a", ""); vi.advanceTimersByTime(60_000); expect(s.said).toHaveLength(2);
  });
  it("말하는 중에 끼어들면 멈추고, 남은 답은 읽지 않고, 새 말을 보낸다", () => {
    const s = setup(); s.talk.start("talk"); s.talk.feed("a", "", ""); s.talk.feed("a", "빨간 선은 3V3 핀에 이어요. 그다음 ", "");
    s.hear("빨간 선은 3V3 핀에", false); expect(s.view().state).toBe("speak"); // 스피커에서 돌아온 내 목소리
    s.hear("잠깐 노란 선은 어디야"); expect(s.view().state).not.toBe("speak");
    s.talk.feed("a", "빨간 선은 3V3 핀에 이어요. 그다음 검은 선이에요. ", ""); expect(s.said).toEqual(["빨간 선은 3V3 핀에 이어요."]);
    vi.advanceTimersByTime(1300); expect(s.sent).toEqual(["잠깐 노란 선은 어디야"]); expect(s.said.at(-1)).toBe("네, 이어서 답할게요.");
  });
  it("휴대폰: 말하는 동안에는 듣지 않고, 다 말하면 다시 듣는다", () => {
    const s = setup(false); s.talk.start("talk"); s.talk.feed("a", "", ""); s.talk.finishTurn("a", "네."); expect(s.live()).toHaveLength(0); s.spoke(); expect(s.live()).toHaveLength(1);
  });
  it("다시 말해 달라면 AI를 부르지 않고 마지막 답을 읽는다", () => {
    const s = setup(); s.talk.start("talk"); s.talk.feed("a", "", ""); s.talk.finishTurn("a", "4번 핀이에요."); s.spoke(); vi.advanceTimersByTime(3000); s.hear("다시 말해 줘"); vi.advanceTimersByTime(1300); expect(s.sent).toEqual([]); expect(s.said).toEqual(["4번 핀이에요.", "4번 핀이에요."]);
  });
  it("음성을 켜기 전에 나온 앞부분은 읽지 않는다", () => { const s = setup(); s.talk.feed("a", "앞부분이에요. ", ""); s.talk.start("talk"); s.talk.feed("a", "앞부분이에요. ", ""); s.talk.finishTurn("a", "앞부분이에요. 뒷부분이에요."); expect(s.said).toEqual(["뒷부분이에요."]); });
  it("받아쓰기는 적기만 하고, 음소거와 끝내기는 마이크를 놓는다", () => {
    const s = setup(); s.talk.start("dictate"); s.hear("케이블 길이"); vi.advanceTimersByTime(5000); expect(s.drafts.at(-1)).toBe("케이블 길이"); expect(s.sent).toEqual([]); s.talk.stop(); expect(s.live()).toHaveLength(0);
    s.talk.start("talk"); s.talk.mute(); vi.advanceTimersByTime(3000); expect(s.live()).toHaveLength(0); s.talk.mute(); expect(s.live()).toHaveLength(1);
  });
  it("마이크를 막아 두었으면 끄고 까닭을 말한다. 저절로 끊기면 다시 듣는다", () => {
    const s = setup(); s.talk.start("talk"); s.live()[0].live = false; s.talk["rec"]!.onend!(); vi.advanceTimersByTime(1000); expect(s.live()).toHaveLength(1);
    s.live()[0].onerror!({ error: "not-allowed" }); expect(s.view().mode).toBe("off"); expect(s.view().error).toContain("마이크");
  });
});
