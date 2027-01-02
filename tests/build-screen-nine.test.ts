// 만들기 화면 점검에서 나온 것들. 픽스처는 모두 지어낸 것이다(걷는 로봇).
import { describe, expect, it } from "vitest";
import { editSteps, ensureBuildGuide, guideBrief, planRepeat, recordStep, serverSteps, tickSteps, viewBuildGuide, type BuildView, type EditInput } from "../apps/web/lib/build-guide";
import { deriveSessions } from "../apps/web/lib/build-guide/sessions";
import { demoBandProject } from "../apps/web/lib/build-guide/demo";
import { HousingView } from "../apps/web/app/housing-view";
import { housingMarkdown } from "../apps/web/lib/housing";
import { housingTimeText } from "../apps/web/lib/housing-time";
import { minutesText, stubEstimator } from "../apps/web/lib/build-guide/print-estimate";
import { closeLinked, linkedCards } from "../apps/web/lib/build-guide/step-cards";
import { personFindings } from "../apps/web/lib/build-guide/own-steps";
import { personStep, seeLine, seeLines, wordHints, SEE_MORE } from "../apps/web/lib/build-guide/see-words";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import SessionList, { headings } from "../apps/web/app/build-guide/session-list";
import { emptyBoard, type WorkCard } from "../apps/web/lib/board";
import { callsFor, noticeFrom } from "../apps/web/lib/calls";
import { firmwareRows } from "../apps/web/lib/firmware-devices";
import type { LocalProject } from "../apps/web/lib/project-types";
import { legsProject } from "./legs-fixture";

type Ready = Extract<BuildView, { state: "ready" }>;
const now = "2026-12-28T00:00:00.000Z";
const made = (p = legsProject()) => { ensureBuildGuide(p, now); return p; };
const view = (p: LocalProject) => { const v = viewBuildGuide(p); if (v.state !== "ready") throw new Error(v.code); return v as Ready; };
const done = (p: LocalProject, ...ids: string[]) => { for (const id of ids) p.buildGuide!.state = recordStep(p.buildGuide!, id, "done", "person", undefined, now); };
const edit = (p: LocalProject, ...edits: EditInput[]) => { const r = editSteps(p, serverSteps(p), p.buildGuide!.state, edits, () => "x", now); expect(r.missed).toEqual([]); p.buildGuide!.state = r.state; ensureBuildGuide(p, now); };
const card = (o: Partial<WorkCard>): WorkCard => ({ id: "c1", title: "조종기 배선", detail: "", owner: "hw", turn: "person", dependsOn: [], order: 0, createdAt: now, updatedAt: now, history: [], ...o });
const REST = "repeat@leg#rest";

describe("하루 나누기", () => {
  it("되풀이를 개수로 나눠 하루에 담고, 단계와 기록은 하나로 남는다", () => {
    const p = made(); p.buildGuide!.options = { sessionMinutes: 60 }; const s = p.buildGuide!.guide.steps.find((x) => x.id === REST)!, each = s.minutes / s.repeat!.units.length;
    const days = view(p).sessions.filter((d) => d.steps.some((x) => x.id === REST)); expect(days.length).toBeGreaterThan(1);
    expect(days.reduce((n, d) => n + d.parts![REST].to - d.parts![REST].from, 0)).toBe(s.repeat!.units.length);
    for (const d of days) expect(d.minutes).toBeLessThanOrEqual(Math.max(60, each));
    expect(view(p).steps.filter((x) => x.id === REST)).toHaveLength(1); expect(view(p).today!.total).toBe(p.buildGuide!.guide.steps.length);
  });
  it("하루에 한 장치나 한 가지 일만 있고, 날 이름이 그 일이다", () => {
    for (const d of view(made()).sessions) {
      const owners = new Set(d.steps.filter((s) => s.unit && s.unit.id !== "link").map((s) => s.unit!.id)), batches = new Set(d.steps.map((s) => s.batch));
      expect(owners.size <= 1 || batches.size === 1, `${d.title} ${[...owners]}`).toBe(true); expect(d.steps.filter((s) => s.kind === "prepare").length).toBeLessThanOrEqual(1); expect(d.work).toBeTruthy();
    }
    expect(view(made()).sessions.map((d) => d.work)).toContain("조종기 납땜");
  });
  it("오늘 개수를 바꾸면 날과 시간이 함께 바뀌고, 나머지는 뒤로 간다", () => {
    const p = made(); for (const s of view(p).steps.filter((x) => x.batch === "first")) done(p, s.id);
    const was = view(p); expect(was.current!.step.id).toBe(REST);
    p.buildGuide!.state = planRepeat(p.buildGuide!, REST, 1, now); const v = view(p), at = v.sessions.findIndex((d) => d.status === "now");
    expect(v.current!.step.today).toBe(1); expect(v.sessions[at].steps.map((s) => s.title)).toEqual(["같은 작업 1개"]); expect(v.today!.left).toBeLessThan(was.today!.left);
    const last = v.sessions.findLastIndex((d) => d.steps.some((s) => s.id === REST)), other = v.sessions.findIndex((d) => d.work === "조종기 납땜"); expect(last).toBeGreaterThan(other); expect(v.sessions[at + 1].work).toBe("조종기 납땜");
  });
  it("날은 권장이다: 시간을 정하지 않았으면 같은 일을 쪼개지 않고, 미룬 나머지는 한 묶음이다", () => {
    const p = made(), days = view(p).sessions.filter((d) => d.steps.some((x) => x.id === REST)); expect(days).toHaveLength(1);
    for (const s of view(p).steps.filter((x) => x.batch === "first")) done(p, s.id); const n = view(p).sessions.length;
    p.buildGuide!.state = planRepeat(p.buildGuide!, REST, 1, now); expect(view(p).sessions.length).toBe(n + 1);
  });
  it("한 날을 끝내면 멈추지 않고 바로 다음 날의 일이 지금 단계가 된다", () => {
    const p = made(); let days = 0;
    for (let i = 0; i < 200; i++) { const v = view(p); if (!v.current) break; const s = v.current.step, day = v.today!.sessionId;
      if (s.repeat) p.buildGuide!.state = tickSteps(p.buildGuide!, s.id, s.again!.units.filter((u) => !u.made).map((u) => ({ key: `${s.repeat!.battery ? "made" : "safe"}:${u.key}`, on: true })), true, now); else done(p, s.id);
      const next = view(p); if (next.current && next.today!.sessionId !== day) { days++; expect(next.sessions.find((d) => d.status === "now")!.steps.some((x) => x.id === next.current!.step.id)).toBe(true); } }
    expect(view(p).finished).toBe(true); expect(days).toBeGreaterThan(2);
  });
  it("날을 나눈 까닭은 사실대로 대장에게만 가고, 사람 화면에 주는 모양에는 없다", () => {
    const p = made(); expect(view(p).sessions[0].work).toBe("첫 대와 나머지 5개"); p.buildGuide!.options = { sessionMinutes: 200 }; const json = () => JSON.stringify(viewBuildGuide(p)), TAGS = ["시간이 찼어요", "다음은 다른 일이에요", "개수로 나눴어요", "되풀이 묶음이에요", "개수를 정했어요", "breakReason"];
    const first = () => guideBrief(p).split("\n").find((l) => l.startsWith("- 1일차"))!; expect(first()).toContain("나눈 까닭(너만 본다): 다음이 되풀이 묶음이에요"); expect(guideBrief(p)).not.toContain("시간이 찼어요");
    for (const s of view(p).steps.filter((x) => x.batch === "first")) done(p, s.id); expect(guideBrief(p).split("\n").find((l) => l.startsWith("- 1일차"))).not.toContain("나눈 까닭"); expect(view(p).today!.work).toBe("나머지 5개 납땜");
    for (const plan of [0, 1]) { if (plan) p.buildGuide!.state = planRepeat(p.buildGuide!, REST, plan, now); for (const t of TAGS) expect(json()).not.toContain(t); const v = view(p), html = renderToStaticMarkup(createElement(SessionList, { sessions: v.sessions, currentStepId: v.current!.step.id })); expect(html).toContain("2일차"); for (const t of TAGS) expect(html).not.toContain(t); }
    expect(guideBrief(p)).toContain("사람이 이번에 할 개수를 정했어요"); p.buildGuide!.state.repeats = {}; p.buildGuide!.options = { sessionMinutes: 30 }; expect(guideBrief(p)).toContain("되풀이가 길어 개수로 나눴어요");
  });
  it("단계를 끝내도 날이 밀리지 않고, 날 번호는 거꾸로 가지 않는다", () => {
    const p = made(), ids = view(p).steps.map((s) => s.id); let n = 0;
    for (const id of ids.slice(0, 8)) { const t = view(p).today!; const no = Number(/\d+/.exec(t.title)![0]); expect(no).toBeGreaterThanOrEqual(n); n = no; done(p, id); }
  });
  it("장치가 하나인 설계는 예전처럼 시간으로만 나눈다", () => {
    const step = (id: string, minutes: number) => ({ id, kind: "wire", track: "hands", title: id, action: id, parts: [], connections: [], tools: [], safety: [], where: "any", joints: 0, origin: "circuit", doneLook: "", mistake: "", minutes }) as never;
    const d = deriveSessions([step("a", 60), step("b", 50), step("c", 50)], [], { printWhere: "none" }); expect(d.map((x) => x.stepIds)).toEqual([["a", "b"], ["c"]]); expect(d[0].breakReason).toBe("시간이 찼어요");
  });
});

describe("출력 시간", () => {
  const jobs = (timeHours: number | null) => { const p = demoBandProject({ timeHours }); ensureBuildGuide(p, now); return { p, jobs: p.buildGuide!.guide.print.jobs, total: p.buildGuide!.guide.print.totalMinutes }; };
  it("맡기고 기다리는 날이 든 값은 쓰지 않고 크기에서 어림한다. 그럴듯한 값은 그대로 쓴다", () => {
    const wait = jobs(72), none = jobs(null), fine = jobs(1.5);
    expect(wait.jobs.map((j) => [j.minutes, j.basis])).toEqual(none.jobs.map((j) => [j.minutes, j.basis])); expect(wait.total).toBeLessThan(24 * 60); expect(JSON.stringify(viewBuildGuide(wait.p))).not.toContain("72시간");
    expect(fine.jobs.every((j) => j.minutes === 90 && j.basis === "housing_time")).toBe(true);
    expect(stubEstimator(wait.p.housing!.regions[0], wait.p)!.basis).toBe("rough"); expect(wait.p.housing!.regions[0].timeHours).toBe(72);
  });
  it("하우징 상세와 내려받는 제작 계획도 같은 기준이고, 저장된 값은 그대로다", () => {
    const at = (hours: Array<number | null>) => { const p = demoBandProject(); p.productForm = { ...p.productForm!, bodyFeel: "rigid", summary: "", answers: [], features: [], internals: [] }; p.housing!.regions.forEach((r, i) => { r.timeHours = hours[i]; }); p.housing!.totals = { costKRW: null, timeHours: hours.some((x) => x != null) ? hours.reduce<number>((n, x) => n + (x ?? 0), 0) : null, partial: hours.includes(null) }; ensureBuildGuide(p, now); const html = renderToStaticMarkup(createElement(HousingView, { project: p })), md = housingMarkdown(p); return { p, html, md, minutes: p.buildGuide!.guide.print.totalMinutes! }; };
    const wait = at([72, 72]); for (const t of [wait.html, wait.md]) { expect(t).not.toMatch(/72시간|144시간/); expect(t).toContain("크기에서 어림"); expect(t).toContain(`약 ${minutesText(wait.minutes)}`); } expect(wait.p.housing!.regions.map((r) => r.timeHours)).toEqual([72, 72]); expect(wait.p.housing!.totals.timeHours).toBe(144);
    const one = at([72, 1.5]); expect(one.md).not.toMatch(/72시간|73\.5시간/); expect(one.md).toContain("1.5시간"); expect(one.html).toContain(housingTimeText(one.p)); expect(housingTimeText(one.p)).toBe(`약 ${minutesText(one.minutes)}`);
    const fine = at([1.5, 2]); for (const t of [fine.html, fine.md]) { expect(t).toContain("3.5시간"); expect(t).not.toContain("크기에서 어림"); }
    const none = at([null, null]); expect(none.md).toContain("시간 확인 필요"); expect(none.html).toContain("시간 확인 필요");
  });
  it("예전 가이드에 남은 시간도 다시 열 때 고쳐지고, 끝낸 기록은 남는다", () => {
    const { p } = jobs(72); done(p, "prepare"); p.buildGuide!.guide.basis = "옛 지문"; p.buildGuide!.guide.print.totalMinutes = 8640; ensureBuildGuide(p, now);
    expect(p.buildGuide!.guide.print.totalMinutes).toBeLessThan(24 * 60); expect(p.buildGuide!.state.results.prepare.status).toBe("done");
  });
});

describe("숫자와 상태는 한 곳에서", () => {
  it("되풀이는 남은 수 하나로 세고 시간도 그만큼이다", () => {
    const p = made(), s = p.buildGuide!.guide.steps.find((x) => x.id === REST)!, all = s.repeat!.units.length;
    p.buildGuide!.state = tickSteps(p.buildGuide!, REST, [{ key: `safe:${s.repeat!.units[0].key}`, on: true }], false, now);
    const v = view(p).steps.find((x) => x.id === REST)!; expect(v.title).toBe(`같은 작업 ${all - 1}개 남음`); expect(v.minutes).toBe(Math.round(s.minutes / all * (all - 1)));
  });
  it("같은 보드의 코드 상태가 단계·표에서 같고, 코드가 새로 나오면 '다시 올리기'다", () => {
    const p = made(), flash = (instance: string, version: string, answer?: "ok") => ({ id: instance, version, at: now, board: "x", method: "web" as const, by: "person" as const, ok: true, unitId: "leg", instance, check: { state: "seen" as const, at: now, ...(answer ? { answer } : {}) } });
    p.firmware = { flashes: [flash("1", "0.1.0", "ok"), flash("2", "0.2.0", "ok"), flash("3", "0.2.0")], units: { leg: { notes: { summary: "", version: "0.2.0", baud: null, onBoot: [], serialLines: [], normal: [], faults: [], updatedAt: now } } } };
    const v = view(p), of = (n: string) => [v.steps.find((s) => s.id === `flash@leg#${n}`)!.code, v.places!.find((r) => r.key === `leg#${n}`)!.code];
    expect([of("1"), of("2"), of("3"), of("4")]).toEqual([["again", "again"], ["done", "done"], ["check", "todo"], ["todo", "todo"]]); expect(firmwareRows(p).find((r) => r.instance === "1")!.newer).toBe("0.2.0");
  });
  it("다 끝낸 납땜은 '남은 것'에 나오지 않는다", () => {
    const p = made(); for (const s of view(p).steps.filter((x) => x.batch === "first")) done(p, s.id);
    const units = p.buildGuide!.guide.steps.find((x) => x.id === REST)!.repeat!.units; p.buildGuide!.state = tickSteps(p.buildGuide!, REST, units.map((u) => ({ key: `safe:${u.key}`, on: true })), true, now);
    for (const s of view(p).steps.filter((x) => x.batch === "solder" && !x.repeat)) done(p, s.id);
    const e = view(p).batch!.ended!; expect(e.title).toBe("납땜 끝"); expect(e.left).not.toContain("납땜");
  });
});

describe("맡긴 카드와 단계", () => {
  const withCard = (o: Partial<WorkCard>) => { const p = made(); edit(p, { op: "add", key: "fix", before: view(p).steps[0].id, step: { title: "두 곳만 납땜", action: "D6의 선을 D7로 옮기고, D8에 선을 하나 이어요.", kind: "solder" } }); p.board = { ...emptyBoard(), cards: [card(o)] }; return p; };
  it("같은 일인 카드는 단계에 붙고, 단계를 끝내면 함께 끝난다", () => {
    const p = withCard({ title: "다리 센서 배선", ask: "D6에서 D7로 선을 옮기고 D8에 이어 주세요." }), links = view(p).cards!; expect(links).toEqual({ c1: "own:fix" });
    done(p, "own:fix"); expect(closeLinked(p, links, { id: "own:fix", title: "두 곳만 납땜" }, now)).toEqual(["c1"]); expect(p.board!.cards[0]).toMatchObject({ turn: "agent" }); expect(view(p).cards).toBeUndefined();
  });
  it("다른 일이거나 고르고 적어야 하는 물음이면 붙이지 않는다", () => {
    expect(view(withCard({ title: "조종기 배선", ask: "D6에서 D7로 선을 옮기고 D8에 이어 주세요." })).cards).toBeUndefined();
    expect(view(withCard({ title: "다리 센서 배선", ask: "선을 이어 주세요." })).cards).toBeUndefined();
    expect(view(withCard({ title: "다리 센서 배선", ask: "D6에서 D7로 선을 옮기고 D8에 이었나요?", prompt: { kind: "request", fields: [{ id: "a", label: "됐나요", kind: "yes_no" }] } })).cards).toBeUndefined();
  });
  it("카드에 적힌 단계 id를 먼저 따른다", () => { const p = withCard({ title: "아무 일", ask: "해 주세요.", step: "own:fix" }); expect(linkedCards(p, view(p).steps)).toEqual({ c1: "own:fix" }); });
  it("긴 카드 제목을 …으로 자르지 않고 짧은 말로 부른다", () => { const p = withCard({ title: "아주 길어서 한 줄에 들어가지 않는 카드 제목", ask: "이어 주세요." }); p.buildPlan = { ...p.buildPlan!, fabrication: { needs3DPrint: false, plan: "" } }; p.workflow = { ...(p.workflow ?? {}), phase: "workshop" } as never; const c = callsFor(p).find((x) => x.id === "ask:c1")!; expect(c.label).toBe("맡긴 일"); expect(c.detail).toContain("아주 길어서"); expect(noticeFrom("이름이 아주 긴 프로젝트")).toBe("다른 프로젝트"); });
});

describe("알아 둘 것", () => {
  const look = (title: string, line = "인두는 받침대에 꽂아요.") => ({ code: "safety_step_removed", level: "look" as const, message: `'${title}'`, restore: title, title, line });
  it("같은 안내는 한 줄이고, 남은 단계가 말하면 나오지 않는다. 꼭 볼 것은 모두 남는다", () => {
    const must = { code: "safety_step_removed", level: "must" as const, message: "합선 확인이 빠졌어요.", restore: "s" }, agent = { code: "wire_missing", level: "look" as const, message: "U1.D4", for: "agent" as const };
    expect(personFindings([look("가"), look("나"), must, { ...must, restore: "t" }, agent], [])).toMatchObject({ look: ["인두는 받침대에 꽂아요."], removed: [{ id: "가" }, { id: "나" }], must: [must, { ...must, restore: "t" }] });
    expect(personFindings([look("가")], [{ safety: [{ domain: "heat", line: "인두는 받침대에 꽂아요." }] }])!.look).toEqual([]); expect(personFindings([agent], [])).toBeNull();
  });
  it("잇는 단계가 없는 선은 대장에게만 알린다", () => {
    const p = made(), w = view(p).steps.find((s) => s.id.startsWith("solder:") && s.id.endsWith("@pad") && s.connections.length)!; edit(p, ...view(p).steps.filter((s) => s.connections.length && s.id.endsWith("@pad") && s.kind === "solder").map((s) => ({ op: "remove" as const, id: s.id }))); expect(w).toBeTruthy();
    expect(JSON.stringify(view(p).found ?? {})).not.toContain("↔"); expect(guideBrief(p)).toContain("너만 볼 것 (사람 화면에는 없다)");
  });
});

describe("차례", () => {
  it("몸체 단계를 끼워도 동작 확인이 케이스를 닫기 앞에 온다. 못 박은 단계와 끝낸 기록은 그대로다", () => {
    const p = made(); done(p, "flash@pad"); edit(p, { op: "add", key: "case", after: "flash@pad", step: { title: "케이스 닫기", action: "뚜껑을 닫아요.", kind: "close" } });
    const ids = view(p).steps.map((s) => s.id); expect(ids.indexOf("check:together@pad")).toBeLessThan(ids.indexOf("own:case")); expect(ids.indexOf("flash@pad")).toBeLessThan(ids.indexOf("check:together@pad"));
    expect(view(p).steps.find((s) => s.id === "own:case")!.phase).toBe("body"); expect(p.buildGuide!.state.results["flash@pad"].status).toBe("done");
    edit(p, { op: "keep", id: "check:together@pad" }, { op: "move", id: "check:together@pad", after: "own:case" }); const kept = view(p).steps.map((s) => s.id); expect(kept.indexOf("check:together@pad")).toBe(kept.indexOf("own:case") + 1);
  });
  it("끼우는 단계가 없는 조각은 대장에게 알린다", () => {
    const p = legsProject(); p.buildPlan = { ...p.buildPlan!, fabrication: { needs3DPrint: true, plan: "" } }; p.productForm = { shape: [{ name: "조종기 받침", primitive: "box", size: [10, 10, 10], position: [0, 0, 0] }], internals: [], features: [] } as never; made(p);
    expect(p.buildGuide!.guide.findings!.find((f) => f.code === "piece_unused")).toMatchObject({ for: "agent" }); expect(view(p).found?.look ?? []).toEqual([]);
  });
});

describe("이름과 말", () => {
  it("걸음 이름은 한 번씩, 장치가 여럿이면 장치 이름 하나만 적는다", () => {
    const at = (phase: string) => ({ phase }) as never; expect(headings([at("bench"), at("body"), at("bench"), at("bench"), at("try")]).map((x) => x?.text ?? null)).toEqual(["① 책상 시험", "② 몸체 조립", "미룬 것", null, "③ 써 보기"]);
    const v = view(made()), all = headings(v.steps).filter(Boolean).map((x) => x!.text); expect(all).not.toContain("납땜"); all.forEach((t, i) => expect(t).not.toBe(all[i - 1]));
  });
  it("같은 일은 같은 이름이고 저장된 글은 그대로다", () => {
    const p = made(); edit(p, { op: "rewrite", id: "flash@pad", step: { title: "새 펌웨어 올리기" } }, { op: "rewrite", id: "check:power-on@pad", step: { title: "USB로 켜기" } });
    const v = view(p), t = (id: string) => v.steps.find((s) => s.id === id)!.title; expect([t("flash@pad"), t("check:power-on@pad")]).toEqual(["코드 올리기", "전원 넣기"]); expect(p.buildGuide!.state.overrides!["flash@pad"].title).toBe("새 펌웨어 올리기");
  });
  it("단계 이름을 글자 수로 자르지 않는다", () => { for (const s of view(made()).steps) expect(s.title).not.toContain("…"); expect(view(made()).steps.map((s) => s.title)).toContain("다리 센서 ↔ 수신기"); });
  it("명령어는 '자세히'로 가고, 안전에 닿는 말은 접지 않는다", () => {
    expect(seeLine("초록 불이 깜빡여요. log=ok 줄이 나와요.")).toEqual({ see: "초록 불이 깜빡여요.", more: ["log=ok 줄이 나와요."] });
    for (const x of ["dump를 보내면 기록이 나와요", "erase를 보내요", "K 줄의 둘째 값이 늘어요", "0x3c가 찍혀요"]) expect(seeLines([x])).toEqual({ see: [], more: [x] });
    for (const x of ["전원을 빼고 log=off를 봐요.", "합선이면 err=1이 나와요."]) expect(seeLine(x).more).toEqual([]);
    const s = personStep({ id: "a", title: "펌웨어 보기", action: "펌웨어를 봐요.", doneLook: "fw=1", mistake: "" } as never); expect(s).toMatchObject({ title: "코드 보기", action: "코드를 봐요.", doneLook: SEE_MORE, more: ["fw=1"] });
  });
  it("보드의 글씨와 낯선 말에 풀이를 붙인다. 모르는 자리는 지어내지 않는다", () => {
    const h = wordHints(legsProject(), "D4를 VBAT에 잇고 컴파일해요"); expect(h.find((x) => x.word === "D4")!.say).toContain("왼쪽 줄 위에서 5번째"); expect(h.find((x) => x.word === "VBAT")!.say).toBe("보드에 적힌 글씨예요."); expect(h.at(-1)!.word).toBe("컴파일");
  });
});
