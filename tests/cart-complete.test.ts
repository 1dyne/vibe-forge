import { describe, expect, it } from "vitest";
import { partsList, samePart, searchWord } from "../apps/web/lib/parts-list";
import { costLine, costText, shopGroups, unfoundNames } from "../apps/web/lib/forge-tabs";
import type { LocalProject } from "../apps/web/lib/project-types";

// 준비하기의 살 것: 검색어는 깨끗한 상품 낱말, 설계도에만 있는 것(어댑터·케이블·전선·기판·재료)도 빠지지 않는다.
describe("검색어", () => {
  it("괄호·쉼표 뒤·수량을 빼고, 값만 적힌 부품에는 종류를 붙인다", () => {
    expect(searchWord("WS2812B 60구/m, 24알")).toBe("WS2812B 60구/m");
    expect(searchWord("USB-C 전원 브레이크아웃 (CC 5.1kΩ 포함)")).toBe("USB-C 전원 브레이크아웃");
    expect(searchWord("74AHCT125 (DIP-14)")).toBe("74AHCT125");
    expect(searchWord("100nF", "C2")).toBe("세라믹 콘덴서 100nF");
    expect(searchWord("330Ω", "R1")).toBe("저항 330Ω");
    expect(searchWord("XIAO ESP32C3 2개")).toBe("XIAO ESP32C3");
  });
  it("회로의 이름과 설계도의 이름이 조금 달라도 같은 물건으로 잇는다", () => {
    expect(samePart("WS2812B LED 스트립 1m", "WS2812B 60구/m, 24알")).toBe(true);
    expect(samePart("74AHCT125", "74AHCT125 (DIP-14)")).toBe(true);
    expect(samePart("XIAO ESP32C3", "XIAO ESP32S3 Sense")).toBe(false);
    expect(samePart("저항 330Ω", "100nF")).toBe(false);
  });
});

const module_ = (part: string, price: number | null, fn = "쓰임") => ({ function: fn, part, why: "필요해요", connection: "선", whereToBuy: "국내 전자부품 쇼핑몰", searchKeyword: part, estPriceKRW: price, difficulty: "쉬움" });
const component = (ref: string, valueOrModel: string) => ({ ref, type: "module", valueOrModel, reason: "쓰임", quantity: 1 });
const project = {
  id: "p", name: "무드등", messages: [], updatedAt: "2026-12-25T00:00:00Z",
  buildPlan: { board: { model: "XIAO ESP32C3", catalogId: null }, modules: [module_("XIAO ESP32C3", 8000), module_("WS2812B LED 스트립 1m", 8000), module_("5V 2A USB 어댑터", 6000, "전원"), module_("USB-C 케이블 1m", 3000, "전원선"), module_("PP 시트 0.5mm A4", null, "갓")], fabrication: { needs3DPrint: false } },
  build: { blueprint: { components: [component("U1", "XIAO ESP32C3"), component("LED1", "WS2812B 60구/m, 24알"), component("C1", "100nF")], nets: [] }, checks: [] },
  workflow: { phase: "workshop", profile: { tools: [], ownedParts: [] }, purchases: {}, partSources: { U1: [{ url: "https://www.devicemart.co.kr/goods/view?no=1", title: "XIAO ESP32C3", price: "8,000원", checkedAt: "2026-12-25" }] } }
} as unknown as LocalProject;

describe("살 것 목록", () => {
  it("회로에 없는 설계도의 줄(어댑터·케이블·재료)도 들어 있고, 비슷한 이름의 줄에서 값과 검색어를 가져온다", () => {
    const rows = partsList(project).rows;
    expect(rows.map((r) => r.name)).toEqual(["XIAO ESP32C3", "WS2812B 60구/m, 24알", "100nF", "5V 2A USB 어댑터", "USB-C 케이블 1m", "PP 시트 0.5mm A4"]);
    expect(rows[1].unitKRW).toBe(8000);
    expect(rows[1].search).toBe("WS2812B LED 스트립 1m");
  });
  it("합계는 한 가지: 값을 아는 것의 합과 모르는 종 수. 확인한 상품이 없는 줄은 이름으로 알려 준다", () => {
    const text = costText(costLine(project)!);
    expect(text).toEqual({ main: "25,000원+", sub: "값 모름 2종" });
    const groups = shopGroups(project);
    expect(groups.flatMap((g) => g.lines).find((l) => l.name === "100nF")!.search).toBe("세라믹 콘덴서 100nF");
    expect(unfoundNames(groups)).toEqual(["WS2812B 60구/m, 24알", "100nF", "5V 2A USB 어댑터", "USB-C 케이블 1m", "PP 시트 0.5mm A4"]);
  });
});
