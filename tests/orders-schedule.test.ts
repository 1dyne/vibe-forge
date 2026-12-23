import { createDecipheriv, createECDH, createPublicKey, hkdfSync, randomBytes, verify } from "node:crypto";
import { describe, expect, it } from "vitest";
import { upsertCards, viewBoard, boardOf } from "../apps/web/lib/board";
import { briefing } from "../apps/web/lib/briefing";
import { myTodos } from "../apps/web/lib/my-todos";
import { addOrder, confirmPurchase, emptyLedger, ledgerOf, mirrorPurchases, purchaseBook, receiveOrder, setQty, updateOrder, OrderError } from "../apps/web/lib/orders";
import type { CircuitComponent, LocalProject } from "../apps/web/lib/project-types";
import { messageFor, pushTodoIds } from "../apps/web/lib/push/notify";
import { encryptPayload, validEndpoint, vapidHeader, vapidKeys } from "../apps/web/lib/push/webpush";
import { PARTS_CARD, syncPartsCard, timeline } from "../apps/web/lib/schedule";
import { emptyProfile } from "../apps/web/lib/workflow";

const part = (ref: string, model: string): CircuitComponent => ({ ref, type: "sensor", valueOrModel: model, reason: `${model}의 일`, connection: "breadboard" });
function project(over: { approved?: boolean; components?: CircuitComponent[] } = {}): LocalProject {
  return {
    id: "11111111-1111-4111-8111-111111111111", ownerId: "u1", name: "무게 재는 화분", idea: "", oneLiner: "", stage: "circuit", designRevision: 1, createdAt: "", updatedAt: "", messages: [], tasks: [], slots: [],
    workflow: { phase: over.approved === false ? "circuit" : "workshop", profile: emptyProfile(), activeAgents: ["hw", "sw", "me"], circuitApprovedAt: over.approved === false ? null : "2026-12-01T00:00:00.000Z", mockupApprovedAt: null, sharedUpdates: [], purchases: {}, evidence: [] },
    build: {
      blueprint: { title: "t", board: "", supplyVoltage: 5, components: over.components ?? [part("U1", "ESP32 DevKit"), part("S1", "로드셀 5kg"), part("R1", "저항 10k"), part("R2", "저항 10k")], nets: [], enclosure: { widthMm: 10, depthMm: 10, heightMm: 10, wallMm: 2 }, firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] }, assumptions: [], humanChecks: [] },
      checks: [], evaluator: { summary: "", hw: { verdict: "pass", findings: [], requiredMeasurements: [] }, sw: { verdict: "pass", findings: [], requiredMeasurements: [] } }, artifacts: []
    }
  } as unknown as LocalProject;
}
const NOW = new Date("2026-12-18T09:00:00+09:00").getTime();
const ISO = new Date(NOW).toISOString();
const item = (p: LocalProject, name: string) => purchaseBook(p, NOW).items.find((i) => i.name === name)!;
const order = (p: LocalProject, shop: string, lines: Array<[string, number]>, extra: { expectedAt?: string; url?: string } = {}, id = `o-${shop}`) => {
  p.ledger = addOrder(ledgerOf(p), { shop, ...extra, lines: lines.map(([name, qty]) => ({ key: item(p, name).key, name, qty })) }, id, ISO);
};

describe("구매 장부", () => {
  it("같은 부품은 한 줄로 묶고 필요한 수를 더한다", () => {
    const book = purchaseBook(project(), NOW);
    expect(book.items.map((i) => [i.name, i.buy, i.refs])).toEqual([["ESP32 DevKit", 1, ["U1"]], ["로드셀 5kg", 1, ["S1"]], ["저항 10k", 2, ["R1", "R2"]]]);
    expect(book.summary).toMatchObject({ kinds: 3, toBuy: 3, coming: 0 });
  });

  it("한 가게의 주문 하나에 여러 부품이 담기고, 같은 부품을 두 가게에서 나눠 살 수 있다", () => {
    const p = project();
    order(p, "디바이스마트", [["ESP32 DevKit", 1], ["저항 10k", 1]], { expectedAt: "2026-12-20", url: "https://shop.example/order/1" });
    let book = purchaseBook(p, NOW);
    expect(book.orders).toHaveLength(1);
    expect(book.orders[0].lines).toHaveLength(2);
    expect(item(p, "ESP32 DevKit").state).toBe("ordered");
    // 저항은 재고가 하나뿐이었다: 하나는 아직 살 것
    expect(item(p, "저항 10k")).toMatchObject({ state: "buy", ordered: 1, left: 1 });
    order(p, "쿠팡", [["저항 10k", 1], ["로드셀 5kg", 1]], { expectedAt: "2026-12-23" });
    book = purchaseBook(p, NOW);
    expect(item(p, "저항 10k")).toMatchObject({ state: "ordered", ordered: 2, left: 0 });
    expect(item(p, "저항 10k").lines.map((l) => l.shop)).toEqual(["디바이스마트", "쿠팡"]);
    expect(book.summary).toMatchObject({ toBuy: 0, coming: 3, nextArrival: "2026-12-20", lastArrival: "2026-12-23" });
  });

  it("장부에 남는 링크는 주문의 링크뿐이다. 달그락이 찾아 둔 후보는 주문에 들어가지 않는다", () => {
    const p = project();
    p.workflow!.partSources = { U1: [{ url: "https://a.example/1", title: "ESP32 A", price: "5,000원", checkedAt: "2026-12-10T00:00:00Z", note: "" }, { url: "https://b.example/2", title: "ESP32 B", price: null, checkedAt: "2026-12-10T00:00:00Z", note: "" }] };
    order(p, "디바이스마트", [["ESP32 DevKit", 1]], { url: "https://shop.example/order/1" });
    const book = purchaseBook(p, NOW);
    expect(book.orders.map((o) => o.url)).toEqual(["https://shop.example/order/1"]);
    expect(item(p, "ESP32 DevKit").candidates).toHaveLength(2);
    expect(JSON.stringify(book.orders)).not.toContain("a.example");
    expect(() => addOrder(emptyLedger(), { shop: "x", url: "javascript:alert(1)", lines: [{ key: "k", name: "n", qty: 1 }] }, "id")).toThrow(OrderError);
  });

  it("살 수량과 받은 수량을 사람이 고친다", () => {
    const p = project();
    p.ledger = setQty(ledgerOf(p), item(p, "저항 10k").key, 5);
    expect(item(p, "저항 10k")).toMatchObject({ buy: 5, buyAuto: 2, edited: true });
    order(p, "디바이스마트", [["저항 10k", 5]]);
    p.ledger = receiveOrder(ledgerOf(p), "o-디바이스마트", { [item(p, "저항 10k").key]: 3 }, ISO);
    expect(item(p, "저항 10k")).toMatchObject({ state: "ordered", received: 3 });
    expect(purchaseBook(p, NOW).orders[0].state).toBe("partial");
    p.ledger = receiveOrder(ledgerOf(p), "o-디바이스마트", undefined, ISO);
    expect(item(p, "저항 10k").state).toBe("received");
    expect(purchaseBook(p, NOW).orders[0]).toMatchObject({ state: "arrived", arrivedAt: "2026-12-18" });
    // 가진 것이라 살 것이 0이던 부품도 여분을 사겠다고 고칠 수 있다
    p.ledger = setQty(ledgerOf(p), item(p, "저항 10k").key, null);
    expect(item(p, "저항 10k").edited).toBe(false);
  });

  it("구매 확정 뒤에 설계가 바뀌면 달라진 것만 알려 준다", () => {
    const p = project();
    p.ledger = confirmPurchase(ledgerOf(p), purchaseBook(p, NOW), true, ISO);
    expect(purchaseBook(p, NOW)).toMatchObject({ confirmedAt: ISO, changes: [] });
    p.build!.blueprint.components.push(part("R3", "저항 10k"), part("D1", "LED 빨강"));
    expect(purchaseBook(p, NOW).changes).toEqual([{ name: "저항 10k", was: 2, now: 3 }, { name: "LED 빨강", was: 0, now: 1 }]);
  });

  it("예정일이 지난 주문을 센다. 예전 방식으로 적힌 상태도 그대로 읽고, 새 주문은 회로 부품 상태에도 적는다", () => {
    const p = project();
    p.workflow!.purchases = { U1: "ordered" };
    expect(item(p, "ESP32 DevKit")).toMatchObject({ state: "ordered", legacy: true });
    order(p, "알리", [["로드셀 5kg", 1]], { expectedAt: "2026-12-15" });
    expect(purchaseBook(p, NOW).orders[0]).toMatchObject({ state: "late", daysLate: 3 });
    mirrorPurchases(p);
    expect(p.workflow!.purchases).toMatchObject({ U1: "ordered", S1: "ordered" });
    p.ledger = updateOrder(ledgerOf(p), "o-알리", { problem: "품절로 취소됨" }, ISO);
    expect(item(p, "로드셀 5kg").state).toBe("problem");
  });
});

describe("서버가 굴리는 일정", () => {
  const card = (p: LocalProject) => boardOf(p).cards.find((c) => c.id === PARTS_CARD);

  it("회로 승인 → 구매 확정 → 주문 → 도착을 따라 '부품 사기' 카드가 저절로 움직인다", () => {
    const early = project({ approved: false });
    expect(syncPartsCard(early, ISO)).toBe(false);
    expect(card(early)).toBeUndefined();

    const p = project();
    syncPartsCard(p, ISO);
    expect(card(p)).toMatchObject({ turn: "person", owner: "chief" });
    expect(card(p)!.ask).toContain("이대로 살게요");
    p.ledger = confirmPurchase(ledgerOf(p), purchaseBook(p, NOW), true, ISO); syncPartsCard(p, ISO);
    expect(card(p)!.ask).toContain("주문 적기");
    order(p, "디바이스마트", [["ESP32 DevKit", 1], ["저항 10k", 2]], { expectedAt: "2026-12-20" }); syncPartsCard(p, ISO);
    expect(card(p)!.turn).toBe("person");
    expect(card(p)!.ask).toContain("로드셀 5kg 1개");
    order(p, "쿠팡", [["로드셀 5kg", 1]], { expectedAt: "2026-12-23" }); syncPartsCard(p, ISO);
    expect(card(p)).toMatchObject({ turn: "waiting", waiting: { kind: "delivery", expectedAt: "2026-12-23" } });
    expect(syncPartsCard(p, ISO)).toBe(false);
    p.ledger = receiveOrder(receiveOrder(ledgerOf(p), "o-디바이스마트", undefined, ISO), "o-쿠팡", undefined, ISO); syncPartsCard(p, ISO);
    expect(card(p)!.turn).toBe("done");
    expect(boardOf(p).notices!.at(-1)).toMatchObject({ from: "system", affects: ["chief", "hw", "sw", "me"] });
  });

  it("부품을 기다리는 동안 부품이 필요 없는 일은 움직이고, 조립은 부품이 다 와야 열린다", () => {
    const p = project();
    p.ledger = confirmPurchase(ledgerOf(p), purchaseBook(p, NOW), true, ISO);
    order(p, "디바이스마트", [["ESP32 DevKit", 1], ["저항 10k", 2], ["로드셀 5kg", 1]], { expectedAt: "2026-12-22" });
    syncPartsCard(p, ISO);
    p.board = upsertCards(boardOf(p), [
      { id: "firmware", title: "펌웨어 초안", detail: "무게를 읽는다", owner: "sw", estDays: 2 },
      { id: "housing", title: "하우징 설계", detail: "받침", owner: "me", estDays: 3 },
      { id: "assemble", title: "조립", detail: "납땜", owner: "hw", dependsOn: [PARTS_CARD, "firmware"], estDays: 1, turn: "person", ask: "납땜해 주세요" }
    ], ["hw", "sw", "me"], "chief", ISO);
    const view = viewBoard(boardOf(p), NOW);
    expect(view.canDoMeanwhile.map((c) => c.cardId)).toEqual(["firmware", "housing"]);
    expect(view.cards.find((c) => c.id === "assemble")).toMatchObject({ active: false, heldBy: [PARTS_CARD, "firmware"] });
    const plan = timeline(p, NOW);
    expect(Object.fromEntries(plan.rows.map((r) => [r.cardId, r.end]))).toEqual({ [PARTS_CARD]: "2026-12-22", firmware: "2026-12-20", housing: "2026-12-21", assemble: "2026-12-23" });
    expect(plan).toMatchObject({ finish: "2026-12-23", unknown: 0 });
    // 내 차례가 아닌 조립은 '내가 할 일'에 뜨지 않는다
    expect(myTodos(p, NOW).map((t) => t.id)).toEqual([]);
  });

  it("날짜를 모르는 일이 있으면 끝나는 날을 지어내지 않는다", () => {
    const p = project();
    p.board = upsertCards(boardOf(p), [{ id: "a", title: "가", detail: "x", owner: "sw" }, { id: "b", title: "나", detail: "x", owner: "sw", dependsOn: ["a"], estDays: 1 }], ["sw"], "chief", ISO);
    expect(timeline(p, NOW)).toMatchObject({ finish: null, unknown: 2 });
  });
});

describe("조의 브리핑", () => {
  it("프로젝트마다 누구를 기다리는지 모으고, 내 차례인 것을 맨 위에 둔다", () => {
    const waiting = project(); waiting.id = "22222222-2222-4222-8222-222222222222"; waiting.name = "책상 조명";
    waiting.ledger = confirmPurchase(ledgerOf(waiting), purchaseBook(waiting, NOW), true, ISO);
    order(waiting, "디바이스마트", [["ESP32 DevKit", 1], ["저항 10k", 2], ["로드셀 5kg", 1]], { expectedAt: "2026-12-22" });
    syncPartsCard(waiting, ISO);
    const mine = project(); syncPartsCard(mine, ISO);
    const brief = briefing([waiting, mine], NOW);
    expect(brief.projects.map((p) => [p.name, p.state])).toEqual([["무게 재는 화분", "me"], ["책상 조명", "world"]]);
    expect(brief.greeting).toContain("1곳");
    expect(brief.projects[0].lines[0]).toMatchObject({ kind: "me", go: { projectId: mine.id, room: "main", panel: "ledger" } });
    expect(brief.arrivals).toEqual([{ projectId: waiting.id, project: "책상 조명", shop: "디바이스마트", expectedAt: "2026-12-22", late: 0 }]);
  });
});

describe("푸시 알림", () => {
  it("달그락이 넘긴 일만 알린다. 사람이 방금 누른 것 때문에 생긴 '부품 사기'는 알리지 않는다", () => {
    const p = project(); syncPartsCard(p, ISO);
    expect([...pushTodoIds(p)]).toEqual([]);
    expect(myTodos(p, NOW).map((x) => x.id)).toEqual(["card:parts-order"]);
    const before = pushTodoIds(p);
    p.board = upsertCards(boardOf(p), [{ id: "measure", title: "뚜껑 폭 재기", detail: "x", owner: "me", turn: "person", ask: "캘리퍼스로 재 주세요" }], ["me"], "chief", ISO);
    const fresh = myTodos(p, NOW).filter((t) => pushTodoIds(p).has(t.id) && !before.has(t.id));
    expect(fresh.map((t) => t.id)).toEqual(["card:measure"]);
    expect(messageFor(p, fresh)).toMatchObject({ url: `/?p=${p.id}&room=me`, tag: `todo:${p.id}` });
    expect(messageFor(p, fresh).body).toContain("캘리퍼스");
  });

  it("본문은 그 브라우저의 열쇠로만 열린다 (RFC 8291)", () => {
    const ua = createECDH("prime256v1"); ua.generateKeys();
    const auth = randomBytes(16);
    const sub = { endpoint: "https://fcm.googleapis.com/fcm/send/abc", keys: { p256dh: ua.getPublicKey().toString("base64url"), auth: auth.toString("base64url") } };
    const body = encryptPayload(sub, JSON.stringify({ title: "달그락", body: "뚜껑 폭을 재 주세요" }));
    const salt = body.subarray(0, 16); const idlen = body.readUInt8(20); const asPublic = body.subarray(21, 21 + idlen); const cipher = body.subarray(21 + idlen);
    expect(body.readUInt32BE(16)).toBe(4096);
    const h = (ikm: Buffer, s: Buffer, info: Buffer, n: number) => Buffer.from(hkdfSync("sha256", ikm, s, info, n));
    const ikm = h(ua.computeSecret(asPublic), auth, Buffer.concat([Buffer.from("WebPush: info\0"), ua.getPublicKey(), asPublic]), 32);
    const d = createDecipheriv("aes-128-gcm", h(ikm, salt, Buffer.from("Content-Encoding: aes128gcm\0"), 16), h(ikm, salt, Buffer.from("Content-Encoding: nonce\0"), 12));
    d.setAuthTag(cipher.subarray(cipher.length - 16));
    const plain = Buffer.concat([d.update(cipher.subarray(0, cipher.length - 16)), d.final()]);
    expect(plain.at(-1)).toBe(2);
    expect(JSON.parse(plain.subarray(0, -1).toString("utf8")).body).toBe("뚜껑 폭을 재 주세요");
  });

  it("RFC 8291 부록의 예시와 같은 값을 낸다", () => {
    const b = (s: string) => Buffer.from(s, "base64url");
    const out = encryptPayload({ endpoint: "https://fcm.googleapis.com/x", keys: { p256dh: "BCVxsr7N_eNgVRqvHtD0zTZsEc6-VV-JvLexhqUzORcxaOzi6-AYWXvTBHm4bjyPjs7Vd8pZGH6SRpkNtoIAiw4", auth: "BTBZMqHH6r4Tts7J_aSIgg" } },
      "When I grow up, I want to be a watermelon", { salt: b("DGv6ra1nlYgDCS1FRnbzlw"), privateKey: b("yfWPiYE-n46HLnH0KqZOF1fJJU3MYrct3AELtAQ-oRw") });
    expect(out.toString("base64url")).toBe("DGv6ra1nlYgDCS1FRnbzlwAAEABBBP4z9KsN6nGRTbVYI_c7VJSPQTBtkgcy27mlmlMoZIIgDll6e3vCYLocInmYWAmS6TlzAC8wEqKK6PBru3jl7A_yl95bQpu6cVPTpK4Mqgkf1CXztLVBSt2Ks3oZwbuwXPXLWyouBWLVWGNWQexSgSxsj_Qulcy4a-fN");
  });

  it("서버의 푸시 열쇠는 서버 비밀값에서 늘 같게 나오고, 서명은 그 공개 열쇠로 확인된다", () => {
    const keys = vapidKeys("test-secret")!;
    expect(vapidKeys("test-secret")!.publicKey).toBe(keys.publicKey);
    expect(vapidKeys("other")!.publicKey).not.toBe(keys.publicKey);
    expect(vapidKeys("")).toBeNull();
    const header = vapidHeader("https://fcm.googleapis.com/fcm/send/abc", keys, "https://dalgrak.app", NOW);
    const [, jwt, k] = /^vapid t=(.+), k=(.+)$/.exec(header)!;
    expect(k).toBe(keys.publicKey);
    const [head, body, sig] = jwt.split(".");
    expect(JSON.parse(Buffer.from(body, "base64url").toString())).toMatchObject({ aud: "https://fcm.googleapis.com", sub: "https://dalgrak.app" });
    const pub = Buffer.from(keys.publicKey, "base64url");
    const key = createPublicKey({ format: "jwk", key: { kty: "EC", crv: "P-256", x: pub.subarray(1, 33).toString("base64url"), y: pub.subarray(33).toString("base64url") } });
    expect(verify("sha256", Buffer.from(`${head}.${body}`), { key, dsaEncoding: "ieee-p1363" }, Buffer.from(sig, "base64url"))).toBe(true);
  });

  it("알려진 푸시 서비스의 주소만 받는다", () => {
    expect(validEndpoint("https://fcm.googleapis.com/fcm/send/abc")).toBe(true);
    expect(validEndpoint("https://web.push.apple.com/abc")).toBe(true);
    expect(validEndpoint("https://updates.push.services.mozilla.com/wpush/v2/abc")).toBe(true);
    for (const bad of ["http://fcm.googleapis.com/x", "https://localhost/x", "https://169.254.169.254/latest", "https://fcm.googleapis.com.evil.example/x", "https://user@fcm.googleapis.com/x", "nope"]) expect(validEndpoint(bad), bad).toBe(false);
  });
});
