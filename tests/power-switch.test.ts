import { describe, expect, it } from "vitest";
import { answerCard, boardOf } from "../apps/web/lib/board";
import { deriveBuildGuide } from "../apps/web/lib/build-guide";
import { primaryFor } from "../apps/web/lib/forge-tabs";
import { batteryLines, ensurePowerCard, isPowerSwitch, powerBrief, powerOrder, powerState, powerTodo, powerUndecided, switchRating } from "../apps/web/lib/power-switch";
import type { LocalProject } from "../apps/web/lib/project-types";
import { workflowFor } from "../apps/web/lib/workflow";
import { bandProject } from "./build-guide-fixtures";

// 전지를 쓰는 물건은 어떻게 끌지를 사람이 정한다. 서버가 회로를 보고 정해지지 않은 것을 찾는다.
type Part = [ref: string, type: string, name: string, catalogId?: string];
const BOARD: Part = ["U1", "board", "XIAO ESP32S3", "xiao-esp32s3"], CELL: Part = ["BT1", "power", "리튬폴리머 1셀 전지", "lipo-1s-jstph"], CHG: Part = ["CHG1", "power", "TP4056 충전 모듈", "tp4056-protected"], SW: Part = ["SW1", "input", "슬라이드 스위치", "slide-switch-spdt"];
function made(parts: Part[], nets: Array<[name: string, ...members: string[]]>, more: Record<string, unknown> = {}): LocalProject {
  const p = bandProject(), b = p.build!.blueprint;
  b.components = parts.map(([ref, type, valueOrModel, catalogId]) => ({ ...b.components[0], ref, type, valueOrModel, catalogId })) as typeof b.components;
  b.nets = [...nets.map(([name, ...members]) => ({ name, kind: "power", members })), { name: "GND", kind: "ground", members: parts.map(([ref]) => `${ref}.GND`) }] as typeof b.nets;
  p.power = undefined; p.known = []; p.board = undefined;
  return Object.assign(p, more);
}
const bare = (more = {}) => made([BOARD, CELL], [["BAT+", "BT1.+", "U1.BAT+"]], more);

describe("전지에서 보드로 가는 길에 스위치가 있는가", () => {
  const state = (parts: Part[], ...nets: Array<[string, ...string[]]>) => powerState(made(parts, nets)).state;
  it("바로 이었으면 묻고, 가운데 스위치가 있으면 묻지 않는다", () => {
    expect(powerState(bare()).state).toBe("ask");
    expect(state([BOARD, CELL, SW], ["BAT+", "BT1.+", "SW1.COM"], ["SYS", "SW1.1", "U1.BAT+"])).toBe("switched");
    expect(state([BOARD, CELL, CHG], ["BAT+", "BT1.+", "CHG1.B+"], ["OUT", "CHG1.OUT+", "U1.5V"]), "충전 모듈은 스위치가 아니다").toBe("ask");
  });
  it("회로에 있어도 다른 데 물린 스위치나 누르는 버튼은 전원 스위치가 아니다", () => {
    expect(state([BOARD, CELL, SW], ["BAT+", "BT1.+", "U1.BAT+"], ["MODE", "SW1.COM", "U1.D1"])).toBe("ask");
    expect(isPowerSwitch({ ref: "B", type: "input", valueOrModel: "택트 스위치", catalogId: "tact-switch-12mm" } as never)).toBe(false);
  });
  it("충전 모듈 뒤의 스위치는 꺼 둔 채로 충전되고, 전지 바로 뒤의 스위치는 아니다", () => {
    const after = made([BOARD, CELL, CHG, SW], [["BAT+", "BT1.+", "CHG1.B+"], ["OUT", "CHG1.OUT+", "SW1.COM"], ["SYS", "SW1.1", "U1.5V"]]);
    expect(batteryLines(after)[0]).toMatchObject({ switchRef: "SW1", chargesWhenOff: true });
    const before = made([BOARD, CELL, SW], [["BAT+", "BT1.+", "SW1.COM"], ["SYS", "SW1.1", "U1.BAT+"]]);
    expect(batteryLines(before)[0]).toMatchObject({ switchRef: "SW1", chargesWhenOff: false });
  });
  it("승압 모듈의 켜기 핀을 끊는 스위치도 전원 스위치다", () => {
    expect(state([BOARD, CELL, SW, ["PS1", "power", "5V 승압 모듈"]], ["BAT+", "BT1.+", "PS1.VIN"], ["EN", "PS1.EN", "SW1.COM"], ["5V", "PS1.VOUT", "U1.5V"])).toBe("switched");
  });
  it("물을 까닭이 없는 전지: USB 전원, 시계 전지, 보조 배터리", () => {
    expect(state([BOARD])).toBe("none");
    expect(state([BOARD, ["RTC1", "sensor", "DS3231 시계 모듈"], ["BT2", "power", "CR2032 전지"]], ["VBAT", "BT2.+", "RTC1.VBAT"], ["3V3", "U1.3V3", "RTC1.VCC"])).toBe("none");
    expect(state([BOARD, ["PB1", "power", "보조 배터리"]], ["5V", "PB1.5V", "U1.5V"])).toBe("none");
  });
});

describe("사람에게 한 번 묻고, 답을 남긴다", () => {
  const asked = () => { const p = bare(); expect(ensurePowerCard(p)).toBe(true); return p; };
  const card = (p: LocalProject) => boardOf(p).cards.filter((c) => c.id === "power-switch");
  it("고를 것 셋과 저마다의 결과를 보인다. 여러 번 저장해도 한 장이다", () => {
    const p = asked(); expect(ensurePowerCard(p)).toBe(false); expect(card(p)).toHaveLength(1);
    expect(card(p)[0]).toMatchObject({ turn: "person", ask: expect.stringContaining("계속 켜져 있어요") });
    const prompt = card(p)[0].prompt as { options: Array<{ label: string; effect?: string }> };
    expect(prompt.options.map((o) => o.label)).toEqual(["스위치 달기", "커넥터로 빼기", "스위치 없이 자동 잠자기"]); expect(prompt.options.every((o) => o.effect)).toBe(true);
    expect(powerUndecided(p)).toBe(true); expect(powerBrief(p)).toMatchObject({ state: "ask" });
  });
  for (const choice of ["switch", "connector", "sleep"]) it(`${choice}: 답은 정한 것에 남고, 카드를 지우거나 회로를 다시 내도 다시 묻지 않는다`, () => {
    const p = asked(); p.board = answerCard(boardOf(p), "power-switch", { choice });
    expect(ensurePowerCard(p)).toBe(true); expect(ensurePowerCard(p), "두 번 적지 않는다").toBe(false);
    expect(p.known!.filter((k) => k.topic === "전원 스위치")).toHaveLength(1);
    p.board = undefined; expect(powerUndecided(p)).toBe(false); expect(ensurePowerCard(p)).toBe(false); expect(card(p)).toHaveLength(0);
    expect(powerTodo(p).length).toBeGreaterThan(0);
  });
  it("회로에 스위치가 들어오면 카드가 스스로 닫힌다. 대화에서 이미 정했으면 열지 않는다", () => {
    const p = asked(); Object.assign(p.build!.blueprint, made([BOARD, CELL, SW], [["BAT+", "BT1.+", "SW1.COM"], ["SYS", "SW1.1", "U1.BAT+"]]).build!.blueprint);
    expect(ensurePowerCard(p)).toBe(true); expect(card(p)[0].turn).toBe("done");
    const said = bare({ known: [{ id: "k", kind: "decided", topic: "전원 스위치", text: "스위치 없이 간다", via: "chat", at: "2026-01-01T00:00:00Z" }] });
    expect(ensurePowerCard(said)).toBe(false); expect(powerUndecided(said)).toBe(false);
  });
  it("정하기 전에는 빌드 시작이 잠긴다", () => {
    const p = asked(); p.workflow = { ...workflowFor(p), phase: "imagine" };
    const now = primaryFor(p, "imagine"); if (now?.act === "start") expect(now).toMatchObject({ disabled: true });
    expect(powerUndecided(p)).toBe(true);
  });
  it("이미 조립하고 있는 프로젝트도 잡고, 되풀이해 만들 대수를 알려 준다", () => {
    const p = bare(), b = p.build!.blueprint; p.workflow = { ...workflowFor(p), phase: "workshop" };
    b.units = [{ id: "pod", name: "포드", role: "", boardRef: "U1", board: "XIAO ESP32S3", platform: "arduino", count: 4, instances: [], refs: ["U1", "BT1"], behavior: "", libraries: [] }] as unknown as typeof b.units;
    ensurePowerCard(p); expect(card(p)[0].ask).toContain("포드 4대");
    p.board = answerCard(boardOf(p), "power-switch", { choice: "switch" }); ensurePowerCard(p);
    const order = powerOrder(p);
    expect(order).toContain("propose_design_change"); expect(order).toMatch(/\+선/); expect(order).toContain("포드");
  });
  it("스위치를 달기로 했으면 부품·회로·조립 순서·구멍이 할 일로 나오고, 달고 나면 회로 일은 없어진다", () => {
    const p = asked(); p.board = answerCard(boardOf(p), "power-switch", { choice: "switch" }); ensurePowerCard(p);
    expect(powerTodo(p).join("\n")).toMatch(/−선은 그대로[\s\S]*한꺼번에 자르지 않는다/);
    const after = made([BOARD, CELL, SW], [["BAT+", "BT1.+", "SW1.COM"], ["SYS", "SW1.1", "U1.BAT+"]], { known: p.known });
    expect(powerTodo(after).join("\n")).not.toContain("부품과 회로");
  });
});

describe("조립 안내에 붙는 말", () => {
  const words = (p: LocalProject) => deriveBuildGuide(p).steps.flatMap((s) => s.safety.map((x) => x.line)).join("\n");
  it("전지 선은 한 가닥씩 자르고, 정하지 않았으면 먼저 고르라고 한다", () => {
    expect(words(bare())).toMatch(/한 가닥씩만 자르고/); expect(words(bare())).toContain("전원 끄는 법");
  });
  it("스위치가 있으면 끄고 잇고, 정격을 보인다. 모자라면 바꾸라고 한다", () => {
    const p = made([BOARD, CELL, SW], [["BAT+", "BT1.+", "SW1.COM"], ["SYS", "SW1.1", "U1.BAT+"]]);
    expect(words(p)).toMatch(/스위치는 끔에 두고 이어요\(스위치 정격 /); expect(words(p)).toContain("스위치를 켜 둬요");
    p.power = { result: { peakCurrentMa: 5000 } } as LocalProject["power"]; expect(switchRating(p, "SW1").over).toBe(true);
  });
  it("전지가 없으면 아무 말도 붙지 않는다", () => { expect(words(made([BOARD], []))).not.toMatch(/스위치|전지/); });
});
