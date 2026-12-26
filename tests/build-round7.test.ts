// 일곱째 바깥 테스트에서 나온 것: 안전, 핀 차례, 가까운 그림, 연결을 확인하는 마지막 단계, 밴드의 말. 고친 것이 돌아오지 않게 적어 둔다.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { computerStage } from "../apps/web/lib/bench/computer-models";
import { deriveBuildGuide, ensureBuildGuide, recordStep, viewBuildGuide } from "../apps/web/lib/build-guide";
import { bodyOrderProblems, leavesLoose, poweredWork, walkOrder } from "../apps/web/lib/build-guide/body-order";
import { channelCloseup, ORDER_VARIES, pinsCloseup } from "../apps/web/lib/build-guide/closeups";
import { fastenersOf } from "../apps/web/lib/build-guide/fasteners";
import { waitText } from "../apps/web/lib/build-guide/finish";
import { missingTools } from "../apps/web/lib/build-guide/guide";
import { postponeAsk } from "../apps/web/lib/build-guide/postpone";
import { minutesText } from "../apps/web/lib/build-guide/print-estimate";
import { buildScene } from "../apps/web/lib/build-guide/scene";
import type { GuideStep } from "../apps/web/lib/build-guide/types";
import { codeAbout } from "../apps/web/lib/code-space/design-link";
import { designFixes, fixText, startAsIs } from "../apps/web/lib/design-fixes";
import { kitTools } from "../apps/web/lib/forge-tabs";
import { polite } from "../apps/web/lib/polite";
import type { LocalProject } from "../apps/web/lib/project-types";
import { unitsOf } from "../apps/web/lib/units";
import { setupFile } from "../apps/web/lib/units-linux";
import { requiredSafety } from "../apps/web/lib/safety";
import { conceptCables } from "../apps/web/lib/wear-band";

const load = (name: string): LocalProject => { const raw = JSON.parse(readFileSync(new URL(`./${name}.fixture.json`, import.meta.url), "utf8")); return raw.project ?? raw; };
const robots = ["desk-robot", "robot-breadboard"].map((n) => ({ name: n, p: load(n) })).map((x) => ({ ...x, guide: deriveBuildGuide(x.p) }));
const linesOf = (s: GuideStep) => s.lines ?? [s.action];
const said = (s: GuideStep) => [s.title, ...linesOf(s), s.doneLook, s.mistake, ...(s.later?.lines ?? []), ...(s.closed?.lines ?? [])].join("\n");

describe.each(robots)("로봇의 안전과 차례: $name", ({ p, guide }) => {
  const steps = guide.steps, scene = buildScene(p, steps);
  it("코드를 미루면 나사를 덜 조인 조각은 닫지 않는다. 각도를 맞추고 다 조인 뒤에 닫는다", () => {
    expect(bodyOrderProblems(p, steps)).toEqual([]);
    if (!steps.some(leavesLoose)) { expect(p.name).not.toBe(robots[0].p.name); return; }
    const walk = walkOrder(steps, true), align = walk.findIndex((s) => s.id === "servo:align"), closed = steps.find((s) => s.views?.some((v) => v.do === "close") && s.needsCode)!;
    expect(align).toBeGreaterThan(0); expect(walk.indexOf(closed)).toBeGreaterThan(align);
    expect(steps.find((s) => s.id === "servo:align")!.views!.every((v) => v.open?.includes(closed.regionId!))).toBe(true);
    // 규칙이 없던 때의 차례(닫는 단계가 코드를 기다리지 않는다)는 검사가 잡는다
    expect(bodyOrderProblems(p, steps.map((s) => (s === closed ? { ...s, needsCode: false } : s))).map((x) => x.code)).toContain("close_over_loose_screw");
  });
  it("자르거나 다시 꽂는 일은 전원을 뺀 뒤에 한다", () => {
    expect(poweredWork(steps)).toEqual([]);
    const cut = steps.find((s) => linesOf(s).some((l) => /니퍼/.test(l)));
    if (cut && /뽑아요/.test(linesOf(cut)[0])) { const without = steps.map((s) => (s === cut ? { ...s, lines: s.lines!.slice(1), views: s.views?.slice(1) } : s)); expect(poweredWork(without).map((x) => x.stepId)).toContain(cut.id); } else expect(p.name).not.toBe(robots[0].p.name);
  });
  it("모듈의 선은 글자를 찾는 줄이 먼저고, 카드가 차례를 모르는 모듈은 그림이 차례를 정하지 않는다", () => {
    const wires = steps.filter((s) => s.kind === "wire" && /에 적힌 글자 '/.test(linesOf(s)[0])); expect(wires.length).toBeGreaterThan(3);
    for (const s of wires) { expect(linesOf(s)[0], s.id).toMatch(/그림과 순서가 다를 수 있어요/); const letter = /글자 '([^']+)'/.exec(linesOf(s)[0])![1], labels = scene.steps[s.id].stage!.lines![0]!.labels.map((l) => l.text); expect(labels.some((t) => t.includes(letter)), s.id).toBe(true); }
    expect(wires.some((s) => scene.steps[s.id].stage!.lines![0]!.labels.some((l) => l.text === ORDER_VARIES))).toBe(true);
  });
  it("콘덴서는 띠와 두 줄의 번호를 크게 보이고, 거꾸로 꽂으면 터질 수 있다고 말한다", () => {
    const cap = steps.find((s) => /콘덴서 꽂기/.test(s.title)); if (!cap) return;
    expect(cap.mistake).toMatch(/터질 수 있어요/); const rows = [...linesOf(cap).join(" ").matchAll(/(\d+)번 줄/g)].map((m) => m[1]), labels = scene.steps[cap.id].stage!.lines!.flatMap((x) => x!.labels.map((l) => l.text)).join(" ");
    for (const r of rows) expect(labels).toContain(r); expect(labels).toMatch(/띠/);
  });
  it("다시 꽂은 뒤에는 전원을 넣기 전에 한 번 더 본다. 자리를 묻는 줄마다 번호가 보이는 가까운 그림이 있다", () => {
    const back = steps.find((s) => s.move === "in")!, look = back.views!.findIndex((v) => v.do === "recheck"), power = back.views!.findIndex((v) => v.do === "power");
    expect(look).toBeGreaterThan(0); if (power >= 0) expect(look).toBeLessThan(power);
    back.views!.forEach((v, i) => { const n = /서보 드라이버 (\d+)번 자리/.exec(linesOf(back)[i])?.[1]; if (v.do === "plug" && n) expect(scene.steps[back.id].stage!.lines![i]!.labels.some((l) => l.text.startsWith(n) || l.text.includes(`${n}번`)), linesOf(back)[i]).toBe(true); });
  });
  it("도구에 자가 있고, 나사와 와셔도 꺼내 놓는다. '구멍'을 두 번 말하지 않는다", () => {
    const first = steps.find((s) => s.id === "prepare")!; if (steps.some((s) => /mm.*(자르|잘라)/.test(said(s)) || /자로 재/.test(said(s)))) expect(first.tools).toContain("자");
    const horn = steps.find((s) => s.horn === "fit"), long = horn && /(\d+)mm보다 길면/.exec(said(horn))?.[1]; if (horn && long) expect(scene.steps[horn.id].stage!.lines!.flatMap((x) => x!.labels.map((l) => l.text))).toContain(`남길 길이 ${long}mm`);
    for (const f of fastenersOf(p)) expect(said(first)).toContain(f.label);
    for (const s of steps) expect(said(s), s.id).not.toMatch(/구멍'\s*구멍|단자'\s*단자/);
  });
});

describe("가까운 그림", () => {
  it("핀 글자표는 찾을 글자만 짚고, 0번 자리는 어느 끝인지 적는다", () => {
    const pins = pinsCloseup("display", "얼굴 화면", ["VCC", "GND", "SCL", "SDA"], ["VCC"]); expect(pins.labels.filter((l) => l.hot).map((l) => l.text)).toEqual(["VCC"]); expect(pins.labels.map((l) => l.text)).toContain(ORDER_VARIES);
    const ch = channelCloseup(0, [], "서보 드라이버").labels.map((l) => l.text).join(" "); expect(ch).toMatch(/0번이 있는 끝/);
  });
});

describe("도구와 미루기", () => {
  it("휴대전화와 자는 없는 도구로 세지 않고, 없는 도구는 쓰는 단계에서 한 번만 말한다", () => {
    expect(missingTools(["니퍼", "휴대전화", "자"], { tools: [], toolsConfirmed: true })).toEqual(["니퍼"]);
    const p = { ...robots[0].p, buildGuide: undefined, workflow: { ...robots[0].p.workflow, profile: { ...robots[0].p.workflow?.profile, tools: ["드라이버"], toolsConfirmed: true } } } as unknown as LocalProject; ensureBuildGuide(p);
    const told: Array<[string, string[]]> = [];
    for (let i = 0; i < 80; i++) { const v = viewBuildGuide(p); if (v.state !== "ready" || !v.current) break; if (v.current.missing?.length) told.push([v.current.step.id, v.current.missing]); p.buildGuide!.state = recordStep(p.buildGuide!, v.current.step.id, "done", "person"); }
    const all = told.flatMap(([, t]) => t); expect(all).toContain("니퍼"); expect(new Set(all).size).toBe(all.length); expect(told.every(([id]) => id !== "prepare")).toBe(true);
  });
  it("미룰 때의 말은 물건에 맞는다: 로봇은 닫고, 밴드는 붙인다", () => {
    expect(postponeAsk(robots[0].guide.steps)).toMatch(/닫게 돼요/);
    const band = postponeAsk(deriveBuildGuide(load("forearm-band")).steps)!; expect(band).toMatch(/밴드에 붙인 뒤에야 확인하게 돼요/); expect(band).not.toMatch(/닫/);
    expect(postponeAsk([])).toBeNull();
  });
});

describe("고칠 곳의 말", () => {
  const p = load("desk-robot"), f = designFixes(p);
  it("사람에게는 치수와 설계 말 대신 어떻게 되는지를, 대장에게는 치수를 보낸다", () => {
    for (const x of f.list) { expect(`${x.plain} ${x.then}`, x.id).not.toMatch(/\d+(\.\d+)?mm|키워요|옮겨요|레일|연결해 적어/); expect(x.then, x.id).toMatch(/그대로/); expect(x.plain).toMatch(/요\.$/); }
    expect(fixText(f)).toContain(f.list[0].fix); expect(startAsIs(f)).toMatch(/^그대로 시작/);
  });
  it("안전 글은 모두 해요체다", () => { for (const s of requiredSafety(p)) expect(polite(s.text), s.id).not.toMatch(/다(?=[.!]|\s*$|\s*\()/); });
});

describe("집 컴퓨터", () => {
  const p = load("computer-pi5"), steps = deriveBuildGuide(p).steps, last = steps.at(-1)!;
  it("껐다 켠 뒤에는 다시 들어가는 줄이 끄는 명령보다 먼저 온다", () => {
    const items = last.howto!.items, off = items.findIndex((i) => i.copy === "sudo poweroff"), again = items.findIndex((i) => /^ssh /.test(i.copy ?? "")); expect(again).toBeGreaterThanOrEqual(0); expect(again).toBeLessThan(off); expect(last.live).toBe("helper");
  });
  it("이름 자리가 든 명령에는 언제나 <와 >를 지우라는 말이 있고, scp에는 비밀번호 말이 있다", () => {
    const items = steps.flatMap((s) => s.howto?.items ?? []).filter((i) => /<사용자이름>/.test(`${i.copy ?? ""}${i.os?.win ?? ""}`)); expect(items.length).toBeGreaterThan(1);
    for (const i of items) expect(i.text).toMatch(/<와 >까지 지우고/); for (const i of items.filter((x) => /scp/.test(`${x.copy ?? ""}${x.os?.win ?? ""}`))) expect(i.text).toMatch(/비밀번호/);
  });
  it("팬 틀을 따로 그리고, 먼저 끼운다", () => {
    const scene = buildScene(p, steps), of = (r: string) => computerStage(scene.steps[steps.find((s) => s.role === r)!.id].computer!);
    expect(of("layout").labels.map((l) => l.text).join(" ")).toMatch(/팬 틀/);
    const [a, b] = of("close_lid").lines!; expect(a!.items.find((i) => i.from)!.id).toBe("case-frame"); expect(b!.items.find((i) => i.from)!.id).toBe("case-top");
  });
  it("기기에 넣는 파일에는 도구 이름이 없고, 부르는 이름은 '대장' 하나다", () => { const text = setupFile(p, unitsOf(p.build!.blueprint).find((u) => u.platform === "linux")!, [{ path: "main.py", content: "print('hi')\n" }]); expect(text.length).toBeGreaterThan(200); expect(text).not.toMatch(/set_unit_setup|code_write|달그락에게/); });
  it("깔리는 프로그램이 하는 일은 코드 맨 위의 설명에서 읽고, 어디에 남기는지까지 말한다", () => {
    const code = '#!/usr/bin/env python3\n# 상태 기록 (파이썬 기본 기능만 써요)\n# 5분마다 온도와 전원을 health.log에 한 줄로 남겨요.\n# 연결 앱과 따로 돌아요.\nLOG = os.path.join(os.path.expanduser("~"), "dalgeurak", "health.log")\n';
    expect(codeAbout(code)).toBe("5분마다 온도와 전원을 ~/dalgeurak/health.log에 한 줄로 남겨요.");
    expect(codeAbout("import os\nprint(1)\n")).toBeNull();
    const made = { ...p, codeSpace: { ...p.codeSpace, files: 1, bytes: 900, blank: false, firmware: { main: "firmware/main.py", version: null, about: codeAbout(code)! } } } as unknown as LocalProject;
    expect(JSON.stringify(deriveBuildGuide(made).steps.find((s) => s.role === "setup")!.howto)).toContain("~/dalgeurak/health.log");
  });
});

describe("팔뚝 밴드", () => {
  const p = load("forearm-band"), steps = deriveBuildGuide(p).steps, all = steps.map(said).join("\n");
  it("어느 관절을 굽히는지, 숫자가 거꾸로면 무엇을 하는지, 5분 동안 무엇을 하는지 말한다", () => {
    for (const s of steps) for (const l of linesOf(s)) if (/굽혔다/.test(l)) expect(l).toMatch(/팔꿈치/);
    expect(all).not.toMatch(/방향을 봐요\./); const last = steps.at(-1)!; expect(linesOf(last).join(" ")).toMatch(/팔꿈치를 천천히 굽혔다 펴기를 5분/); expect(last.doneLook).toMatch(/떨려요/);
  });
  it("코드를 미루고 밴드에 붙인 뒤에는 보드를 손에 들라고 하지 않는다", () => {
    const q = structuredClone(p); q.buildGuide = undefined; ensureBuildGuide(q);
    for (const s of q.buildGuide!.guide.steps) { if (s.needsCode) continue; q.buildGuide!.state = recordStep(q.buildGuide!, s.id, s.id === "flash" ? "skipped" : "done", "person"); }
    q.buildGuide!.state = recordStep(q.buildGuide!, "flash", "done", "person");
    const v = viewBuildGuide(q); if (v.state !== "ready") throw new Error("가이드 없음");
    const late = v.sessions.flatMap((x) => x.steps).find((s) => s.id === "check:together")!; expect(late.atBody).toBe(true); expect(linesOf(late).join(" ")).toMatch(/밴드를 찬 채로/); expect(linesOf(late).join(" ")).not.toMatch(/손에 들어요/);
  });
  it("전원이 없으면 '전원과 선'이라고 하지 않고, 데이터 케이블은 단자 모양까지 말한다", () => {
    const first = steps[0]; expect(said(first)).not.toMatch(/전원과 선/); expect(said(first)).toMatch(/USB-C/); expect(first.mistake).toBe("");
    const q = structuredClone(p); q.buildGuide = undefined; ensureBuildGuide(q); const kit = kitTools(q); expect(kit.find((t) => /USB 데이터/.test(t.name))?.note).toMatch(/USB-C/); expect(kit.find((t) => t.name === "컴퓨터")?.where).toBe("집에 있는 것");
  });
  it("기다리는 시간은 어디서나 같은 말이고, 상상하기 그림에도 케이블이 있다", () => {
    expect(waitText(steps, minutesText)).toBe("1~2시간");
    const sketch = p.concepts?.find((c) => c.kind === "3d"); if (sketch) expect(conceptCables(p, sketch).length).toBeGreaterThan(0);
  });
});
