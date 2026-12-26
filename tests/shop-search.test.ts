import { describe, expect, it } from "vitest";
import { shopSearch, sourceKind } from "../apps/web/lib/cart-shops";

describe("상품을 못 찾았을 때: 가게에서 찾기", () => {
  it("설계도가 적은 가게의 검색 쪽을 만든다(맨 앞의 가게)", () => {
    const d = shopSearch("디바이스마트 또는 쿠팡", "MG90S");
    expect(d.label).toBe("디바이스마트에서 찾기");
    expect(d.url).toBe("https://www.devicemart.co.kr/goods/search?keyword_log_flag=Y&search_text=MG90S");
    expect(shopSearch("메카솔루션", "브레드보드 400").url).toBe(`https://mechasolution.com/goods/goods_search.php?keyword=${encodeURIComponent("브레드보드 400")}`);
    expect(shopSearch("쿠팡", "USB-C 케이블").label).toBe("쿠팡에서 찾기");
  });
  it("모르는 가게면 네이버 쇼핑으로 간다", () => {
    const n = shopSearch("동네 문구점", "양면테이프");
    expect(n.label).toBe("네이버에서 찾기");
    expect(n.url).toContain("search.shopping.naver.com");
    expect(shopSearch("", "가위").shop).toBe("naver");
  });
  it("검색 쪽은 상품 주소가 아니다: 살 곳으로 저장되지 않는다", () => {
    for (const where of ["디바이스마트", "메카솔루션", "엘레파츠", "쿠팡", ""]) expect(sourceKind(shopSearch(where, "MG90S").url, "3,000원")).not.toBe("shop");
  });
});
