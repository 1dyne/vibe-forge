import { beforeEach, describe, expect, it, vi } from "vitest";
import { RelayError, claimJob, enqueueJob, helperStatus, pushJobEvent, readJobEvents, resetHelperRelay, touchHelper } from "../apps/web/lib/helper-relay";

const job = (userId = "u1") => enqueueJob({ userId, projectId: "p1", channel: "main", text: "안녕" });

describe("달그락 도우미 우체통", () => {
  beforeEach(() => resetHelperRelay());

  it("도우미가 꺼져 있으면 말을 받지 않는다", () => {
    expect(helperStatus("u1").online).toBe(false);
    expect(() => job()).toThrowError(RelayError);
  });

  it("켜져 있다는 신호는 45초 동안만 유효하다", () => {
    touchHelper("u1", { model: "m" });
    expect(helperStatus("u1")).toMatchObject({ online: true, model: "m" });
    expect(helperStatus("u1", Date.now() + 46_000).online).toBe(false);
  });

  it("기다리던 도우미가 새 말을 바로 받는다", async () => {
    touchHelper("u1");
    const waiting = claimJob("u1", 2000);
    const sent = job();
    expect((await waiting)?.id).toBe(sent.id);
    expect(await claimJob("u1", 0)).toBeNull();
  });

  it("답이 조금씩 흘러가고, 끝나면 더 받지 않는다", async () => {
    touchHelper("u1");
    const sent = job();
    await claimJob("u1", 0);
    const reading = readJobEvents(sent.id, "u1", 0, 2000);
    pushJobEvent(sent.id, "u1", { type: "delta", text: "안" });
    expect(await reading).toMatchObject({ events: [{ type: "delta", text: "안" }], next: 1, finished: false });
    pushJobEvent(sent.id, "u1", { type: "done", text: "안녕하세요" });
    pushJobEvent(sent.id, "u1", { type: "delta", text: "뒤늦은 조각" });
    expect(await readJobEvents(sent.id, "u1", 1, 0)).toMatchObject({ events: [{ type: "done", text: "안녕하세요" }], next: 2, finished: true });
  });

  it("남의 대화는 읽지도 쓰지도 못한다", async () => {
    touchHelper("u1"); touchHelper("u2");
    const sent = job("u1");
    expect(await claimJob("u2", 0)).toBeNull();
    expect(() => pushJobEvent(sent.id, "u2", { type: "done", text: "가로채기" })).toThrowError(RelayError);
    await expect(readJobEvents(sent.id, "u2", 0, 0)).rejects.toBeInstanceOf(RelayError);
  });

  it("답이 밀려 있으면 더 쌓지 않는다", () => {
    touchHelper("u1");
    job(); job(); job();
    expect(() => job()).toThrowError(/답하는 중/);
  });
});

describe("photos on a job", () => {
  it("carries at most twenty photos and five PDFs to the app and drops them when the turn ends", async () => {
    const relay = await import("../apps/web/lib/helper-relay");
    relay.resetHelperRelay();
    relay.touchHelper("photo-user");
    const photo = { name: "a.jpg", dataUrl: "data:image/jpeg;base64,AAAA" };
    const job = relay.enqueueJob({ userId: "photo-user", projectId: null, channel: "main", text: "봐주세요", images: Array(24).fill(photo), docs: Array(7).fill({ name: "a.pdf", dataUrl: "data:application/pdf;base64,AAAA" }) });
    const claimed = await relay.claimJob("photo-user", 0);
    expect(claimed?.images).toHaveLength(20);
    expect(claimed?.docs).toHaveLength(5);
    expect(relay.helperReadsDocs("0.6.1")).toBe(true);
    expect(relay.helperReadsDocs("0.6.0")).toBe(false);
    expect(relay.helperReadsDocs(null)).toBe(false);
    relay.pushJobEvent(job.id, "photo-user", { type: "done", text: "네" });
    expect(job.images).toHaveLength(0);
    expect(job.docs).toBeUndefined();
  });
});

describe("연결 앱 여러 대", () => {
  it("가장 나중에 켠 연결 앱이 일을 맡고, 그쪽이 꺼지면 남은 쪽이 이어받는다", async () => {
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-12T10:00:00Z"));
      const relay = await import("../apps/web/lib/helper-relay");
      relay.resetHelperRelay();
      const t0 = Date.now();
      const laptop = { id: "laptop-0001", startedAt: t0 - 3_600_000, label: "Windows x64" };
      const keyring = { id: "keyring-0001", startedAt: t0 - 60_000, label: "Linux arm64" };
      relay.touchHelper("u", { version: "0.6.2", model: "claude:sonnet" }, laptop);
      expect(relay.helperStatus("u")).toMatchObject({ online: true, device: "Windows x64", standby: 0 });
      // 키링을 나중에 켰다: 키링이 맡는다. 노트북의 인사는 화면에 보이는 모델을 덮지 않는다.
      relay.touchHelper("u", { version: "0.6.2", model: "claude:haiku" }, keyring);
      relay.touchHelper("u", { version: "0.6.2", model: "claude:sonnet" }, laptop);
      expect(relay.helperStatus("u")).toMatchObject({ device: "Linux arm64", standby: 1, model: "claude:haiku" });
      const job = relay.enqueueJob({ userId: "u", projectId: null, channel: "main", text: "안녕" });
      expect(await relay.claimJob("u", 0, laptop.id)).toBeNull();
      expect((await relay.claimJob("u", 0, keyring.id))?.id).toBe(job.id);
      // 일하는 동안에는 인사가 없어도, 일의 소식이 오면 맡은 쪽으로 남는다
      vi.advanceTimersByTime(40_000);
      relay.touchHelper("u", {}, laptop);
      relay.pushJobEvent(job.id, "u", { type: "delta", text: "네" });
      vi.advanceTimersByTime(20_000);
      relay.touchHelper("u", {}, laptop);
      expect(relay.isLead("u", keyring.id)).toBe(true);
      relay.pushJobEvent(job.id, "u", { type: "done", text: "네" });
      // 키링이 꺼졌다: 노트북이 이어받는다
      vi.advanceTimersByTime(50_000);
      relay.touchHelper("u", { model: "claude:sonnet" }, laptop);
      expect(relay.helperStatus("u")).toMatchObject({ online: true, device: "Windows x64", standby: 0, model: "claude:sonnet" });
      const next = relay.enqueueJob({ userId: "u", projectId: null, channel: "main", text: "다음" });
      expect((await relay.claimJob("u", 0, laptop.id))?.id).toBe(next.id);
      // 기기를 알리지 않는 옛 연결 앱은 새 연결 앱에 자리를 내준다
      relay.touchHelper("u", {}, { id: "legacy", startedAt: 0, label: null });
      expect(relay.isLead("u", laptop.id)).toBe(true);
    } finally { vi.useRealTimers(); }
  });
});

describe("방금 붙인 사진", () => {
  it("다음 말에서도 한 시간 동안 함께 가고, 다른 대장간이나 다른 프로젝트로는 가지 않는다", async () => {
    const relay = await import("../apps/web/lib/helper-relay");
    relay.resetHelperRelay();
    const photo = { name: "jo.png", dataUrl: "data:image/png;base64,AAAA" };
    const t0 = 1_000_000;
    expect(relay.photosForTurn("u", "p1", "main", [photo, photo], t0)).toEqual({ images: [photo, photo], carriedOver: false });
    expect(relay.photosForTurn("u", "p1", "main", [], t0 + 60_000)).toEqual({ images: [photo, photo], carriedOver: true });
    expect(relay.photosForTurn("u", "p1", "sw", [], t0 + 60_000).images).toEqual([]);
    expect(relay.photosForTurn("u", "p2", "main", [], t0 + 60_000).images).toEqual([]);
    expect(relay.photosForTurn("other", "p1", "main", [], t0 + 60_000).images).toEqual([]);
    expect(relay.photosForTurn("u", "p1", "main", [], t0 + relay.PHOTO_CARRY_MS + 1).images).toEqual([]);
    // 프로젝트를 만들기 전에 붙인 사진은 그 대화가 만든 프로젝트로 이어진다
    relay.photosForTurn("u", null, "main", [photo], t0);
    expect(relay.photosForTurn("u", "new", "main", [], t0 + 1000)).toEqual({ images: [photo], carriedOver: true });
    expect(relay.photosForTurn("u", "p1", "main", [], t0 + 2000).images).toEqual([]);
    expect(relay.carriedNote(2)).toContain("앞선 말에 붙인 사진 2장");
  });
});

describe("연결 앱 버전", () => {
  it("옛 연결 앱은 사진을 넘기지 못한다고 보고, 읽을 수 없는 버전은 옛것으로 친다", async () => {
    const relay = await import("../apps/web/lib/helper-relay");
    expect(relay.versionAtLeast("0.6.3", "0.6.3")).toBe(true);
    expect(relay.versionAtLeast("0.7.0", "0.6.3")).toBe(true);
    expect(relay.versionAtLeast("1.0.0", "0.6.3")).toBe(true);
    expect(relay.versionAtLeast("0.6.2", "0.6.3")).toBe(false);
    expect(relay.versionAtLeast("0.5.9", "0.6.0")).toBe(false);
    expect(relay.versionAtLeast(null, "0.6.3")).toBe(false);
    expect(relay.versionAtLeast("이상한 값", "0.6.3")).toBe(false);
    expect([relay.helperSeesPhotos("0.6.0"), relay.helperSeesPhotos("0.6.1"), relay.helperSeesPhotos(undefined)]).toEqual([false, true, false]);
    expect(relay.versionAtLeast(relay.latestHelperVersion(), relay.HELPER_KNOWN_VERSION)).toBe(true);
  });
});
