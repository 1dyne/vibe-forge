import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { checkReadiness, deriveBuildGuide, effectiveSteps, emptyState, ensureBuildGuide, guideBrief, josa, recordStep, reportStuck, resolveStuck, setPrintEstimator, stubEstimator, stepDiagram, symptomsFor, viewBuildGuide, GuideError, StuckError, type BuildGuide, type GuideStep } from "../apps/web/lib/build-guide";
import type { LocalProject } from "../apps/web/lib/project-types";
import { bandProject, samProject } from "./build-guide-fixtures";
import { pressBuildStart } from "./build-gate";

const byId = (guide: BuildGuide, id: string) => guide.steps.find((s) => s.id === id)!;
const order = (guide: BuildGuide, ...ids: string[]) => ids.map((id) => guide.steps.findIndex((s) => s.id === id));
const sorted = (xs: number[]) => xs.every((x, i) => x >= 0 && (i === 0 || xs[i - 1] < x));

describe("만들기 가이드: 자리 나누기", () => {
  it("출력이 도는 동안 납땜하고, 하루가 끝나면 완성품이 손에 있다 (자세 밴드)", () => {
    const guide = deriveBuildGuide(bandProject());
    expect(guide.sessions).toHaveLength(1);
    const day = guide.sessions[0];
    expect(day.where).toBe("makerspace");
    expect(day.outcome).toEqual([{ icon: "device", text: "완성품" }]);
    // 출력을 먼저 걸고, 그 뒤에 납땜한다
    expect(sorted(order(guide, "prepare", "print:start", "print:watch", "solder:U1.3V3-IMU1.VCC", "print:collect", "tryout"))).toBe(true);
    const print = day.tracks.find((t) => t.id === "print")!;
    expect(print).toMatchObject({ minutes: 180, finishesHere: true, startsAfter: "prepare" });
    // 손이 먼저 끝나면 출력이 끝날 때까지 기다린 시간이 자리에 들어간다
    expect(day.idleMinutes).toBeGreaterThan(0);
    expect(day.minutes).toBeLessThanOrEqual(240 * 1.15);
    expect(day.tracks.find((t) => t.id === "hands")!.stepIds).not.toContain("print:start");
  });

  it("출력이 하루에 안 끝나면 맡겨 두고, 다음 자리에서 하우징을 한다 (사만다)", () => {
    // 기본 추정기는 목업과 같은 계산이다(basis: estimator). 여기서는 하루에 안 끝나는 긴 출력을 보려고 임시 계산을 끼운다
    expect(deriveBuildGuide(samProject()).print.jobs.every((j) => j.basis === "estimator" && j.minutes! > 0)).toBe(true);
    setPrintEstimator(stubEstimator);
    const guide = (() => { try { return deriveBuildGuide(samProject()); } finally { setPrintEstimator(null); } })();
    expect(guide.print).toMatchObject({ where: "makerspace", totalMinutes: 225 });
    expect(guide.print.jobs.every((j) => j.basis === "rough")).toBe(true);
    expect(guide.sessions.map((s) => s.title)).toEqual(["1일차", "2일차"]);
    const [first, second] = guide.sessions;
    expect(first.breakReason).toBe("출력이 오늘 안 끝나요");
    expect(first.outcome.map((o) => o.text)).toEqual(["동작하는 회로", "출력 맡김"]);
    expect(first.tracks.find((t) => t.id === "print")!.finishesHere).toBe(false);
    expect(second.stepIds[0]).toBe("print:collect");
    // 출력물은 프린터가 있는 곳에서 찾는다
    expect(second.where).toBe("makerspace");
    expect(second.outcome.map((o) => o.text)).toEqual(["완성품"]);
    // 모든 단계는 꼭 한 자리에 들어 있다
    expect(guide.sessions.flatMap((s) => s.stepIds).sort()).toEqual(guide.steps.map((s) => s.id).sort());
  });

  it("한 자리의 시간을 줄이면 자리가 늘고, 확인은 그것이 지키는 단계와 같은 자리에 남는다", () => {
    const guide = deriveBuildGuide(bandProject(), { sessionMinutes: 60 });
    expect(guide.sessions.length).toBe(2);
    for (const step of guide.steps.filter((s) => s.kind === "check" && s.check!.guards.length)) {
      const session = guide.sessions.find((s) => s.stepIds.includes(step.id))!;
      const guardedHere = step.check!.guards.filter((g) => session.stepIds.includes(g));
      // 바로 앞 단계(방금 한 위험한 일)는 같은 자리다
      const prev = guide.steps[guide.steps.indexOf(step) - 1];
      expect(session.stepIds, step.id).toContain(prev.id);
      if (step.id.startsWith("check:joint")) expect(guardedHere.length).toBe(step.check!.guards.length);
    }
    expect(guide.sessions.every((s) => s.outcome.length > 0 && s.stepIds.length > 0)).toBe(true);
    // 끝에 조금 남은 일로 자리를 새로 열지 않는다: 마지막 자리가 '써 보기' 하나뿐이지 않다
    expect(guide.sessions.at(-1)!.stepIds.length).toBeGreaterThan(1);
    // 전원 줄이 둘이면 합선 확인은 한 줄에 한 쌍씩 짚는다
    expect(guide.steps.find((s) => s.id === "check:short")!.lines).toEqual(["전원을 다 빼고, 삐 소리 모드로 3V3과 GND를 짚어요.", "뒷면 BAT+와 GND도 짚어요."]);
  });

  it("납땜 도구가 없으면 납땜은 메이커스페이스에서, 집에 프린터가 있고 도구도 있으면 집에서 한다", () => {
    const noIron = deriveBuildGuide(bandProject({ profile: { tools: ["멀티미터"], printerAccess: "own" } }));
    expect(byId(noIron, "solder:U1.3V3-IMU1.VCC").where).toBe("makerspace");
    expect(noIron.sessions[0].where).toBe("makerspace");
    const home = deriveBuildGuide(bandProject({ profile: { printerAccess: "own" } }));
    expect(home.print.where).toBe("home");
    expect(home.sessions.every((s) => s.where === "home")).toBe(true);
  });

  it("납땜이 서툴면 납땜 시간이 길어진다", () => {
    const minutes = (skill: "none" | "comfortable") => byId(deriveBuildGuide(bandProject({ profile: { solderingSkill: skill } })), "solder:U1.3V3-IMU1.VCC").minutes;
    expect(minutes("none")).toBeGreaterThan(minutes("comfortable"));
  });

  it("출력 서비스에 맡기면 출력 단계가 없고, 하우징은 도착한 뒤의 자리로 간다", () => {
    const guide = deriveBuildGuide(bandProject({ profile: { printerAccess: "service" } }));
    expect(guide.steps.some((s) => s.kind === "print_start")).toBe(false);
    expect(guide.sessions[0].breakReason).toBe("출력물이 와야 해요");
    expect(guide.sessions[1].stepIds[0]).toBe("housing:case:fit");
  });

  it("출력 추정기를 끼우면 그 값으로 자리를 나눈다 (임시 계산은 어림으로 표시된다)", () => {
    try {
      setPrintEstimator(() => ({ minutes: 20, sizeMm: [60, 36, 14], basis: "estimator" }));
      const guide = deriveBuildGuide(samProject());
      expect(guide.print.jobs.every((j) => j.basis === "estimator" && j.minutes === 20)).toBe(true);
      expect(guide.sessions).toHaveLength(1);
      expect(guide.sessions[0].outcome.map((o) => o.text)).toEqual(["완성품"]);
    } finally { setPrintEstimator(null); }
    expect(byId(deriveBuildGuide(samProject()), "print:start").doneLook).toContain("어림");
  });
});

describe("만들기 가이드: 단계", () => {
  it("핀은 보드에 인쇄된 이름 그대로고, 회로 기록에 없는 연결은 만들지 않는다", () => {
    const project = samProject();
    const guide = deriveBuildGuide(project);
    const nets = project.build!.blueprint.nets;
    const made = guide.steps.filter((s) => s.kind !== "check").flatMap((s) => s.connections);
    expect(made).toHaveLength(8);
    for (const c of made) expect(nets.some((n) => n.members.includes(`${c.from.ref}.${c.from.pin}`) && n.members.includes(`${c.to.ref}.${c.to.pin}`)), `${c.from.pin}-${c.to.pin}`).toBe(true);
    // 소켓은 한 번에 꽂는다: 네 자리가 한 단계
    const plug = byId(guide, "plug:HX1-U1");
    expect(plug.connections.map((c) => `${c.to.label}↔${c.from.label}`)).toEqual(["VCC↔3V3", "GND↔G7", "SCK↔G5", "DT↔G6"]);
    expect(plug.mistake).toContain("VCC↔3V3");
    // 로드셀은 제 선의 색으로 부른다
    const red = byId(guide, "solder:HX1.E+-LC1.RED");
    expect(red.action).toBe("로드셀 빨간 선을 HX711의 'E+' 자리에 납땜해요.");
    expect(red.connections[0].color).toBe("red");
    expect(red.joints).toBe(1);
  });

  it("한 단계에 동작 하나, 글은 짧다: 제목 두세 낱말, 할 일 한 문장", () => {
    for (const project of [samProject(), bandProject()]) {
      const guide = deriveBuildGuide(project);
      for (const s of guide.steps) {
        // 선 잇기 제목은 "무슨 부품 · 어느 선 · 어떻게"라 네 낱말까지 간다(진동 드라이버 빨간선 잇기)
        expect(s.title.split(/\s+/).length, `${s.id} 제목: ${s.title}`).toBeLessThanOrEqual(4);
        expect(s.title.length, s.title).toBeLessThanOrEqual(14);
        if (!s.lines) expect(s.action.split(/(?<=[.!?])\s+/).length, `${s.id}: ${s.action}`).toBe(1);
        expect(s.action.length, s.action).toBeLessThanOrEqual(60);
        expect(s.action).toMatch(/요\.$/);
        expect(s.doneLook.trim() && s.mistake.trim(), s.id).toBeTruthy();
        if (s.kind === "solder" || s.kind === "wire") expect(s.connections, s.id).toHaveLength(1);
      }
      expect(new Set(guide.steps.map((s) => s.id)).size).toBe(guide.steps.length);
    }
  });

  it("중간 테스트는 위험한 단계 바로 뒤에 온다: 전원선 납땜 뒤 통전, 전원 넣기 전 합선, 전지 잇기 전 극성", () => {
    const guide = deriveBuildGuide(bandProject());
    const kinds = guide.steps.map((s) => s.id);
    // IMU의 전원선 둘을 납땜한 뒤(신호선까지 끝나면) 바로 통전 확인
    const joint = byId(guide, "check:joint:IMU1");
    expect(joint.check).toMatchObject({ how: "continuity", meter: "통전(삐 소리)", guards: ["solder:U1.3V3-IMU1.VCC", "solder:U1.GND-IMU1.GND"] });
    expect(joint.check!.probes).toHaveLength(2);
    expect(kinds.indexOf("check:joint:IMU1")).toBe(kinds.indexOf("solder:U1.D5-IMU1.SCL") + 1);
    // 합선 확인 → 극성 확인 → 전지 납땜 → 전원 넣기
    expect(sorted(order(guide, "check:joint:DRV1", "check:short", "check:polarity:BT1", "solder:U1.GND-BT1.GND", "solder:U1.BAT+-BT1.VBAT", "check:power-on", "flash", "check:together", "check:before-close", "housing:lid:join:1", "tryout"))).toBe(true);
    expect(byId(guide, "check:short").check!.expect).toBe("삐 소리가 안 나요.");
    // 정상 전압은 부품 카드에 있는 값만 쓴다
    expect(byId(guide, "check:polarity:BT1").check!.expect).toBe("3~4.2V로 나와요.");
    // 테스트가 끝에 몰려 있지 않다: 납땜 사이에 확인이 있다
    const firstCheck = guide.steps.findIndex((s) => s.kind === "check"), lastSolder = guide.steps.map((s) => s.kind).lastIndexOf("solder");
    expect(firstCheck).toBeLessThan(lastSolder);
  });

  it("멀티미터가 없으면 눈으로 하는 확인으로 바뀐다", () => {
    const guide = deriveBuildGuide(bandProject({ profile: { tools: ["납땜 도구"] } }));
    expect(byId(guide, "check:short").check).toMatchObject({ how: "look", meter: null });
    expect(byId(guide, "check:short").tools).toEqual([]);
  });

  it("안전 한 줄은 그 일이 일어나는 단계에만 붙는다", () => {
    const guide = deriveBuildGuide(bandProject());
    const domains = (id: string) => byId(guide, id).safety.map((s) => s.domain);
    expect(domains("solder:U1.3V3-IMU1.VCC")).toEqual(["heat"]);
    expect(domains("solder:U1.BAT+-BT1.VBAT")).toEqual(["heat", "lithium"]);
    expect(domains("check:polarity:BT1")).toEqual(["lithium"]);
    expect(domains("wait:charge")).toEqual(["lithium"]);
    expect(domains("tryout")).toEqual(["wearable"]);
    expect(domains("print:watch")).toEqual(["heat"]);
    expect(domains("prepare")).toEqual([]);
    expect(domains("flash")).toEqual([]);
    for (const s of guide.steps) for (const line of s.safety) expect(line.line.split(/(?<=[.])\s+/).length, line.line).toBeLessThanOrEqual(2);
    // 리튬도 몸에 차는 것도 아니면 그 줄이 없다
    expect(deriveBuildGuide(samProject()).steps.flatMap((s) => s.safety.map((x) => x.domain)).filter((d) => d !== "heat")).toEqual([]);
  });

  it("달그락이 쓴 조립 가이드가 있으면 그 순서를 따르고, 처음 전원을 넣는 단계 앞에 합선 확인을 끼운다", () => {
    const guide = deriveBuildGuide(samProject({ withAssembly: true }));
    expect(guide.source).toBe("assembly");
    const ids = guide.steps.map((s) => s.id);
    expect(ids.indexOf("check:short")).toBe(ids.indexOf("asm:5") - 1);
    expect(byId(guide, "asm:5")).toMatchObject({ kind: "check" });
    expect(ids).not.toContain("check:power-on");
    // 쉬운 순서는 한 단계 안의 줄로 남는다
    expect(byId(guide, "asm:4").lines!.length).toBeGreaterThan(3);
    // 테스트 계획의 테스트가 한 단계씩
    expect(ids.filter((id) => id.startsWith("test:"))).toHaveLength(6);
    expect(byId(guide, "asm:3").prepared).toBe(true);
  });

  it("조사는 받침에 맞게 붙는다", () => {
    expect([josa("HX711", "을를"), josa("G7", "을를"), josa("3V3", "과와"), josa("GND", "을를"), josa("로드셀", "을를"), josa("보드", "이가"), josa("SCL", "과와")]).toEqual(["HX711을", "G7을", "3V3과", "GND를", "로드셀을", "보드가", "SCL과"]);
  });
});

describe("만들기 가이드: 그림", () => {
  const attrs = (svg: string, name: string) => [...svg.matchAll(new RegExp(`${name}="([^"]*)"`, "g"))].map((m) => m[1]);

  it("모든 단계에 그림이 있고, 바깥 그림을 쓰지 않는다", () => {
    for (const project of [samProject(), samProject({ withAssembly: true }), bandProject()]) {
      const guide = deriveBuildGuide(project);
      for (const s of guide.steps) {
        const svg = stepDiagram(s, guide.print.jobs);
        expect(svg.startsWith("<svg") && svg.endsWith("</svg>"), s.id).toBe(true);
        expect(svg).not.toMatch(/<image|href=|url\(|<script|NaN|undefined/);
        expect(svg).toContain(`aria-label="`);
      }
    }
  });

  it("납땜 그림은 그 단계의 핀 이름과 선 색을 그린다", () => {
    const guide = deriveBuildGuide(bandProject());
    const svg = stepDiagram(byId(guide, "solder:U1.3V3-IMU1.VCC"));
    expect(svg).toContain(">3V3<");
    expect(svg).toContain(">VCC<");
    expect(svg).toContain(">XIAO<");
    expect(svg).toContain(">MPU-6050<");
    expect(attrs(svg, "data-color")).toEqual(["red"]);
    // 이 단계에 없는 핀은 그리지 않는다
    expect(svg).not.toContain(">SDA<");
  });

  it("소켓 그림은 네 자리를 다 그리고, 확인 그림은 리드 두 개와 기대를 그린다", () => {
    const guide = deriveBuildGuide(samProject());
    expect(attrs(stepDiagram(byId(guide, "plug:HX1-U1")), "data-color")).toHaveLength(4);
    const check = stepDiagram(byId(guide, "check:short"));
    expect(attrs(check, "data-probe")).toEqual(["3V3", "G7"]);
    expect(check).toContain("삐 소리가 안 나요.");
    expect(attrs(check, "data-color")).toEqual([]);
  });

  it("출력 그림은 조각을 판 위에 놓고 크기와 시간을 적는다", () => {
    const guide = deriveBuildGuide(bandProject());
    const svg = stepDiagram(byId(guide, "print:start"), guide.print.jobs);
    expect(attrs(svg, "data-region")).toEqual(["case", "lid"]);
    expect(svg).toContain("60×36×14mm");
    expect(svg).toContain(">3:00<");
  });

  it("글자는 그림을 깨지 않게 바뀐다", () => {
    const step: GuideStep = { ...byId(deriveBuildGuide(bandProject()), "tryout"), title: `<b>"x"&` };
    expect(stepDiagram(step)).toContain("&lt;b&gt;&quot;x&quot;&amp;");
  });
});

describe("만들기 가이드: 막혔어요", () => {
  const fresh = () => { const project = bandProject(); ensureBuildGuide(project); return project; };
  const done = (project: LocalProject, ...ids: string[]) => { for (const id of ids) project.buildGuide!.state = recordStep(project.buildGuide!, id, "done", "person"); };

  it("단계의 종류마다 고를 증상이 다르고, 모두 바로 해 볼 것이 있다", () => {
    const guide = deriveBuildGuide(bandProject());
    for (const s of guide.steps) {
      const symptoms = symptomsFor(s);
      expect(symptoms.length, s.id).toBeGreaterThanOrEqual(3);
      expect(symptoms.at(-1)!.id).toBe("other");
      for (const x of symptoms) { expect(x.firstAid.trim(), x.id).toBeTruthy(); expect(x.label.split(/\s+/).length, x.label).toBeLessThanOrEqual(3); }
    }
    expect(symptomsFor(byId(guide, "solder:U1.3V3-IMU1.VCC")).map((s) => s.id)).toContain("bridge");
    expect(symptomsFor(byId(guide, "print:watch")).map((s) => s.id)).toContain("nostick");
  });

  it("옆 핀과 붙었다고 하면 고치기 단계가 앞에 끼고, 그 단계는 다시 한다", () => {
    const project = fresh();
    done(project, "prepare", "print:start", "print:watch");
    const { guide, state } = project.buildGuide!;
    const result = reportStuck(guide, state, { stepId: "solder:U1.3V3-IMU1.VCC", symptomId: "bridge", text: "VCC랑 GND가 붙은 것 같아요", hasPhoto: true }, "s1", "2026-12-25T01:00:00.000Z");
    project.buildGuide!.state = result.state;
    expect(result.report).toMatchObject({ adapted: "fix_inserted", fixStepId: "fix:s1", status: "open" });
    const steps = effectiveSteps(guide, result.state).map((s) => s.id);
    expect(steps.indexOf("fix:s1")).toBe(steps.indexOf("solder:U1.3V3-IMU1.VCC") - 1);
    const view = viewBuildGuide(project);
    expect(view.state === "ready" && view.current!.step).toMatchObject({ id: "fix:s1", kind: "fix", title: "납 떼기" });
    // 고치기 단계도 같은 자리에 든다
    expect(view.state === "ready" && view.sessions[0].steps.some((s) => s.id === "fix:s1")).toBe(true);
    // 고치기 단계를 끝내면 원래 단계로 돌아오고, 끝내면 막힘이 닫힌다
    done(project, "fix:s1");
    const back = viewBuildGuide(project);
    expect(back.state === "ready" && back.current!.step).toMatchObject({ id: "solder:U1.3V3-IMU1.VCC", status: "redo" });
    expect(back.state === "ready" && back.current!.stuck?.id).toBe("s1");
    done(project, "solder:U1.3V3-IMU1.VCC");
    expect(project.buildGuide!.state.stuck[0]).toMatchObject({ status: "resolved", resolvedBy: "person" });
  });

  it("대장에게 가는 글에는 단계의 맥락이 붙어 있어 다시 설명하지 않아도 된다", () => {
    const project = fresh();
    done(project, "prepare", "print:start", "print:watch");
    const { chief } = reportStuck(project.buildGuide!.guide, project.buildGuide!.state, { stepId: "solder:U1.3V3-IMU1.VCC", symptomId: "bridge", text: "VCC랑 GND가 붙은 것 같아요", hasPhoto: true }, "s1");
    expect(chief.split("\n")[0]).toBe("막혔어요: 옆 핀과 붙음");
    for (const must of ["내 말: VCC랑 GND가 붙은 것 같아요", "(사진을 함께 보냈어요)", "1일차", "움직임 센서 빨간선 납땜 [solder:U1.3V3-IMU1.VCC]", "할 일: 빨간 선으로 MPU-6050의 'VCC' 자리와 XIAO의 '3V3' 자리를 납땜해요.", "IMU1.VCC(VCC) ↔ U1.3V3(3V3), red 선, 3V3", "앞 단계: 꺼내 놓기(done) → 출력 걸기(done) → 첫 층 보기(done)", "바로 안내한 것:", "고치기 단계를 앞에 끼웠어요", "막힘 id: s1"]) expect(chief, must).toContain(must);
  });

  it("확인 결과가 다르면 그 확인이 지키는 납땜을 다시 하기로 표시한다", () => {
    const project = fresh();
    const { guide } = project.buildGuide!;
    const upTo = guide.steps.findIndex((s) => s.id === "check:joint:IMU1");
    done(project, ...guide.steps.slice(0, upTo).map((s) => s.id));
    const result = reportStuck(guide, project.buildGuide!.state, { stepId: "check:joint:IMU1", symptomId: "unexpected" }, "s2");
    project.buildGuide!.state = result.state;
    expect(result.report.adapted).toBe("redo_marked");
    expect(result.state.results["solder:U1.3V3-IMU1.VCC"].status).toBe("redo");
    expect(result.state.results["solder:U1.D4-IMU1.SDA"].status).toBe("done");
    const view = viewBuildGuide(project);
    expect(view.state === "ready" && view.current!.step.id).toBe("solder:U1.3V3-IMU1.VCC");
  });

  it("뜨겁거나 냄새가 나면 멈추고, 대장이 풀기 전에는 끝났다고 적을 수 없다", () => {
    const project = fresh();
    const { guide } = project.buildGuide!;
    const result = reportStuck(guide, project.buildGuide!.state, { stepId: "check:power-on", symptomId: "hot" }, "s3");
    project.buildGuide!.state = result.state;
    expect(result.report).toMatchObject({ adapted: "stopped", firstAid: "전원을 바로 뽑아요." });
    expect(() => recordStep(project.buildGuide!, "check:power-on", "done", "person")).toThrowError(GuideError);
    project.buildGuide!.state = resolveStuck(guide, project.buildGuide!.state, { stuckId: "s3", resolution: "전지 선이 거꾸로였어요.", redo: ["solder:U1.BAT+-BT1.VBAT"], fix: { title: "선 바꾸기", action: "전지의 두 선을 떼어 서로 바꿔 붙여요.", doneLook: "빨간 선이 BAT에 있어요." } }, "agent");
    const state = project.buildGuide!.state;
    expect(state.stuck[0]).toMatchObject({ status: "resolved", resolvedBy: "agent", resolution: "전지 선이 거꾸로였어요." });
    expect(state.results["solder:U1.BAT+-BT1.VBAT"].status).toBe("redo");
    expect(state.fixes[0]).toMatchObject({ id: "fix:s3:1", beforeId: "check:power-on", title: "선 바꾸기" });
    expect(() => recordStep(project.buildGuide!, "check:power-on", "done", "person")).not.toThrow();
  });

  it("그 단계에 없는 증상이나 없는 단계는 받지 않는다", () => {
    const project = fresh();
    const { guide, state } = project.buildGuide!;
    expect(() => reportStuck(guide, state, { stepId: "flash", symptomId: "bridge" }, "x")).toThrowError(StuckError);
    expect(() => reportStuck(guide, state, { stepId: "nope", symptomId: "other" }, "x")).toThrowError(StuckError);
    expect(() => resolveStuck(guide, state, { stuckId: "nope", resolution: "x" }, "agent")).toThrowError(StuckError);
  });

  it("전원 넣기 전 확인은 까닭 없이 건너뛸 수 없다", () => {
    const project = fresh();
    expect(() => recordStep(project.buildGuide!, "check:short", "skipped", "person")).toThrowError(GuideError);
    expect(() => recordStep(project.buildGuide!, "check:short", "skipped", "person", "멀티미터가 없어요")).not.toThrow();
  });
});

describe("만들기 가이드: 비어 있지 않게", () => {
  it("회로도 하우징도 없으면 빈 화면 대신 막힌 이유와 달그락이 다음에 할 일을 낸다", () => {
    const project = bandProject();
    project.build = null; project.housing = undefined;
    const { readiness } = ensureBuildGuide(project);
    expect(readiness).toMatchObject({ ok: false, code: "no_design" });
    expect(!readiness.ok && readiness.agentNext).toContain("submit_circuit");
    const view = viewBuildGuide(project);
    expect(view).toEqual({ state: "blocked", code: "no_design", personLine: "설계를 마무리하고 있어요." });
    expect(guideBrief(project)).toContain("[no_design]");
    expect(project.testPlan).toBeUndefined();
  });

  it("회로 검사가 막혀 있으면 틀린 배선으로 단계를 보이지 않는다", () => {
    const project = bandProject();
    project.build!.checks = [{ id: "voltage-mismatch", verdict: "fail", severity: "blocked", message: "5V를 3.3V 핀에" }];
    ensureBuildGuide(project);
    expect(checkReadiness(project, project.buildGuide!.guide)).toMatchObject({ ok: false, code: "circuit_blocked" });
  });

  it("연결이 하나도 없는 회로면 이유를 적는다", () => {
    const project = bandProject();
    project.build!.blueprint.nets = []; project.housing = undefined;
    const guide = deriveBuildGuide(project);
    // 배선 단계는 없지만 코드 올리기와 확인은 있다: 비어 있지는 않다
    expect(guide.notes[0]).toContain("연결(nets)이 없어");
    expect(checkReadiness(project, guide).ok).toBe(true);
    expect(checkReadiness(project, { ...guide, sessions: [] })).toMatchObject({ ok: false, code: "no_sessions" });
    const noChecks = guide.steps.filter((s) => s.kind !== "check");
    expect(checkReadiness(project, { ...guide, steps: noChecks, sessions: guide.sessions.map((x) => ({ ...x, stepIds: x.stepIds.filter((id) => noChecks.some((s) => s.id === id)) })) })).toMatchObject({ ok: false, code: "no_tests" });
    expect(checkReadiness(project, { ...guide, steps: guide.steps.map((s, i) => (i === 1 ? { ...s, doneLook: " " } : s)) })).toMatchObject({ ok: false, code: "step_incomplete" });
  });

  it("가이드를 만들면 비어 있던 테스트 계획과 안전 검토도 찬다. 이미 있는 것은 건드리지 않는다", () => {
    const project = bandProject();
    const first = ensureBuildGuide(project);
    expect(first).toMatchObject({ changed: true, readiness: { ok: true } });
    expect(project.testPlan!.cases.length).toBeGreaterThanOrEqual(5);
    expect(project.testPlan!.cases.every((c) => /^bg-\d+$/.test(c.id) && c.expect.observe)).toBe(true);
    expect(project.safety!.items.some((i) => i.required)).toBe(true);
    expect(ensureBuildGuide(project).changed).toBe(false);
    const own = samProject({ withAssembly: true });
    const cases = structuredClone(own.testPlan!.cases);
    ensureBuildGuide(own);
    expect(own.testPlan!.cases).toEqual(cases);
  });

  it("설계가 바뀌면 다시 만들고, 사람의 기록은 같은 단계에 남는다", () => {
    const project = bandProject();
    ensureBuildGuide(project);
    project.buildGuide!.state = recordStep(project.buildGuide!, "prepare", "done", "person");
    project.buildGuide!.state.overrides = { flash: { title: "코드 넣기", mistake: "케이블을 먼저 봐요." } };
    const before = project.buildGuide!.guide.basis;
    project.build!.blueprint.components = project.build!.blueprint.components.filter((c) => c.ref !== "DRV1");
    project.build!.blueprint.nets = project.build!.blueprint.nets.map((n) => ({ ...n, members: n.members.filter((m) => !m.startsWith("DRV1.")) }));
    expect(ensureBuildGuide(project).changed).toBe(true);
    expect(project.buildGuide!.guide.basis).not.toBe(before);
    expect(project.buildGuide!.guide.steps.some((s) => s.id.includes("DRV1"))).toBe(false);
    const view = viewBuildGuide(project);
    expect(view.state === "ready" && view.sessions[0].steps[0]).toMatchObject({ id: "prepare", status: "done" });
    expect(view.state === "ready" && view.sessions.flatMap((s) => s.steps).find((s) => s.id === "flash")!).toMatchObject({ title: "코드 올리기", mistake: "케이블을 먼저 봐요." });
    // 같은 일의 이름은 화면에서 하나로 보이고, 달그락이 쓴 이름은 기록에 남는다
    expect(project.buildGuide!.state.overrides!.flash.title).toBe("코드 넣기");
  });

  it("화면에 주는 모양: 오늘의 작업 목표, 지금 단계 하나, 그림, 증상", () => {
    const project = bandProject();
    ensureBuildGuide(project);
    const view = viewBuildGuide(project);
    if (view.state !== "ready") throw new Error("ready가 아니에요");
    expect(view.today).toMatchObject({ sessionId: "s1", title: "1일차", where: "makerspace", outcome: [{ icon: "device", text: "완성품" }], done: 0, print: { minutes: 180, finishesHere: true, started: false } });
    expect(view.current).toMatchObject({ step: { id: "prepare", number: 1, status: "todo" }, next: { title: "출력 걸기" } });
    expect(view.current!.picture.startsWith("<svg")).toBe(true);
    expect(view.current!.total).toBe(project.buildGuide!.guide.steps.length);
    expect(view.finished).toBe(false);
    for (const s of project.buildGuide!.guide.steps) project.buildGuide!.state = recordStep(project.buildGuide!, s.id, "done", "person");
    const end = viewBuildGuide(project);
    expect(end.state === "ready" && end.finished && end.current === null && end.sessions.every((s) => s.status === "done")).toBe(true);
  });
});

// 도구와 화면의 길: 대장간에 들어가는 순간 AI를 기다리지 않고 가이드가 생긴다.
describe("만들기 가이드: 도구와 화면 (세 길 공통)", () => {
  const SECRET = "test-secret-for-build-guide-0123456789abcdef";
  let folder: string;
  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "forge-build-guide-"));
    vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
    vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
    vi.stubEnv("SESSION_SECRET", SECRET);
    vi.stubEnv("APP_BASE_URL", "http://localhost:3000");
  });
  afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

  it("달그락이 조립 가이드·테스트를 쓰지 않아도, 대장간에 들어가면 가이드·자리·테스트가 차 있다", async () => {
    const { POST: mcpPost } = await import("../apps/web/app/api/mcp/[token]/route");
    const { POST: workflowPost } = await import("../apps/web/app/api/projects/[id]/workflow/route");
    const guideRoute = await import("../apps/web/app/api/projects/[id]/build-guide/route");
    const { createUser } = await import("../apps/web/lib/users");
    const { userSessionValue } = await import("../apps/web/lib/session");
    const { TOOLS, toolVisible } = await import("../apps/web/lib/mcp-tools");
    const { token } = await createUser("만들기 테스트", false);
    let n = 0;
    const tool = async (name: string, args: Record<string, unknown>) => (await (await mcpPost(new NextRequest(`http://localhost/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) }), { params: Promise.resolve({ token }) })).json()).result as { content: Array<{ text: string }>; structuredContent?: Record<string, any>; isError?: boolean };
    const seed = JSON.parse(await readFile(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")) as { calls: Array<{ tool: string; args: Record<string, unknown> }> };
    let id = "";
    // 조립 가이드와 테스트 계획은 넣지 않는다: 실제 프로젝트에서 비어 있던 그대로
    for (const call of seed.calls.filter((c) => !["set_assembly_guide", "set_test_plan"].includes(c.tool))) {
      const result = await tool(call.tool, JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", id)));
      expect(result.isError, `${call.tool}: ${result.content?.[0]?.text}`).toBeFalsy();
      if (call.tool === "create_project") id = result.structuredContent!.id as string;
      if (call.tool === "set_project_scope") expect((await pressBuildStart(token, id)).status).toBe(200);
    }
    const cookie = "dalgeurak_session=" + userSessionValue(token);
    const headers = { "content-type": "application/json", origin: "http://localhost:3000", cookie };
    const params = { params: Promise.resolve({ id }) };
    let last: { project?: LocalProject; error?: string } = {};
    for (const action of ["approve_circuit", "approve_mockup", "enter_workshop"]) {
      last = await (await workflowPost(new NextRequest(`http://localhost:3000/api/projects/${id}/workflow`, { method: "POST", headers, body: JSON.stringify({ action }) }), params)).json();
      expect(last.error, `${action}: ${last.error}`).toBeUndefined();
    }
    const entered = last.project!;
    expect(entered.assembly).toBeUndefined();
    expect(entered.buildGuide!.guide.sessions.length).toBeGreaterThanOrEqual(1);
    expect(entered.buildGuide!.guide.steps.length).toBeGreaterThan(10);
    expect(entered.testPlan!.cases.length).toBeGreaterThanOrEqual(3);

    // 화면이 읽는 자리
    const got = await (await guideRoute.GET(new NextRequest(`http://localhost:3000/api/projects/${id}/build-guide`, { headers: { cookie } }), params)).json();
    expect(got.view).toMatchObject({ state: "ready", current: { step: { id: "prepare" } } });
    const post = async (body: unknown) => { const r = await guideRoute.POST(new NextRequest(`http://localhost:3000/api/projects/${id}/build-guide`, { method: "POST", headers, body: JSON.stringify(body) }), params); return { status: r.status, body: await r.json() }; };
    expect((await post({ action: "done", stepId: "prepare" })).body.view.current.step.id).toBe(entered.buildGuide!.guide.steps[1].id);
    const stuck = await post({ action: "stuck", stepId: "plug:HX1-U1", symptomId: "nofit", text: "핀이 휘었어요" });
    expect(stuck.body.stuck).toMatchObject({ firstAid: "힘주지 말고 방향을 뒤집어 봐요.", urgent: false });
    expect(stuck.body.stuck.chief).toContain("저울 증폭기 꽂기 [plug:HX1-U1]");
    expect((await post({ action: "stuck", stepId: "plug:HX1-U1", symptomId: "bridge" })).status).toBe(409);
    expect((await post({ action: "nope" })).status).toBe(400);

    // 달그락이 읽는 자리: 세 길 모두 같은 도구를 본다
    for (const name of ["get_build_guide", "refine_build_step", "edit_build_steps", "record_build_step", "report_stuck", "resolve_stuck", "plan_build_sessions"]) {
      const def = TOOLS.find((t) => t.name === name)!;
      expect(def, name).toBeTruthy();
      expect(toolVisible(def, "web") && toolVisible(def, "own"), name).toBe(true);
    }
    const read = await tool("get_build_guide", { projectId: id });
    expect(read.content[0].text).toContain("열린 막힘");
    expect(read.content[0].text).toContain("핀이 휘었어요");
    const stuckId = stuck.body.stuck.stuckId as string;
    const resolved = await tool("resolve_stuck", { projectId: id, stuckId, resolution: "핀을 핀셋으로 펴고 다시 꽂아요.", fix: { title: "핀 펴기", action: "휜 핀을 핀셋으로 곧게 펴요.", doneLook: "핀 네 개가 나란해요." } });
    expect(resolved.isError, resolved.content[0].text).toBeFalsy();
    const after = await tool("get_build_guide", { projectId: id });
    expect(after.structuredContent!.sessions[0].steps.map((x: { title: string }) => x.title)).toContain("핀 펴기");
    expect(after.structuredContent!.openStuck).toEqual([]);
    // 긴 제목과 여러 문장도 받는다
    const long = await tool("refine_build_step", { projectId: id, stepId: "flash", title: "보드에 코드를 올리는 아주 긴 제목" });
    expect(long.isError, long.content[0].text).toBeFalsy();
    const two = await tool("refine_build_step", { projectId: id, stepId: "flash", action: "USB를 꽂아요. 올리기를 눌러요." });
    expect(two.isError, two.content[0].text).toBeFalsy();
    expect((await tool("refine_build_step", { projectId: id, stepId: "flash", title: "코드 넣기" })).isError).toBeFalsy();
    const planned = await tool("plan_build_sessions", { projectId: id, sessionMinutes: 45 });
    expect(planned.content[0].text).toMatch(/자리 [2-9]개/);
    expect((await tool("record_build_step", { projectId: id, stepId: "check:short", status: "skipped" })).isError).toBe(true);
  });
});
