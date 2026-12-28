import { describe, expect, it } from "vitest";
import { cartPlan } from "../apps/web/lib/cart-jobs";
import { isShopSource, shopOf } from "../apps/web/lib/cart-shops";
import { shopGroups } from "../apps/web/lib/forge-tabs";
import { workflowFor } from "../apps/web/lib/workflow";
import { comp, simple, start, useForge } from "./free-start";

// 해외 가게: 막지 않고 저장하고, 모르는 것은 검사하지 않았다고 말한다.
useForge();

describe("해외 가게", () => {
  const ali = "https://ko.aliexpress.com/item/1005001234567890.html";
  it("값이 없어도 아는 해외 가게의 상품은 살 곳이다. 설명서 쪽은 아니다", () => {
    expect(isShopSource({ url: ali })).toBe(true);
    expect(isShopSource({ url: "https://www.adafruit.com/product/4754" })).toBe(true);
    expect(isShopSource({ url: "https://learn.adafruit.com/bno085" })).toBe(false);
    expect(shopOf(ali)).toMatchObject({ name: "알리익스프레스", mode: "link", overseas: true });
    expect(shopOf("https://www.devicemart.co.kr/goods/view?no=1")!.overseas).toBeUndefined();
  });
  it("준비하기에 '해외'로, 그 나라 돈 그대로 보인다. 국내 상품이 있으면 그쪽이 먼저고, 국내에서만 산다고 했으면 보이지 않는다", async () => {
    const s = await start("해외 부품", simple("Arduino Nano", [comp("S1", "sensor", "희귀 센서")]));
    const said = await s.ok("record_part_source", { ref: "S1", url: "https://www.sparkfun.com/products/22857", title: "희귀 센서", price: "US$12.50" });
    expect(said).toContain("'해외'로 보여요");
    expect(said).toContain("확인하지 못했으니");
    const abroad = (p: any) => shopGroups(p).find((g) => g.lines.some((l) => l.name === "희귀 센서"))!;
    const g = abroad(await s.project());
    expect(g).toMatchObject({ name: "스파크펀", overseas: true, subtotalKRW: 0, unpriced: 1 });
    expect(g.lines[0]).toMatchObject({ found: true, unitKRW: null, priceText: "US$12.50" });
    expect(cartPlan(await s.project()).jobs.find((j) => j.shopName === "스파크펀")).toMatchObject({ overseas: true, mode: "link" });

    await s.edit((p) => { const w = workflowFor(p); w.profile = { ...w.profile, extras: { overseasOrder: "domestic_only" } }; p.workflow = w; });
    const only = abroad(await s.project());
    expect(only.overseas).toBeUndefined();
    expect(only.lines[0].found).toBe(false);
    expect(cartPlan(await s.project()).unlinked.map((u) => u.name)).toContain("희귀 센서");
    expect(await s.ok("record_part_source", { ref: "S1", url: ali, title: "희귀 센서" })).toContain("국내에서만 살게요");

    await s.edit((p) => { const w = workflowFor(p); w.profile = { ...w.profile, extras: { overseasOrder: "ok" } }; p.workflow = w; });
    await s.ok("record_part_source", { ref: "S1", url: "https://www.devicemart.co.kr/goods/view?no=77", title: "희귀 센서", price: "19,000원" });
    const both = abroad(await s.project());
    expect(both.id).toBe("devicemart");
    expect(both.lines[0]).toMatchObject({ unitKRW: 19000 });
    expect(both.lines[0].priceText).toBeUndefined();
  });
});
