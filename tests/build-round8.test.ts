// 여덟째 바깥 테스트에서 나온 것: 두 5V 전원, 고칠 곳의 차례, 진행 숫자, 받은 설정 파일의 말, 밴드의 자리. 고친 것이 돌아오지 않게 적어 둔다.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computerStage } from "../apps/web/lib/bench/computer-models";
import { deriveBuildGuide, ensureBuildGuide, viewBuildGuide } from "../apps/web/lib/build-guide";
import { nowText } from "../apps/web/lib/build-guide/guide";
import { buildScene } from "../apps/web/lib/build-guide/scene";
import { besideAround, usbBackfeed, usbProblems, usbWithAdapter } from "../apps/web/lib/build-guide/steps";
import type { GuideStep } from "../apps/web/lib/build-guide/types";
import { designFixes, startAsIs } from "../apps/web/lib/design-fixes";
import { buildProgress, whereLine } from "../apps/web/lib/forge-tabs";
import type { LocalProject } from "../apps/web/lib/project-types";
import { unitsOf } from "../apps/web/lib/units";
import { setupFile } from "../apps/web/lib/units-linux";

const load = (name: string): LocalProject => { const raw = JSON.parse(readFileSync(new URL(`./${name}.fixture.json`, import.meta.url), "utf8")); return raw.project ?? raw; };
const robot = load("desk-robot"), steps = deriveBuildGuide(robot).steps, band = load("forearm-band"), bandSteps = deriveBuildGuide(band).steps;
const linesOf = (s: GuideStep) => s.lines ?? [s.action], get = (list: GuideStep[], id: string) => list.find((s) => s.id === id)!;

describe("USB의 5V와 어댑터의 5V", () => {
  it("보드의 전원 핀과 서보가 한 줄이면, 코드를 올릴 때 그 선을 빼고 다음에 다시 꽂는다", () => {
    expect(usbWithAdapter(robot)).toBe("unplug"); expect(usbBackfeed(robot)?.pin).toBe("U1.VIN"); expect(usbProblems(robot, steps)).toEqual([]);
    const flash = get(steps, "flash"), back = get(steps, "check:together");
    expect(linesOf(flash)[0]).toMatch(/어댑터를 콘센트에서 뽑아요/); expect(linesOf(flash)[1]).toMatch(/'VIN'에 꽂은 빨간 선을 빼 둬요/);
    expect(linesOf(back)[0]).toMatch(/USB를 뽑고.*'VIN'에 다시 꽂아요/); expect(linesOf(back)[1]).toMatch(/어댑터를 콘센트에/);
    const scene = buildScene(robot, steps), said = (id: string, i: number) => scene.steps[id].stage!.lines![i]!.labels.map((l) => l.text).join();
    expect(said("flash", 1)).toContain("'VIN' 빨간 선 빼기"); expect(said("check:together", 0)).toContain("다시 끼우기");
  });
  it("그 말이 빠지면 검사가 잡는다: 빼라는 줄, 다시 꽂으라는 줄", () => {
    const cut = (id: string, re: RegExp) => steps.map((s) => (s.id === id ? { ...s, lines: s.lines!.filter((l) => !re.test(l)) } : s));
    expect(usbProblems(robot, cut("flash", /빨간 선을 빼 둬요/)).map((x) => x.problem)).toEqual(["usb_backfeed"]);
    expect(usbProblems(robot, cut("check:together", /빼 둔 빨간 선/)).map((x) => x.problem)).toEqual(["usb_not_rejoined"]);
  });
  it("몸을 닫은 뒤에는 선을 뺄 수 없으니, 손을 떼고 짧게 올린다", () => {
    const late = nowText(get(steps, "flash"), { postponed: true, inBody: true }), text = linesOf(late).join(" ");
    expect(text).not.toMatch(/빼 둬요/); expect(text).toMatch(/다 올라가면 바로 USB를 뽑아요/); expect(late.views).toHaveLength(linesOf(late).length);
    const after = nowText(get(steps, "check:together"), { postponed: true, inBody: true }); expect(linesOf(after)[0]).toBe("USB를 뽑고, 어댑터를 콘센트에 꽂아요."); expect(after.views).toHaveLength(linesOf(after).length);
  });
  it("다이오드로 가른 회로와 어댑터가 없는 회로에는 말하지 않는다", () => {
    const p = structuredClone(robot), bp = p.build!.blueprint, v5 = bp.nets.find((n) => n.members.includes("U1.VIN"))!;
    expect(designFixes(p).list.some((f) => f.id === "usb-feed")).toBe(true);
    v5.members = v5.members.filter((m) => m !== "U1.VIN").concat("D1.A"); bp.components.push({ ref: "D1", type: "passive", valueOrModel: "1N5819 쇼트키 다이오드", reason: "" } as never); bp.nets.push({ ...v5, name: "VIN", members: ["D1.K", "U1.VIN"] });
    expect(usbBackfeed(p)).toBeNull(); expect(designFixes(p).list.some((f) => f.id === "usb-feed")).toBe(false); expect(usbBackfeed(band)).toBeNull();
  });
});

describe("고칠 곳", () => {
  it("뜨거워지거나 상하는 것이 먼저 나오고, 시작 단추 위의 한 줄이 그것을 말한다", () => {
    const p = structuredClone(robot), list = designFixes(p).list, danger = list.map((f) => /뜨거워|합선|상할|고장/.test(f.then)); expect(list.length).toBeGreaterThan(1);
    expect(danger).toEqual([...danger].sort((a, b) => Number(b) - Number(a))); expect(danger[0]).toBe(true);
    expect(startAsIs(designFixes(p))).toMatch(/^그대로 시작하면 .*(뜨거워|상할|고장)/);
  });
});

describe("진행과 말", () => {
  const at = (done: (s: GuideStep) => boolean): LocalProject => { const p = structuredClone(robot); p.buildGuide = undefined; ensureBuildGuide(p); for (const s of p.buildGuide!.guide.steps) if (done(s)) p.buildGuide!.state.results[s.id] = { status: s.id === "flash" ? "skipped" : "done" } as never; p.workflow = { ...p.workflow!, phase: "workshop" }; return p; };
  it("몸을 다 만들고 미룬 코드로 돌아오면, 숫자가 하나로 맞고 목표는 남은 일이다", () => {
    const p = at((s) => !s.needsCode), v = viewBuildGuide(p); if (v.state !== "ready") throw new Error("not ready");
    expect(v.current!.step.id).toBe("flash"); expect(v.today!.outcome.map((o) => o.text)).toEqual(["코드 올려 움직이기"]);
    const n = buildProgress(p)!; expect(v.today!.done).toBe(n.done); const line = whereLine(p, "build"); if (/단계$/.test(line)) expect(line).toBe(`${n.done + 1}/${n.total} 단계`);
  });
  it("코드를 올린 뒤에야 하는 '덮기 전 확인'에는 '코드를 올린 뒤에 켜져요'라고 하지 않는다", () => {
    const s = get(steps, "check:before-close"); expect(s.needsCode).toBe(true); expect(nowText(s, { postponed: true, inBody: true }).doneLook).not.toMatch(/코드를 올린 뒤/);
  });
  it("처음 한 번 프로그램 까는 시간은 그 보드에만 따로 적는다", () => {
    const today = (p0: LocalProject) => { const p = structuredClone(p0); p.buildGuide = undefined; ensureBuildGuide(p); const v = viewBuildGuide(p); return v.state === "ready" ? v.today : null; };
    expect(today(band)?.setup).toBe(30); expect(today(robot)?.setup).toBeUndefined(); expect(today(load("computer-pi5"))?.setup).toBeUndefined();
  });
});

describe("팔뚝 밴드의 자리", () => {
  it("진동 모터가 어느 쪽인지 말하고, 차는 그림마다 같은 쪽에서 본다", () => {
    expect(besideAround(band)).toBe(true); const wear = bandSteps.find((s) => /밴드 차고/.test(s.title))!; expect(linesOf(wear).join(" ")).toMatch(/새끼손가락 쪽에 나란히/);
    const scene = buildScene(band, bandSteps), worn = bandSteps.flatMap((s) => { const x = scene.steps[s.id]; return [x?.stage, ...(x?.stages ?? [])].filter((q) => q?.view === "worn"); }); expect(worn.length).toBeGreaterThan(3);
    expect(new Set(worn.map((q) => JSON.stringify(q!.look.dir))).size).toBe(1);
    expect(new Set(worn.flatMap((q) => q!.items.filter((i) => i.id === "unit" && i.at[2] > 20).map((i) => JSON.stringify(i.at)))).size).toBe(1);
  });
  it("USB를 어디에 꽂는지, 전원을 어떻게 켜는지, 숫자가 무엇인지 적는다", () => {
    expect(bandSteps.find((s) => s.id.startsWith("check:power-on"))!.action).toMatch(/USB-C 단자를 USB 충전기에/);
    const t = get(bandSteps, "check:together"); expect(linesOf(t)[0]).toMatch(/전원 단추를 2초/); expect(linesOf(t).join(" ")).toMatch(/숫자\(지금 각도\)/); expect(t.closed!.lines[0]).toMatch(/이미 붙였으니/);
  });
  it("목표 각도가 설계에 있으면 그 숫자를 말한다", () => { const p = structuredClone(band); p.build!.blueprint.firmware!.behavior += " 목표 각도 90°에서 떨려요."; expect(linesOf(deriveBuildGuide(p).steps.at(-1)!).join(" ")).toMatch(/목표인 90°까지/); });
});

describe("집 컴퓨터", () => {
  const p = load("computer-pi5"), unit = unitsOf(p.build!.blueprint)[0], list = deriveBuildGuide(p).steps;
  it("받은 설정 파일에 이 제품에 없는 것과 지난 상태의 말이 없다", () => {
    const text = setupFile(p, unit, [
      { path: "firmware/main.py", content: "print(1)\n" }, { path: "firmware/dalgrak_pins.py", content: "# 회로 확정: 빌드 시작 전이에요\n# 회로에 아직 핀 배치가 없어요\n" },
      { path: "README.md", content: "# 기기 · 코드 작업 공간\n코드 화면의 묶음 내려받기\nweb/\n" }, { path: "SPEC.md", content: "# 명세\n" }
    ]);
    expect(text).not.toMatch(/회로 확정|핀 배치|코드 화면|묶음 내려받기|SPEC\.md|web\/|dalgrak/i); expect(text).toContain("'firmware/main.py'"); expect(text).toMatch(/# 프로그램이 놓이는 곳/);
  });
  it("핀 파일을 부르는 코드가 있으면 핀 파일을 빼지 않는다", () => expect(setupFile(p, unit, [{ path: "firmware/main.py", content: "import dalgrak_pins\n" }, { path: "firmware/dalgrak_pins.py", content: "# 핀 없음\n" }])).toContain("dalgrak_pins.py"));
  it("주황으로 짚는 단자가 여럿이고, 팬 틀은 꽂는 동안 책상에 내려 둔다", () => {
    const scene = buildScene(p, list), of = (role: string) => computerStage(scene.steps[list.find((s) => s.role === role)!.id].computer!);
    expect(Math.max(...(of("seat_board").lines ?? [of("seat_board")]).map((l) => l!.marks.length))).toBeGreaterThan(3);
    expect(linesOf(list.find((s) => s.role === "fan_cable")!).join(" ")).toMatch(/내려놓아요.*들어 올리면 선이 빠져요/s);
  });
});
