// 살 곳은 가게의 상품 주소만: 설명서·검색 결과 쪽은 받지 않는다. 보드에 이미 있는 기능은 사지 않는다.
import { describe, expect, it } from "vitest";
import { SHOP_SEARCH_DOMAINS, isShopSource, shopOf, sourceKind } from "../apps/web/lib/cart-shops";
import { builtInDuplicates, builtInOf, evaluateRules } from "../apps/web/lib/parts/rules";
import { findCard } from "../apps/web/lib/parts/catalog";
import { sourcingLines } from "../apps/web/lib/sourcing";
import type { LocalProject } from "../apps/web/lib/project-types";

describe("살 곳 가리기", () => {
  it("아는 가게의 주소는 살 곳이다. 아이씨뱅큐·메카솔루션·쿠팡도 안다", () => {
    for (const url of ["https://www.devicemart.co.kr/goods/view?no=15098316", "https://www.eleparts.co.kr/goods/view?no=1", "https://www.icbanq.com/P014871234", "https://mechasolution.com/shop/goods/goods_view.php?goodsno=1", "https://smartstore.naver.com/some/products/123", "https://www.coupang.com/vp/products/1"]) expect(sourceKind(url), url).toBe("shop");
    expect(shopOf("https://www.icbanq.com/P1")?.name).toBe("아이씨뱅큐");
    expect(SHOP_SEARCH_DOMAINS).toEqual(expect.arrayContaining(["devicemart.co.kr", "eleparts.co.kr", "icbanq.com", "smartstore.naver.com"]));
  });
  it("설명서·위키·데이터시트·검색 결과 쪽은 살 곳이 아니다 (바깥 사람이 받은 docs.m5stack.com 링크)", () => {
    expect(sourceKind("https://docs.m5stack.com/en/core/AtomS3%20Lite", "9,900원")).toBe("doc");
    expect(sourceKind("https://wiki.seeedstudio.com/xiao_esp32s3_getting_started/")).toBe("doc");
    expect(sourceKind("https://www.espressif.com/sites/default/files/documentation/esp32_datasheet_en.pdf")).toBe("doc");
    expect(sourceKind("https://github.com/Seeed-Studio/wiki-documents")).toBe("doc");
    expect(sourceKind("https://search.shopping.naver.com/search/all?query=ws2812b")).toBe("search");
    expect(sourceKind("https://www.devicemart.co.kr/goods/search?keyword=ws2812")).toBe("search");
  });
  it("모르는 가게는 값이 보일 때만 살 곳이다", () => {
    expect(sourceKind("https://shop.example.kr/item/12")).toBe("unknown");
    expect(sourceKind("https://shop.example.kr/item/12", "3,900원")).toBe("shop");
    expect(isShopSource({ url: "https://www.devicemart.co.kr/goods/view?no=1", price: null })).toBe(true);
    expect(isShopSource({ url: "https://www.devicemart.co.kr/goods/view?no=1", price: null, doc: true })).toBe(false);
    expect(isShopSource({ url: "https://docs.m5stack.com/en/core/x", price: null })).toBe(false);
  });
});

describe("보드에 이미 있는 기능", () => {
  const board = { ref: "U1", type: "controller", valueOrModel: "XIAO ESP32S3 Sense", reason: "두뇌", catalogId: "xiao-esp32s3-sense" };
  const cam = { ref: "CAM1", type: "sensor", valueOrModel: "OV2640 카메라 모듈", reason: "하늘을 찍어요" };
  const led = { ref: "LED1", type: "led", valueOrModel: "WS2812B LED 링 12구", reason: "빛을 내요" };
  it("카드에서 읽는다: XIAO ESP32S3 Sense에는 카메라와 마이크가 있다", () => {
    expect(builtInOf(findCard("xiao-esp32s3-sense"))).toEqual(expect.arrayContaining(["camera", "mic"]));
    expect(builtInOf(findCard("arduino-uno-r3"))).toEqual([]);
  });
  it("카메라가 달린 보드에 카메라 모듈을 또 넣으면 알리고, 살 것에서 뺀다. 다른 부품은 그대로다", () => {
    const dup = builtInDuplicates([board, cam, led]);
    expect([...dup.keys()]).toEqual(["CAM1"]);
    expect(dup.get("CAM1")!.message).toContain("카메라가 이미 들어 있어요");
    expect(evaluateRules([board, cam, led], [], 5).filter((f) => f.ruleId === "BUILTIN_DUPLICATE").map((f) => f.affectedRefs)).toEqual([["CAM1"]]);
    const project = { workflow: { circuitApprovedAt: "2026-12-01T00:00:00Z", purchases: {} }, build: { blueprint: { components: [board, cam, led], nets: [], supplyVoltage: 5 }, checks: [] } } as unknown as LocalProject;
    const lines = sourcingLines(project);
    expect(lines.find((l) => l.ref === "CAM1")).toMatchObject({ verdict: "owned", buy: 0 });
    expect(lines.find((l) => l.ref === "LED1")!.buy).toBe(1);
  });
  it("일부러 하나 더 쓰는 것은 그대로 둔다", () => {
    expect(builtInDuplicates([board, { ...cam, reason: "보드 것 말고 창밖을 보는 둘째 카메라예요" }]).size).toBe(0);
  });
});
