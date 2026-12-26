// 바깥의 처음 만드는 사람이 로봇·집 컴퓨터·팔뚝 밴드에서 약하다고 한 단계들. 고친 것이 다시 돌아오지 않게 적어 둔다.
import { existsSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { actionLine } from "../apps/web/lib/action-line";
import { computerStage } from "../apps/web/lib/bench/computer-models";
import { deriveBuildGuide, emptyState } from "../apps/web/lib/build-guide";
import { buildScene } from "../apps/web/lib/build-guide/scene";
import { generateSteps } from "../apps/web/lib/build-guide/steps";
import { designFixes, FIX_HEAD, fixText, showFixes } from "../apps/web/lib/design-fixes";
import { kitTools } from "../apps/web/lib/forge-tabs";
import { guideIdByName } from "../apps/web/lib/firmware-guide";
import { ideSteps, uploadOutline } from "../apps/web/lib/firmware-steps";
import { printPieces } from "../apps/web/lib/housing-body";
import { SETUP_FILE } from "../apps/web/lib/linux-device";
import type { LocalProject } from "../apps/web/lib/project-types";
import { unitsOf } from "../apps/web/lib/units";
import { setupFile } from "../apps/web/lib/units-linux";
import { FOREARMS, wrapBand } from "../apps/web/lib/wear-band";

const load = (name: string): LocalProject => { const raw = JSON.parse(readFileSync(new URL(`./${name}.fixture.json`, import.meta.url), "utf8")); return raw.project ?? raw; };
const stepsOf = (p: LocalProject) => generateSteps(p, [], "none").steps;
const words = (x: unknown) => JSON.stringify(x);

describe("로봇", () => {
  const p = load("desk-robot"), guide = deriveBuildGuide(p), steps = guide.steps;
  it("ESP32의 첫 선을 꽂기 전에 보드를 어느 쪽으로 두는지 말하고, 그 줄의 그림이 따로 있다", () => {
    const at = steps.findIndex((s) => s.lines?.some((l) => /글자가 보이게 들어요/.test(l))), first = steps.findIndex((s) => s.connections.some((c) => /ESP|U1/i.test(`${c.from.ref}${c.to.ref}`)));
    expect(at).toBeGreaterThan(0); expect(first < 0 || at <= first).toBe(true);
    const line = steps[at].lines!.findIndex((l) => /글자가 보이게 들어요/.test(l)), stage = buildScene(p, steps).steps[steps[at].id].stage!;
    expect(stage.lines![line]).not.toEqual(stage.lines![line + 1]);
  });
  it("흰 날개를 고르고 끼우는 단계가 팔을 다는 단계보다 먼저다. 손으로 돌려 보라고 하지 않는다", () => {
    const horn = steps.findIndex((s) => s.horn), arm = steps.findIndex((s) => s.views?.some((v) => v.do === "attach"));
    expect(horn).toBeGreaterThan(0); expect(horn).toBeLessThan(arm); expect(words(steps.map((s) => s.doneLook))).not.toMatch(/손으로 (살살 )?돌리면/);
  });
  it("코드를 미루면 코드가 켜는 화면을 기대하지 않는다", () => { for (const s of steps.filter((x) => x.id === "check:before-close" || x.id === "move:in")) if (/화면|아까처럼/.test(s.doneLook)) expect(s.later?.doneLook, s.id).toMatch(/코드를 올린 뒤/); });
  it("꺼내 놓기는 무리마다 한 줄이고, 출력물 조각의 이름은 만들기와 같다", () => {
    const first = steps.find((s) => s.id === "prepare")!, scene = buildScene(p, steps).steps[first.id].stage!, at = first.groups!.indexOf("body");
    expect(first.lines).toHaveLength(first.groups!.length); expect(at).toBeGreaterThanOrEqual(0);
    expect(scene.lines![at]!.labels.map((l) => l.text)).toEqual(printPieces(p).map((x) => x.name));
  });
});

describe("고칠 곳", () => {
  const p = load("desk-robot");
  it("설계의 경고를 상상하기에서 쉬운 말로 모으고, 단추 하나로 대장에게 보낸다", () => {
    const f = designFixes(p); expect(f.list.length).toBeGreaterThan(0); expect(showFixes({ ...p, buildGuide: undefined } as LocalProject, f)).toBe(true);
    const text = fixText(f); expect(text.startsWith(FIX_HEAD)).toBe(true); for (const x of f.list) expect(text).toContain(x.text);
    expect(actionLine({ role: "user", text })).toBe("고칠 곳 고치기");
  });
  it("만들기를 시작한 뒤에는 띄우지 않는다", () => {
    const guide = deriveBuildGuide(p); const begun = { ...p, buildGuide: { guide, state: { ...emptyState(), results: { [guide.steps[0].id]: { status: "done" } } } } } as unknown as LocalProject;
    expect(showFixes(begun, designFixes(p))).toBe(false);
  });
});

describe("집 컴퓨터", () => {
  const p = load("computer-pi5"), steps = stepsOf(p), role = (r: string) => steps.find((s) => s.role === r)!;
  it("깔기 · 바탕 화면 · 로그인은 다른 단계이고, 된 표시도 다르다", () => {
    const three = ["setup", "desktop", "signin"].map(role); expect(three.every(Boolean)).toBe(true); expect(new Set(three.map((s) => s.doneLook)).size).toBe(3);
    expect(words(three)).not.toContain("이 카드의 연결");
  });
  it("파일 옮기는 명령은 윈도우와 맥이 따로다. PowerShell에서 ~를 쓰지 않는다", () => {
    const made = { ...p, workspaceFiles: [{ id: "f", agent: "sw", filename: "main.py", content: "print('hi')\n", createdAt: "2026-12-26T00:00:00Z" }] } as unknown as LocalProject;
    const os = stepsOf(made).find((s) => s.role === "setup")!.howto!.items.find((i) => i.os)!.os!;
    expect(os.win).toContain(`"$HOME\\Downloads\\${SETUP_FILE}"`); expect(os.win).not.toContain("~"); expect(os.mac).toContain(`~/Downloads/${SETUP_FILE}`);
  });
  it("내려받은 파일의 말·경로·서비스 이름이 단계의 글과 같다", () => {
    const unit = unitsOf(p.build!.blueprint).find((u) => u.platform === "linux")!, script = setupFile(p, unit, [{ path: "main.py", content: "print('hi')\n" }]);
    expect(script).toContain('echo "다 됐어요"'); expect(script).toContain("돌고 있어요"); expect(script).toContain('APP="$HOME/dalgeurak"'); expect(script).toContain('"$APP/secrets.env"');
    const name = /SERVICES=\('([^']+)'\)/.exec(script)![1]; expect(new Set([...script.matchAll(/([\w-]+\.service)/g)].map((m) => m[1]))).toEqual(new Set([name]));
  });
  it("팬 선은 보드 전체에서 자리를 먼저 찾고, 그다음 가까이 본다", () => {
    const stage = computerStage(buildScene(p, steps).steps[role("fan_cable").id].computer!); expect(stage.lines).toHaveLength(2);
    expect(stage.lines![0]!.look.dir).not.toEqual(stage.lines![1]!.look.dir); expect(stage.lines![0]!.near).toBeUndefined(); expect(stage.lines![1]!.near).toBeDefined();
  });
});

describe("팔뚝 밴드", () => {
  const p = load("forearm-band"), steps = stepsOf(p), by = (re: RegExp) => steps.find((s) => re.test(s.title))!;
  it("코드를 만들기 전에 올리는 길의 줄거리를 보인다. 단계 수는 실제 순서와 같다", () => {
    const id = guideIdByName("M5Stack M5StickC Plus2"), o = uploadOutline(id, false);
    expect(o.count).toBe(ideSteps(id, null).length); expect(o.needs.join()).toMatch(/컴퓨터/); expect(o.noComputer).toMatch(/휴대폰으로는 못/); expect(uploadOutline(id, true).count).toBeLessThan(o.count);
  });
  it("코드를 넣기 전의 화면은 켜져도, 안 켜져도 괜찮다고 한다", () => expect(by(/전원 넣기/).doneLook).toMatch(/아무것도 안 떠도/));
  it("단추 A, 0°, 목표는 처음 나오는 자리에서 뜻을 말한다", () => {
    const t = words([by(/기준 잡/).lines, by(/기준 잡/).doneLook]); expect(t).toMatch(/단추 A\(/); expect(t).toMatch(/0°\(/); expect(t).toMatch(/목표\(/);
    expect((words(steps).match(/목표\(/g) ?? []).length).toBe(1);
  });
  it("단자의 이름은 하나다", () => expect(words(steps.map((s) => [s.action, s.lines, s.doneLook, s.mistake]))).not.toMatch(/충전 (단자|구멍)/));
  it("USB 데이터 케이블은 부품이 아니라 도구 줄에 있고, 충전기와 다른 물건이다", () => {
    const first = steps.find((s) => s.id === "prepare")!, lines = buildScene(p, steps).steps[first.id].stage!.lines!, names = (i: number) => lines[i]!.labels.map((l) => l.text), tools = first.groups!.indexOf("tools");
    expect(names(tools)).toEqual(expect.arrayContaining(["USB 데이터 케이블", "USB 충전기", "가위", "마른 천"])); lines.forEach((_, i) => { if (i !== tools) expect(names(i).join()).not.toMatch(/USB/); });
  });
  it("뒷면에 패드를 붙이는 그림에도 연결 케이블이 꽂혀 있다", () => { const scene = buildScene(p, steps); for (const s of steps.filter((x) => /패드/.test(x.title))) expect((scene.steps[s.id].stage!.ropes ?? []).some((r) => r.id.startsWith("pad-cable")), s.title).toBe(true); });
  it("밴드는 코드를 늦게 올려도 몸을 열라고 하지 않는다", () => { const closed = deriveBuildGuide(p).steps.find((s) => s.id === "flash")!.closed; expect(JSON.stringify(closed ?? {})).not.toMatch(/열어|들어 올|떼요|나사/); expect(closed?.view).toBeUndefined(); });
  it("집에 있는 것은 빌리라고 하지 않는다", () => { const guide = deriveBuildGuide(p), tools = kitTools({ ...p, buildGuide: { guide, state: { results: {} } } } as unknown as LocalProject); expect(tools.find((t) => t.name === "마른 천")?.where).toBe("집에 있는 것"); });
});

describe("팔뚝에 감은 밴드 그림", () => {
  it("팔뚝의 자리와 둘레는 몸 에셋의 값이다", () => {
    for (const [asset, arm] of Object.entries(FOREARMS)) {
      const file = new URL(`../apps/web/public/assets/${asset}.json`, import.meta.url); expect(existsSync(file)).toBe(true);
      const text = readFileSync(file, "utf8").replace(/\s+/g, ""); for (const s of arm.samples) expect(text).toContain(String(s.girthMm));
    }
  });
  it("밴드는 팔뚝 둘레만 하고, 보드와 진동 모터는 밴드 바깥 면에 있다", () => {
    const body = { asset: "human/male", name: "몸", position: [0, 0, 0], rotation: [0, 0, 0], sizeMm: [500, 300, 1730.4] }, at: [number, number, number] = [419, 111, 1100];
    const part = (name: string, size: [number, number, number]) => ({ name, primitive: "box", size, position: at, rotation: [0, 0, 0], color: "#222222" });
    const out = wrapBand({ parts: [part("벨크로 밴드", [80, 90, 50]), part("보드", [48, 24, 14]), part("진동 모터", [24, 24, 9])], assets: [body] } as never);
    expect(out[0].primitive).toBe("cylinder"); expect(out[0].size[0]).toBeGreaterThan(55); expect(out[0].size[0]).toBeLessThan(90);
    const mid = (q: { position: number[]; size: number[] }) => [q.position[0], q.position[1], q.position[2] + q.size[2] / 2], far = (q: (typeof out)[number]) => Math.hypot(...mid(q).map((v, k) => v - mid(out[0])[k]));
    expect(far(out[1])).toBeGreaterThan(out[0].size[0] / 2 - 4); expect(far(out[2])).toBeGreaterThan(out[0].size[0] / 2 - 4);
  });
});
