// 실제 AI로 돌려 보며 찾은 흠(2027-01-02): 작은 케이스의 '출력 72시간', 하지 않은 검색을 막혔다고 한 말, 이어 갈 단추, 마우스 안내.
import { describe, expect, it } from "vitest";
import { continueOffer, leavesWork } from "../apps/web/lib/continue-ask";
import { primaryFor } from "../apps/web/lib/forge-tabs";
import { designEndText, designRunOf, instructionState } from "../apps/web/lib/web-ai/instruction";
import { WRAPPED_NOTE } from "../apps/web/lib/web-ai/server-turn";
import { liveDocument } from "../apps/web/lib/live-concept";
import { dropWaitHours, plannedPrintHours, waitNotPrint } from "../apps/web/lib/print-time";
import type { ChatMessage, HousingRegion, LocalProject } from "../apps/web/lib/project-types";
import { failedSearches, searchFactNote, trueSearchWords } from "../apps/web/lib/web-ai/search-facts";
import { fakeWebSearch } from "../apps/web/lib/web-ai/model";

describe("출력 시간은 프린터가 도는 시간이다", () => {
  const form = { shape: [{ name: "케이스", primitive: "box", size: [32, 44, 15], position: [0, 0, 0] }, { name: "큰 통", primitive: "box", size: [220, 220, 200], position: [0, 0, 0] }] } as unknown as LocalProject["productForm"];
  const region = (timeHours: number | null, shape = 0, method = "print_fdm") => ({ id: "case", name: "케이스", shapeRefs: [shape], method, timeHours }) as unknown as HousingRegion;
  it("작은 케이스에 적힌 72시간은 쓰지 않고, 그럴듯한 값은 그대로 쓴다", () => {
    expect(plannedPrintHours({ regions: [region(72)] }, form)).toBeNull();
    for (const hours of [0.5, 1, 1.5, 2]) expect(plannedPrintHours({ regions: [region(hours)] }, form)).toBe(hours);
    expect(plannedPrintHours({ regions: [region(40, 1)] }, form)).toBe(40);
  });
  it("저장할 때 뺀 값과 까닭을 대장에게 알리고, 크기를 모르거나 프린트가 아니면 건드리지 않는다", () => {
    const list = [region(72), region(1)], said = dropWaitHours(list, form);
    expect(list.map((r) => r.timeHours)).toEqual([null, 1]);
    expect(said).toHaveLength(1); expect(said[0]).toContain("72시간");
    expect(waitNotPrint(region(72, 0, "soft_cast"), form)).toBe(false);
    expect(waitNotPrint(region(72, 9), form)).toBe(false);
  });
});

describe("검색 이야기는 사실대로", () => {
  const none = { on: true, done: 0, failed: 0, spent: false };
  it("하지 않은 검색을 막혔다거나 한도에 걸렸다고 하면 까닭만 바꾼다", () => {
    expect(trueSearchWords("살 곳은 웹 검색이 막혀서 한 종도 찾지 못했어요. 24종은 '가게에서 찾기'를 눌러요.", none)).toBe("살 곳은 이번에는 웹 검색을 하지 않아서 한 종도 찾지 못했어요. 24종은 '가게에서 찾기'를 눌러요.");
    expect(trueSearchWords("상품 페이지는 이번에 웹 검색 한도에 걸려 한 종도 찾지 못했어요.", none)).toBe("상품 페이지는 이번에는 웹 검색을 하지 않아서 한 종도 찾지 못했어요.");
    expect(trueSearchWords("웹 검색이 막혀 있어요.", none)).toBe("이번에는 웹 검색을 하지 않았어요.");
    expect(trueSearchWords("웹 검색 한도가 차서 나머지는 못 찾았어요", { ...none, done: 2 })).toBe("이번에는 웹 검색을 2번만 해서 나머지는 못 찾았어요");
  });
  it("정말 막혔거나 다 썼으면, 그리고 다른 이야기면 그대로 둔다", () => {
    const said = "웹 검색이 막혀서 못 찾았어요.";
    expect(trueSearchWords(said, { ...none, failed: 1 })).toBe(said);
    expect(trueSearchWords("웹 검색 한도에 걸려 못 찾았어요.", { ...none, done: 10, spent: true })).toContain("한도에 걸려");
    for (const text of ["웹 검색 한도 안에서 찾아볼게요.", "통풍구가 막혀서 뜨거워요.", "앞선 답에서 웹 검색이 막혀서 비워 뒀어요."]) expect(trueSearchWords(text, none)).toBe(text);
  });
  it("값을 내지 않은 실패한 검색도 센다", () => {
    expect(failedSearches([...fakeWebSearch("a", [], "too_many_requests"), ...fakeWebSearch("b", [{ url: "https://a.kr", title: "a" }])])).toEqual(["too_many_requests"]);
    expect(searchFactNote({ ...none, failed: 1 }, 9)).toContain("오류로 안 된 것 1번");
    expect(searchFactNote(none, 10)).toContain("지금 찾아요"); expect(searchFactNote(none)).not.toContain("지금 찾아요");
  });
});

describe("이어 갈 단추", () => {
  it.each(["설계가 준비됐어요. 다음 차례에 하우징 계획을 고칠게요.", "케이스는 다음 답에서 다시 맞출게요.", "여기까지 하고 답했어요. 남은 일은 “이어서 해 주세요”라고 보내면 이어 가요."])("남긴 일이 있으면 보인다: %s", (text) => expect(leavesWork(text)).toBe(true));
  it.each(["설계가 준비됐어요. 3D를 확인하고 '빌드 시작'을 눌러 주세요.", "다음 차례에 케이스를 고칠게요. 색은 무엇으로 할까요?", "부품이 오면 다음에 재 봐요.", "케이스를 고쳤어요."])("없으면 보이지 않는다: %s", (text) => expect(leavesWork(text)).toBe(false));
});

it("목업의 '마우스로 끌어'는 휴대폰에도 맞는 말로 보인다", () => {
  const doc = liveDocument("<p>마우스로 끌어 돌려 보세요. 마우스로 드래그해요. 마우스 받침대</p>", "https://forge.example");
  expect(doc).toContain("끌어 돌려 보세요. 드래그해요. 마우스 받침대"); expect(doc).not.toContain("마우스로");
});

describe("누르라고 한 단추는 화면에 있다", () => {
  const at = "2027-01-02T00:00:00.000Z";
  const say = (text: string, extra: object = {}) => ({ id: text.slice(0, 8), role: "assistant", agent: "chief", channel: "main", text, createdAt: at, ...extra }) as unknown as ChatMessage;
  const whole = { productForm: {}, buildPlan: {}, housing: { regions: [] }, assembly: { steps: [{}] }, build: { blueprint: { components: [] }, checks: [{ severity: "blocked", verdict: "fail", message: "상자 부품이 받침판 안에 안 들어가요" }] } };
  const project = (extra: object) => ({ id: "p", name: "연습", idea: "연습", slots: [], tasks: [], messages: [], buildStart: { startedAt: at }, workflow: { phase: "mockup", activeAgents: [], sharedUpdates: [], profile: {} }, ...whole, ...extra }) as unknown as LocalProject;
  const STUCK = "설계가 준비됐어요. 한 군데가 아직 막혀 있어요(상자 부품이 받침판 안에 안 들어간다는 검사). 지금 하실 일은 답 아래의 '이어서 하기'를 누르는 거예요.\n\n아직 실물로 확인되지 않은 영역이에요.\n\n이번 답 1,200원";
  const start = { label: "빌드 시작", act: "start", disabled: true } as const;

  it("막힌 검사가 남은 채 '끝남'으로 닫힌 설계: '이어서 하기'가 선다", () => {
    const p = project({ designRun: { state: "done", left: [], at } });
    expect(continueOffer(p, [say(STUCK)], start)).toEqual({ kind: "go" });
    // 답 뒤에 자동 기록이 붙어도 그대로다. 사람이 다음 말을 하면 거둔다
    expect(continueOffer(p, [say(STUCK), say("안전 검토를 했어요.", { shared: true })], start)).toEqual({ kind: "go" });
    expect(continueOffer(p, [say(STUCK), say("이어서 해 주세요", { role: "user" })], start)).toBeNull();
    // 오래된 기록이 '만드는 중'으로 남아 있어도 설계가 다 있으면 막지 않는다
    expect(continueOffer(project({ designRun: { state: "running", left: [], at } }), [say(STUCK)], start)).toEqual({ kind: "go" });
  });
  it("회로까지 저장된 채 끊긴 설계: 단추 자리에 '빌드 시작'이 있으므로 '이어서 설계'를 따로 둔다", () => {
    const p = project({ housing: undefined, assembly: undefined, designRun: { state: "cut", left: ["하우징", "조립 가이드"], at, presses: 1 } });
    expect(primaryFor(p, "imagine")?.act).toBe("start");
    expect(continueOffer(p, [say("'이어서 설계'를 누르면 남은 것부터 이어 가요.")], start)).toEqual({ kind: "resume", label: "이어서 설계" });
  });
  it("주 버튼에 '이어서 설계'가 보이면 겹쳐 두지 않고, 접어서 안 보이면 둔다", () => {
    const p = project({ build: undefined, housing: undefined, assembly: undefined, workflow: { phase: "brainstorm", activeAgents: [], sharedUpdates: [], profile: {} }, scope: { analysis: {} }, designRun: { state: "blocked", left: ["회로"], at, presses: 1 } }), main = primaryFor(p, "imagine")!;
    expect(main).toMatchObject({ act: "resume", label: "이어서 설계" });
    expect(continueOffer(p, [say("막혔어요.")], main)).toBeNull();
    expect(continueOffer(p, [say("막혔어요.")], null)).toEqual({ kind: "resume", label: "이어서 설계" });
  });
  it("조각이 남은 설계의 끝말은 화면에 있는 이름으로 부른다", () => {
    const state = instructionState(project({ housing: undefined })), run = designRunOf(state, false);
    expect(run.state).toBe("blocked");
    const text = designEndText({ state, run, stopped: null, finalText: "몸체가 막혔어요. '이어서 하기'를 눌러 주세요." });
    expect(text).toContain("'이어서 설계'를 눌러 주세요"); expect(text).not.toContain("이어서 하기");
  });
  it.each(["답 아래 **이어서 하기**를 누르면 돼요.", "이어서 하기 단추를 눌러 주세요. 색은 무엇으로 할까요?", WRAPPED_NOTE])("단추 이름을 대면 보인다: %s", (text) => expect(leavesWork(text)).toBe(true));
  it.each(["'이어서 하기'는 누르지 않아도 돼요.", "설계가 준비됐어요."])("누를 것이 없으면 보이지 않는다: %s", (text) => expect(leavesWork(text)).toBe(false));
});
