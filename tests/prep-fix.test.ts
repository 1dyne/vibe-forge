import { readFileSync } from "node:fs";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { BuildSurface, PrepareSurface, TrySurface } from "../apps/web/app/forge-tabs";
import { Pieces } from "../apps/web/app/filament/filament-card";
import { splitDraft } from "../apps/web/app/filament/filament-list";
import { HousingView } from "../apps/web/app/housing-view";
import { twoBodies } from "../apps/web/lib/body/plan";
import { outcomeOf } from "../apps/web/lib/build-guide/sessions";
import { leftFixes, severeFixes, type DesignFixes } from "../apps/web/lib/design-fixes";
import { pieceTone, readLabel } from "../apps/web/lib/filament/filament";
import { emptyNext, kitTools, printInfo, shopGroups, unfoundNames } from "../apps/web/lib/forge-tabs";
import { partsList } from "../apps/web/lib/parts-list";
import type { LocalProject } from "../apps/web/lib/project-types";
import { workflowFor } from "../apps/web/lib/workflow";

// 처음 쓰는 사람이 휴대폰으로 준비하기를 지나며 막힌 곳들

type J = Record<string, any>;
const robot = () => JSON.parse(readFileSync(new URL("./desk-robot.fixture.json", import.meta.url), "utf8")) as J;
const source = (f: string) => readFileSync(new URL(`../apps/web/${f}`, import.meta.url), "utf8");
const PIECES = [{ id: "back", name: "몸체 뒤쪽", print: { turn: [0, 0, 0] } }, { id: "front", name: "몸체 앞쪽", print: { turn: [0, 0, 0] } }];
/** 출력 방식을 고르고 빌드를 시작한 로봇. 설계도에는 출력 대행 값이 들어 있다 */
const at = (access: string, phase = "workshop", more: J = {}): LocalProject => {
  const p = robot();
  const w = workflowFor({ ...p, workflow: undefined } as never);
  p.workflow = { ...w, ...p.workflow, purchases: {}, phase, profile: { ...w.profile, ...p.workflow?.profile, printerAccess: access } };
  p.buildPlan.modules = [...p.buildPlan.modules.filter((m: J) => !/대행/.test(m.part)), { part: "3D 출력 대행 (PLA 몸 조각)", role: "몸", qty: 1, unitPriceKRW: 40000 }];
  p.board = undefined;
  return { ...p, ...more } as LocalProject;
};
const names = (p: LocalProject) => partsList(p).rows.map((r) => r.name);
const noop = () => {};
const prepare = (p: LocalProject) => renderToStaticMarkup(createElement(PrepareSurface as any, { project: p, started: p.workflow!.phase === "workshop", onDetail: noop, onBoard: noop, onHave: noop, onKit: noop, onReload: noop, onTab: noop, onFix: noop, onVisitDate: noop, visitDate: "", shape: { data: null, failed: false } }));

describe("출력 방식에 맞는 값과 글", () => {
  it("집이나 메이커스페이스에서 뽑으면 대행 값이 장바구니와 합계에 없다", () => {
    const service = at("service");
    expect(names(service).some((n) => /대행/.test(n))).toBe(true);
    for (const way of ["own", "makerspace"]) {
      expect(names(at(way)).some((n) => /대행/.test(n))).toBe(false);
      expect(names(at(way))).toHaveLength(names(service).length - 1);
    }
  });
  it("맡기면 전자부품 가게에서 찾으라고 하지 않는다", () => {
    const groups = shopGroups(at("service")), g = groups.find((x) => x.lines.some((r) => /대행/.test(r.name)))!;
    expect(g.name).toBe("출력 대행"); expect(g.lines).toHaveLength(1);
    expect(unfoundNames(groups).some((n) => /대행/.test(n))).toBe(false);
  });
  it("집에서 뽑으면 3D 프린터는 있는 도구다", () => {
    const printer = (way: string) => { const p = at(way); p.buildGuide = { guide: { steps: [{ id: "print", tools: ["3D 프린터"] }] } } as never; return kitTools(p).find((t) => t.name === "3D 프린터"); };
    expect(printer("own")?.have).toBe(true); expect(printer("makerspace")).toMatchObject({ have: false, where: "메이커스페이스" });
  });
  it("집에서 뽑는 날의 목표는 '출력 맡김'이 아니다", () => {
    const steps = [{ id: "print", kind: "print_start" }] as never;
    expect(outcomeOf(steps, [], false, "home").map((o) => o.text)).toContain("출력 시작");
    expect(outcomeOf(steps, [], false, "service").map((o) => o.text)).toContain("출력 맡김");
  });
});

describe("출력 파일", () => {
  it("조각이 있으면 조각이 기준이고, 옛 계획과 다르면 한 줄로 밝힌다", () => {
    const p = at("own", "workshop", { bodyDesign: { pieces: PIECES, parts: [], moves: [], touches: [], source: "", result: { pieces: [], findings: [] } } });
    expect(printInfo(p).needed).toBe(true);
    expect(twoBodies(p)).toMatch(/^지금 뽑을 것은 조각 2개\(몸체 뒤쪽, 몸체 앞쪽\)예요\./);
    expect(twoBodies(at("own"))).toBeNull();
  });
  it("단추가 옛 문서를 바로 열지 않는다", () => {
    expect(source("app/forge-tabs.tsx")).toMatch(/data-print-files onClick=\{\(\) => \(facts && hasPrinted\(project\) \? setFilesAt/);
  });
  it("옛 계획의 값은 맡길 때의 값이라고 말한다", () => {
    const html = (w: string) => renderToStaticMarkup(createElement(HousingView as any, { project: at(w) }));
    expect(html("own")).toMatch(/맡기면 [\d,]+원/); expect(html("service")).not.toContain("맡기면 ");
  });
});

describe("고칠 곳", () => {
  const some = { list: [{ id: "a" }], taped: [] } as unknown as DesignFixes;
  it("시작한 뒤에만 남은 것을 보인다", () => {
    expect(leftFixes(at("own"), some)).toBe(true); expect(leftFixes(at("own", "brainstorm"), some)).toBe(false);
    expect(leftFixes(at("own"), { list: [], taped: [] } as never)).toBe(false);
  });
  it("고칠 것이 없으면 시작할 때 묻지 않는다", () => { expect(severeFixes({ list: [], taped: [] } as never)).toEqual([]); });
  it("시작 단추는 심한 것이 있으면 먼저 창을 연다. 막지는 않는다", () => {
    const s = source("app/project-workspace.tsx"); expect(s).toContain("severeFixes("); expect(s).toContain("<StartAsk ");
  });
});

describe("필라멘트", () => {
  it("봉투 글을 통째로 적어도 나눠 알아듣는다", () => {
    expect(readLabel("Generic PLA black")).toEqual({ material: "PLA", colorName: "black", brand: "Generic", diameterMm: null });
    expect(readLabel("eSUN PETG 투명 1.75mm")).toMatchObject({ material: "PETG", brand: "eSUN", diameterMm: 1.75 });
    expect(splitDraft({ material: "Generic PLA black", colorName: "", brand: "", diameterMm: "1.75" })).toMatchObject({ material: "PLA", colorName: "black", brand: "Generic" });
    expect(splitDraft({ material: "PLA", colorName: "흰색", brand: "", diameterMm: "1.75" })).toEqual({ material: "PLA", colorName: "흰색", brand: "", diameterMm: "1.75" });
  });
  it("검정 조각은 면을 밝히고 모서리를 밝은 선으로 그린다", () => {
    const dark = pieceTone("#26282b"), light = pieceTone("#e8e4da");
    expect(dark.fill).not.toBe("#26282b"); expect(dark.line).toBe("#dfe9e6"); expect(light.fill).toBe("#e8e4da");
  });
  it("조각의 차례는 색을 골라도 그대로이고 STL이 늘 있다", () => {
    const row = (id: string, name: string, title: string | null) => ({ piece: { id, name, count: 1, minutes: [50, 90], grams: [8, 13], file: true }, group: { key: title ?? "none", title: title ?? "색 미정", hex: "#26282b", clear: false, filament: title ? { id: title } : null } });
    const html = (rows: unknown[]) => renderToStaticMarkup(createElement(Pieces as any, { project: { id: "p" }, rows, blocked: false, busy: false, choices: [{ id: "k", title: "black PLA" }], onPick: noop }));
    const order = (h: string) => [...h.matchAll(/<li><.*?<b>(.*?)<\/b>/g)].map((m) => m[1]);
    const before = html([row("a", "뒤", null), row("b", "앞", null)]), after = html([row("a", "뒤", "k"), row("b", "앞", null)]);
    expect(order(before)).toEqual(["뒤", "앞"]); expect(order(after)).toEqual(["뒤", "앞"]); expect(after.match(/↓ STL/g)).toHaveLength(2);
    // 카드는 색 묶음이 아니라 설계의 조각 차례로 줄을 세운다
    expect(source("app/filament/filament-card.tsx")).toMatch(/data-files[\s\S]*조각 · STL<\/b>\{pieces\}/);
  });
});

describe("빈 탭", () => {
  it("짧은 한 줄과 갈 곳 하나", () => {
    const p = at("own", "brainstorm");
    for (const tab of ["prepare", "build", "try"] as const) expect(emptyNext(p, tab)).toMatchObject({ to: "imagine" });
    for (const html of [prepare(p), renderToStaticMarkup(createElement(BuildSurface as any, { project: p, started: false, busy: false, onTab: noop })), renderToStaticMarkup(createElement(TrySurface as any, { project: p, started: false, onTab: noop, onProject: noop }))])
      expect(html).toContain("상상하기로");
  });
});

describe("내 차례", () => {
  it("조각이 있는 프로젝트에서도 3D 자리에 부름의 표시가 있다", () => { expect(source("app/forge-tabs.tsx")).toContain('data-call="mockup"'); expect(source("app/forge-tabs.tsx")).not.toContain('data-call="mockup-body"'); });
});
