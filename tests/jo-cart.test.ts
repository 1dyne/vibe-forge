import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { analyzeAndStart } from "./build-gate";
// mcp-tools를 먼저 불러야 tool-kit의 공용 함수가 채워진다.
import { callTool } from "../apps/web/lib/mcp-tools";
import { GET as cartGet, POST as cartPost } from "../apps/web/app/api/projects/[id]/cart/route";
import { cartPlan, jobForExtension, partKey, type CartPlan } from "../apps/web/lib/cart-jobs";
import { canAutoCart, isKnownShopUrl, shopOf } from "../apps/web/lib/cart-shops";
import { getProject } from "../apps/web/lib/local-project-store";
import { userSessionValue } from "../apps/web/lib/session";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { classifyNotice, deadPage, pickOption } from "../extensions/jo-cart/src/adapters/naver";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-cart-test-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-cart-tools-0123456789");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

const ORIGIN = "http://localhost:3000";
const plan = { projectName: "센서 팟", oneLiner: "몸에 차는 센서", reply: "좋아요", slotUpdates: [], tasks: [] };
const data = <T>(r: { structuredContent?: Record<string, unknown> }) => r.structuredContent as T;
const mod = (part: string, qty: number) => ({ function: `${part} 자리`, part, qty, why: "필요해요", connection: "브레드보드", whereToBuy: "네이버", searchKeyword: part, estPriceKRW: 1000, difficulty: "쉬움" });
const buildPlan = {
  track: "hardware", summary: "몸에 차는 센서 팟", board: { choice: "esp32", model: "XIAO ESP32C3", why: "작아요", alternatives: "없음" }, connection: { method: "breadboard", why: "납땜 없이 시작" },
  modules: [mod("XIAO ESP32C3", 1), mod("MPU6050 가속도 센서", 2), mod("점퍼선 암-암", 20), mod("리튬 배터리 500mAh", 1)],
  structure: [{ name: "센서부", role: "움직임 읽기", connectsTo: "I2C" }], stages: [{ title: "읽기", goal: "센서 값 읽기", learn: "I2C", practice: "예제", doneWhen: "값이 보임", parts: ["XIAO"] }],
  prerequisites: [{ skill: "업로드", why: "처음", practice: "Blink", timeEstimate: "30분" }], cost: { options: [], marginNote: "" }, fabrication: { needs3DPrint: false, plan: "밴드" }, risks: []
};

/** 설계도에 부품 네 줄이 있고, 달그락이 상품 링크를 찾아 둔 프로젝트 */
async function seeded(name: string) {
  const { user, token } = await createUser(name, false);
  const context = { user, dashboardUrl: "https://forge.example/" };
  const vault = vaultFor(token, user.id);
  const id = await withVault(vault, async () => {
    const id = data<{ id: string }>(await callTool("create_project", { idea: "몸에 차는 센서 팟", plan }, context)).id;
    await analyzeAndStart(token, id, (tool, args) => callTool(tool, args, context));
    const saved = await callTool("set_build_plan", { projectId: id, plan: buildPlan }, context);
    expect(saved.isError, saved.content[0]?.text).toBeFalsy();
    const source = (ref: string, url: string, title: string, extra: object = {}) => callTool("record_part_source", { projectId: id, ref, url, title, ...extra }, context);
    expect((await source("보드", "https://smartstore.naver.com/makerstore/products/111", "XIAO ESP32C3 개발보드", { price: "8,900원", options: ["핀헤더 포함"] })).isError).toBeFalsy();
    await source("센서", "https://smartstore.naver.com/othershop/products/222", "MPU6050 가속도 센서 모듈");
    await source("센서", "https://www.devicemart.co.kr/goods/view?no=333", "MPU6050 가속도 센서 GY-521");
    await source("선", "https://www.devicemart.co.kr/goods/view?no=444", "점퍼선 암-암 40가닥", { packQty: 40 });
    return id;
  });
  const headers = { "content-type": "application/json", origin: ORIGIN, cookie: "dalgeurak_session=" + userSessionValue(token) };
  const post = async (body: object) => { const res = await cartPost(new NextRequest(`${ORIGIN}/api/projects/${id}/cart`, { method: "POST", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) }); return { status: res.status, body: await res.json() as { plan?: CartPlan; error?: string } }; };
  const get = async () => { const res = await cartGet(new NextRequest(`${ORIGIN}/api/projects/${id}/cart`, { headers }), { params: Promise.resolve({ id }) }); return (await res.json() as { plan: CartPlan }).plan; };
  return { id, context, vault, post, get };
}

describe("가게 알아보기", () => {
  it("네이버 스마트스토어·브랜드스토어의 상품 주소만 조가 담는다", () => {
    expect(shopOf("https://smartstore.naver.com/makerstore/products/123456")).toMatchObject({ shop: "naver", mode: "cart", seller: "makerstore" });
    expect(shopOf("https://brand.naver.com/acme/products/9")).toMatchObject({ shop: "naver", mode: "cart" });
    expect(canAutoCart("https://m.smartstore.naver.com/makerstore/products/1?NaPm=x")).toBe(true);
    // 가게 첫 화면, http, 가격 비교, 다른 가게는 링크만
    expect(shopOf("https://smartstore.naver.com/makerstore")).toMatchObject({ shop: "naver", mode: "link" });
    expect(canAutoCart("http://smartstore.naver.com/makerstore/products/1")).toBe(false);
    expect(shopOf("https://search.shopping.naver.com/catalog/1")).toMatchObject({ shop: "other", mode: "link" });
    expect(shopOf("https://www.devicemart.co.kr/goods/view?no=1")).toMatchObject({ shop: "devicemart", mode: "link", name: "디바이스마트" });
    expect(shopOf("https://www.eleparts.co.kr/goods/view?no=1")).toMatchObject({ shop: "eleparts", mode: "link" });
    // 가게 이름을 흉내 낸 주소와 http(s)가 아닌 주소
    expect(shopOf("https://smartstore.naver.com.evil.example/a/products/1")).toMatchObject({ shop: "other" });
    expect(shopOf("javascript:alert(1)")).toBeNull();
    // 확장 프로그램이 열어도 되는 주소: 아는 가게의 https 주소만
    expect(isKnownShopUrl("https://smartstore.naver.com/makerstore/products/123456")).toBe(true);
    expect(isKnownShopUrl("https://www.devicemart.co.kr/goods/view?no=1")).toBe(true);
    for (const bad of ["http://smartstore.naver.com/makerstore/products/1", "https://evil.example/x", "https://smartstore.naver.com.evil.example/a/products/1", "https://search.shopping.naver.com/catalog/1", "javascript:alert(1)", "data:text/html,x", "그냥 글"]) expect(isKnownShopUrl(bad), bad).toBe(false);
    // 화면이 확장 프로그램에 보내는 목록에서도 모르는 주소는 빠진다
    const mixed = { id: "naver:cart", projectId: "p", shop: "naver" as const, shopName: "네이버", mode: "cart" as const, items: ["https://smartstore.naver.com/a/products/1", "https://evil.example/x", "http://smartstore.naver.com/a/products/2"].map((url, i) => ({ key: `k${i}`, name: `부품${i}`, refs: [], url, title: "", qty: 1, options: [], use: "", price: null, checkedAt: null })) };
    expect(jobForExtension(mixed).items.map((i) => i.url)).toEqual(["https://smartstore.naver.com/a/products/1"]);
    expect(shopOf("그냥 글")).toBeNull();
  });
});

describe("네이버 어댑터의 판단 (페이지 없이)", () => {
  it("담기를 누른 뒤 새로 보인 글에서 결과를 읽는다", () => {
    expect(classifyNotice(["장바구니에 상품이 담겼습니다.", "장바구니 바로가기"])).toEqual({ outcome: "added" });
    expect(classifyNotice(["장바구니에 담았습니다. 장바구니로 이동하시겠습니까?"])).toEqual({ outcome: "added" });
    expect(classifyNotice(["옵션을 선택해 주세요."])).toEqual({ outcome: "needs_option" });
    expect(classifyNotice(["필수 옵션을 선택하세요"])).toEqual({ outcome: "needs_option" });
    expect(classifyNotice(["선택하신 상품은 품절입니다."])).toEqual({ outcome: "sold_out" });
    expect(classifyNotice(["재고가 부족합니다."])).toEqual({ outcome: "sold_out" });
    expect(classifyNotice(["로그인이 필요합니다."])).toEqual({ wall: "login" });
    expect(classifyNotice(["자동입력 방지 문자를 입력해 주세요"])).toEqual({ wall: "captcha" });
    expect(classifyNotice(["최대 구매 수량은 2개입니다."])).toMatchObject({ outcome: "failed", reason: "최대 구매 수량은 2개입니다." });
    // 모르는 글이면 추측하지 않는다. 늦게 뜬 긴 후기 글의 '품절'에도 속지 않는다
    expect(classifyNotice(["배송비 3,000원"])).toBeNull();
    expect(classifyNotice(["지난번에는 품절이라 못 샀는데 이번에는 재입고돼서 바로 샀어요. 배송도 빠르고 포장도 꼼꼼해서 다음에도 여기서 살 생각입니다. 추천합니다."])).toBeNull();
    expect(classifyNotice([])).toBeNull();
  });
  it("옵션은 정확히 맞거나 하나뿐일 때만 고른다", () => {
    const labels = ["3.3V", "5V (+500원)", "12V (품절)"];
    expect(pickOption(labels, "3.3V")).toBe(0);
    expect(pickOption(labels, "5v")).toBe(1);
    expect(pickOption(labels, "12V")).toBe(2);
    expect(pickOption(labels, "9V")).toBe(-1);
    // 여러 개에 걸리면 사람이 고른다
    expect(pickOption(["빨강 S", "빨강 M"], "빨강")).toBe(-1);
    expect(pickOption(["빨강", "빨강 M"], "빨강")).toBe(0);
    expect(pickOption(labels, " ")).toBe(-1);
  });
  it("담기 단추가 없을 때: 없어진 상품과 품절을 가린다", () => {
    expect(deadPage(["현재 판매중인 상품이 아닙니다."])).toMatchObject({ outcome: "failed" });
    expect(deadPage(["이 상품은 현재 구매하실 수 없는 상품입니다."])).toEqual({ outcome: "sold_out" });
    expect(deadPage(["일시품절"])).toEqual({ outcome: "sold_out" });
    expect(deadPage(["상품 정보"])).toBeNull();
  });
});

describe("가게별 담을 목록", () => {
  it("찾아 둔 링크를 가게별로 묶고, 옵션·수량·채우는 부품을 싣는다", async () => {
    const s = await seeded("장바구니 쓰는 사람");
    await withVault(s.vault, async () => {
      const made = cartPlan((await getProject(s.id))!);
      expect(made.summary).toMatchObject({ parts: 4, linked: 3, added: 0, shops: 2 });
      // 조가 담을 수 있는 가게가 앞에 온다. 센서는 두 가게에 있지만 조가 담을 수 있는 네이버를 고른다
      expect(made.jobs.map((j) => [j.shop, j.mode, j.items.length])).toEqual([["naver", "cart", 2], ["devicemart", "link", 1]]);
      const [naver, devicemart] = made.jobs;
      expect(naver.items[0]).toMatchObject({ key: partKey("XIAO ESP32C3"), name: "XIAO ESP32C3", qty: 1, options: ["핀헤더 포함"], seller: "makerstore", price: "8,900원", url: "https://smartstore.naver.com/makerstore/products/111" });
      expect(naver.items[1]).toMatchObject({ name: "MPU6050 가속도 센서", qty: 2, seller: "othershop" });
      // 40가닥 묶음 하나면 20가닥을 채운다
      expect(devicemart.items[0]).toMatchObject({ name: "점퍼선 암-암", qty: 1 });
      expect(made.unlinked).toEqual([{ key: partKey("리튬 배터리 500mAh"), name: "리튬 배터리 500mAh", qty: 1, search: "리튬 배터리 500mAh", estKRW: expect.anything(), find: expect.objectContaining({ label: expect.stringMatching(/에서 찾기$/), url: expect.stringContaining(encodeURIComponent("리튬 배터리 500mAh")) }) }]);
      // 확장 프로그램에는 화면용 값(가격, 결과)을 보내지 않는다
      expect(Object.keys(jobForExtension(naver).items[0]).sort()).toEqual(["key", "name", "options", "qty", "refs", "seller", "title", "url"]);

      const read = await callTool("get_cart_plan", { projectId: s.id }, s.context);
      expect(read.isError).toBeFalsy();
      expect(read.content[0].text).toContain("리튬 배터리 500mAh");
    });
  });

  it("조가 담은 결과를 적고, 사람이 바꿔 담은 상품은 달그락이 다시 견준다", async () => {
    const s = await seeded("상품 바꾸는 사람");
    const key = partKey("MPU6050 가속도 센서");
    const boardKey = partKey("XIAO ESP32C3");
    // 결과 적기
    const saved = await s.post({ action: "results", results: [{ key: boardKey, url: "https://smartstore.naver.com/makerstore/products/111", outcome: "added" }, { key, url: "https://smartstore.naver.com/othershop/products/222", outcome: "sold_out" }] });
    expect(saved.status).toBe(200);
    expect(saved.body.plan!.summary.added).toBe(1);
    expect(saved.body.plan!.jobs[0].items.map((i) => i.result?.outcome)).toEqual(["added", "sold_out"]);

    // 품절이라 다른 상품을 담았다
    expect((await s.post({ action: "swap", key, url: "ftp://x" })).status).toBe(409);
    expect((await s.post({ action: "swap", key: "n:없는부품", url: "https://smartstore.naver.com/a/products/1" })).status).toBe(409);
    const swapped = await s.post({ action: "swap", key, url: "https://smartstore.naver.com/thirdshop/products/999", title: "GY-521 MPU6050" });
    expect(swapped.status).toBe(200);
    const item = swapped.body.plan!.jobs[0].items.find((i) => i.key === key)!;
    expect(item).toMatchObject({ url: "https://smartstore.naver.com/thirdshop/products/999", seller: "thirdshop" });
    expect(item.swap?.recheck?.reasons[0].code).toBe("parts_changed");
    // 옛 상품의 '품절' 결과는 새 상품에 따라붙지 않는다
    expect(item.result).toBeUndefined();
    expect(swapped.body.plan!.pendingSwaps).toHaveLength(1);
    const swapId = swapped.body.plan!.pendingSwaps[0].id;

    await withVault(s.vault, async () => {
      // 달그락은 get_project에서 다시 견줄 것을 본다
      const state = data<{ cartSwaps: Array<{ swapId: string; name: string }> }>(await callTool("get_project", { projectId: s.id }, s.context));
      expect(state.cartSwaps).toEqual([expect.objectContaining({ swapId, name: "MPU6050 가속도 센서" })]);
      expect((await callTool("review_part_swap", { projectId: s.id, swapId: "nope", fits: "yes", note: "같아요" }, s.context)).isError).toBe(true);
      const reviewed = await callTool("review_part_swap", { projectId: s.id, swapId, fits: "yes", note: "3.3V 동작, 핀 간격이 같아요" }, s.context);
      expect(reviewed.isError).toBeFalsy();
    });
    const after = await s.get();
    expect(after.pendingSwaps).toEqual([]);
    const kept = after.jobs[0].items.find((i) => i.key === key)!;
    expect(kept.url).toBe("https://smartstore.naver.com/thirdshop/products/999");
    expect(kept.swap).toMatchObject({ verdict: { fits: "yes" } });
    expect(kept.swap?.recheck).toBeUndefined();
  });

  it("달그락이 안 맞는다고 하면 원래 상품으로 돌아가고, 사람이 되돌릴 수도 있다", async () => {
    const s = await seeded("안 맞는 상품을 담은 사람");
    const key = partKey("XIAO ESP32C3");
    const swapped = await s.post({ action: "swap", key, url: "https://smartstore.naver.com/x/products/5" });
    const swapId = swapped.body.plan!.pendingSwaps[0].id;
    await withVault(s.vault, async () => { expect((await callTool("review_part_swap", { projectId: s.id, swapId, fits: "no", note: "5V 전용이라 3.3V 회로에 못 써요" }, s.context)).isError).toBeFalsy(); });
    expect((await s.get()).jobs[0].items.find((i) => i.key === key)!.url).toBe("https://smartstore.naver.com/makerstore/products/111");

    const again = await s.post({ action: "swap", key, url: "https://smartstore.naver.com/y/products/6" });
    const undone = await s.post({ action: "swap_undo", swapId: again.body.plan!.pendingSwaps[0].id });
    expect(undone.body.plan!.pendingSwaps).toEqual([]);
    expect(undone.body.plan!.jobs[0].items.find((i) => i.key === key)!.url).toBe("https://smartstore.naver.com/makerstore/products/111");
  });

  it("남의 프로젝트는 읽지도 고치지도 못한다", async () => {
    const mine = await seeded("주인");
    const other = await createUser("남", false);
    const headers = { "content-type": "application/json", origin: ORIGIN, cookie: "dalgeurak_session=" + userSessionValue(other.token) };
    const res = await cartGet(new NextRequest(`${ORIGIN}/api/projects/${mine.id}/cart`, { headers }), { params: Promise.resolve({ id: mine.id }) });
    expect(res.status).toBe(404);
    const post = await cartPost(new NextRequest(`${ORIGIN}/api/projects/${mine.id}/cart`, { method: "POST", headers, body: JSON.stringify({ action: "swap_undo", swapId: "x" }) }), { params: Promise.resolve({ id: mine.id }) });
    expect(post.status).toBe(404);
  });
});
