import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
// mcp-tools를 먼저 불러야 tool-kit의 공용 함수가 채워진다.
import { callTool, TOOLS } from "../apps/web/lib/mcp-tools";
import { NextRequest } from "next/server";
import { GET as shapeGet } from "../apps/web/app/api/projects/[id]/shape/route";
import { userSessionValue } from "../apps/web/lib/session";
import { getProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { checkMockup } from "../apps/web/lib/mockup";
import { checkShape, fitsAnyWay } from "../apps/web/lib/shape/fit";
import { ShapeRecordInput, assemblyBrief, buildShapeRecord, layoutBodies, outerSize, shapeRecordOf, toMockupSpec, toProductShape, type ShapeRecord } from "../apps/web/lib/shape/record";
import type { ProductForm } from "../apps/web/lib/project-types";

const NOW = "2026-12-25T00:00:00.000Z";
const record = (bodies: unknown[]): ShapeRecord => { const built = buildShapeRecord(ShapeRecordInput.parse({ bodies }), NOW); expect(built.errors).toEqual([]); return built.record!; };

// 리모컨(60×40×20)과 본체(100×70×40): 따로 떨어진 두 장치
const remote = { id: "remote", name: "리모컨", unitIds: ["u-remote"], shell: { kind: "box", size: [60, 40, 20], wall: 2, floor: 2, lid: 2 },
  items: [{ id: "board", name: "보드", kind: "board", size: [25, 18, 4], at: [-15.5, 0, 2], basis: "datasheet", port: { wall: "left", width: 9, height: 3.2 } }, { id: "cell", name: "전지", kind: "battery", size: [20, 25, 5], at: [14, 0, 2], basis: "measured" }],
  openings: [{ id: "usb", name: "USB", wall: "left", offset: 0, bottom: 2, width: 10, height: 4.5 }] };
const base = { id: "base", name: "본체", unitIds: ["u-base"], shell: { kind: "box", size: [100, 70, 40], wall: 2, floor: 2, lid: 2 }, items: [{ id: "main", name: "메인 보드", kind: "board", size: [70, 50, 12], at: [0, 0, 2], basis: "measured" }], openings: [] };

describe("외형 기록: 몸체마다 따로", () => {
  it("장치 둘은 몸체 둘로 남고, 한 상자로 합쳐지지 않는다", () => {
    const r = record([remote, base]);
    expect(r.bodies.map((b) => outerSize(b.shell))).toEqual([[60, 40, 20], [100, 70, 40]]);
    const place = layoutBodies(r.bodies);
    // 나란히 놓아도 서로 닿지 않는다
    expect(place.base[0] - 50 - (place.remote[0] + 30)).toBeGreaterThan(10);
    // 완성품 형태로 내보내도 도형 둘, 정밀 목업으로 내보내도 하우징 겹침이 없다
    expect(toProductShape(r)).toHaveLength(2);
    const spec = toMockupSpec(r);
    expect(spec.parts.filter((p) => p.group === "housing")).toHaveLength(4);
    expect(checkMockup(spec).failed).toEqual([]);
    expect(checkShape(r).status).toBe("ok");
  });

  it("조립 가이드용 줄은 몸체마다 무엇을 어디에 넣는지 준다", () => {
    const brief = assemblyBrief(record([remote, base]));
    expect(brief.map((b) => b.name)).toEqual(["리모컨", "본체"]);
    expect(brief[0].put.map((p) => p.name)).toEqual(["보드", "전지"]);
    expect(brief[0].put[0].where).toContain("왼쪽");
    expect(brief[0].openings).toEqual(["왼쪽 USB"]);
  });

  it("옛 완성품 형태에서 읽어 올 때 떨어진 덩어리는 몸체를 나눈다", () => {
    const form = { summary: "", answers: [], features: [], internals: [], material: "", updatedAt: NOW, shape: [
      { name: "리모컨", primitive: "box", size: [60, 40, 20], position: [-100, 0, 0] },
      { name: "본체", primitive: "box", size: [100, 70, 40], position: [60, 0, 0] },
      { name: "본체 손잡이", primitive: "box", size: [20, 20, 30], position: [60, 0, 40] }
    ] } as ProductForm;
    const { record: r, source } = shapeRecordOf({ productForm: form });
    expect(source).toBe("product_form");
    // 예전 계산: 전체를 감싸는 상자 하나(240×70×70). 지금: 리모컨 하나, 손잡이가 붙은 본체 하나.
    expect(r!.bodies.map((b) => outerSize(b.shell))).toEqual([[60, 40, 20], [100, 70, 70]]);
    expect(r!.bodies.every((b) => b.basis === "sketch")).toBe(true);
  });

  it("정밀 목업에서 읽어 올 때 몸통·뚜껑은 한 몸체, 안 부품은 그 몸체의 것이 된다", () => {
    const made = toMockupSpec(record([remote, base]));
    const { record: back, source } = shapeRecordOf({ preciseMockup: made });
    expect(source).toBe("precise_mockup");
    expect(back!.bodies).toHaveLength(2);
    expect(back!.bodies[0].shell).toMatchObject({ kind: "box", size: [60, 40, 20], wall: 2, lid: 2 });
    expect(back!.bodies[0].items.map((i) => i.name)).toEqual(["보드", "전지"]);
    expect(back!.bodies[0].items[0].at).toEqual([-15.5, 0, 2]);
    expect(back!.bodies[0].openings).toHaveLength(1);
  });
});

describe("맞음새 검사", () => {
  const one = (patch: Record<string, unknown>) => checkShape(record([{ ...remote, ...patch }]));
  const ids = (r: ReturnType<typeof checkShape>) => r.checks.map((c) => c.id.replace(/^remote:/, ""));

  it("어느 방향으로도 안 들어가는 부품은 '안 들어감'이고, 필요한 안쪽 크기를 준다", () => {
    const r = one({ items: [{ id: "big", name: "긴 보드", size: [70, 20, 5], at: [0, 0, 2], basis: "measured" }], openings: [] });
    expect(r.status).toBe("impossible");
    expect(r.checks[0]).toMatchObject({ impossible: true, items: ["big"] });
    expect(r.bodies[0].needInner![0]).toBeGreaterThanOrEqual(70);
  });
  it("돌리면 들어가는 것은 '안 들어감'이 아니다", () => {
    expect(fitsAnyWay([30, 50, 10], [56, 36, 16], false)).toBe(true);
    expect(fitsAnyWay([30, 50, 10], [56, 36, 8], false)).toBe(false);
    // 원통: 바닥 대각선이 지름 안에
    expect(fitsAnyWay([30, 30, 10], [40, 40, 20], true)).toBe(false);
    expect(fitsAnyWay([28, 28, 10], [40, 40, 20], true)).toBe(true);
  });
  it("부품 부피의 합이 빈 자리보다 크면 어떻게 놓아도 안 된다", () => {
    const items = [0, 1, 2, 3].map((i) => ({ id: `b${i}`, name: `전지 ${i}`, kind: "battery", size: [50, 30, 9], at: [0, 0, 2], basis: "measured" }));
    const r = one({ items, openings: [] });
    expect(ids(r)).toContain("overfull");
    expect(r.status).toBe("impossible");
  });
  it("벽·뚜껑에 박히거나 서로 겹치면 고칠 것으로 잡는다", () => {
    const r = one({ items: [{ id: "a", name: "보드", size: [25, 18, 4], at: [-20, 0, 2], basis: "measured" }, { id: "b", name: "전지", size: [20, 25, 15], at: [-10, 0, 2], basis: "measured" }, { id: "c", name: "센서", size: [5, 5, 5], at: [20, 0, 0], basis: "measured" }], openings: [] });
    expect(ids(r)).toEqual(expect.arrayContaining(["in-wall:a", "overlap:a:b", "in-floor:c"]));
    expect(r.status).toBe("fail");
    const tall = one({ items: [{ id: "t", name: "모터", size: [10, 10, 17], at: [0, 0, 2], basis: "measured" }], openings: [] });
    expect(ids(tall)).toEqual(["too-tall:t"]);
  });
  it("단자: 구멍이 없거나, 어긋나거나, 벽에서 멀면 알린다", () => {
    expect(ids(one({ openings: [] }))).toContain("port-closed:board");
    expect(ids(one({ openings: [{ ...remote.openings[0], offset: 8 }] }))).toContain("port-closed:board");
    const far = one({ items: [{ ...remote.items[0], at: [-5, 0, 2] }, remote.items[1]] });
    expect(ids(far)).toContain("port-far:board");
    expect(ids(one({}))).toEqual([]);
  });
  it("틈이 모자라거나 추정 치수면 살필 것으로 남긴다", () => {
    const r = one({ items: [remote.items[0], { ...remote.items[1], at: [7.8, 0, 2], basis: "assumed" }] });
    expect(ids(r)).toEqual(expect.arrayContaining(["assumed:cell", "tight:board:cell"]));
    expect(r.status).toBe("warn");
  });
  it("얇은 벽, 벽을 넘는 구멍, 몸체 없는 장치", () => {
    expect(ids(one({ shell: { ...remote.shell, wall: 0.8 } }))).toContain("thin-wall");
    expect(ids(one({ openings: [...remote.openings, { id: "o2", name: "창", wall: "front", offset: 26, bottom: 2, width: 10, height: 30 }] }))).toEqual(expect.arrayContaining(["open-edge:o2", "open-top:o2"]));
    const r = checkShape(record([remote]), [{ id: "u-remote", name: "리모컨" }, { id: "u-base", name: "본체" }]);
    expect(r.checks.map((c) => c.id)).toEqual(["unit:u-base"]);
  });
  it("같은 id가 겹치면 받지 않는다", () => {
    expect(buildShapeRecord(ShapeRecordInput.parse({ bodies: [remote, { ...base, id: "remote" }] }), NOW).errors).toHaveLength(1);
  });
});

describe("외형 기록 도구", () => {
  let folder: string;
  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "forge-shape-"));
    vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
    vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
    vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
    vi.stubEnv("APP_MODE", "mock");
    vi.stubEnv("SESSION_SECRET", "test-secret-for-shape-record-0123456789ab");
    vi.stubEnv("APP_BASE_URL", "https://forge.example");
  });
  afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

  it("저장 → 맞음새 → 출력 정보까지, 아이디어 단계에서도 된다", async () => {
    expect(TOOLS.map((t) => t.name)).toEqual(expect.arrayContaining(["set_shape_record", "get_shape_record", "get_print_facts"]));
    const { user, token } = await createUser("shape", false);
    const context = { user, dashboardUrl: "https://forge.example/" };
    const vault = vaultFor(token, user.id);
    const call = (tool: string, args: Record<string, unknown>) => withVault(vault, () => callTool(tool, args, context));
    const text = (r: Awaited<ReturnType<typeof callTool>>) => r.content?.[0]?.text ?? "";
    const created = await call("create_project", { idea: "리모컨으로 켜는 무드등을 만들고 싶어요.", plan: { projectName: "무드등", oneLiner: "리모컨 무드등", reply: "같이 정해 봐요.", slotUpdates: [], tasks: [] } });
    const projectId = (created.structuredContent as { id: string }).id;

    const empty = await call("get_print_facts", { projectId });
    expect(text(empty)).toContain("아직 없어요");

    const bad = await call("set_shape_record", { projectId, bodies: [{ ...remote, items: [{ id: "big", name: "긴 보드", size: [70, 20, 5], at: [0, 0, 2] }], openings: [] }] });
    expect(bad.isError, text(bad)).toBeFalsy();
    expect(text(bad)).toContain("안 들어감");

    const saved = await call("set_shape_record", { projectId, bodies: [remote, base] });
    expect(saved.isError, text(saved)).toBeFalsy();
    expect(text(saved)).toContain("몸체 2개");
    expect(text(saved)).toContain("다 들어가요");
    const project = (await withVault(vault, () => getProject(projectId)))!;
    expect(project.shapeRecord?.bodies).toHaveLength(2);
    // 정밀 목업도 같은 기록에서 만들어진다
    expect(project.preciseMockup?.source).toBe("shape_record");

    const read = await call("get_shape_record", { projectId });
    expect((read.structuredContent as { source: string; assembly: unknown[] }).source).toBe("record");
    expect((read.structuredContent as { assembly: unknown[] }).assembly).toHaveLength(2);

    const facts = await call("get_print_facts", { projectId });
    expect(facts.isError, text(facts)).toBeFalsy();
    const data = facts.structuredContent as { facts: Array<{ id: string; source: string; sizeMm: number[]; volumeMm3: number; grams: { mid: number }; beds: Array<{ fit: string }> }>; totals: { pieces: number } };
    expect(data.facts.map((f) => f.id)).toEqual(["remote:shell", "remote:lid", "base:shell", "base:lid"]);
    // 실제로 깎은 메시에서 잰다: 구멍(10×4.5×2mm = 90mm³)만큼 치수 어림보다 부피가 작다
    expect(data.facts.every((f) => f.source === "mesh")).toBe(true);
    const solid = 60 * 40 * 18 - 56 * 36 * 16;
    expect(data.facts[0].volumeMm3).toBeGreaterThan(solid - 95);
    expect(data.facts[0].volumeMm3).toBeLessThan(solid - 85);
    expect(data.facts[0].sizeMm).toEqual([60, 40, 18]);
    expect(data.facts.every((f) => f.beds.every((b) => b.fit === "flat"))).toBe(true);
    expect(data.totals.pieces).toBe(4);

    // 화면이 읽는 길: 주인만 읽고, 같은 기록·맞음새·출력 정보가 온다
    const url = `http://localhost:3000/api/projects/${projectId}/shape`;
    const mine = await shapeGet(new NextRequest(url, { headers: { cookie: "dalgeurak_session=" + userSessionValue(token) } }), { params: Promise.resolve({ id: projectId }) });
    expect(mine.status).toBe(200);
    const body = await mine.json() as { source: string; record: { bodies: unknown[] }; fit: { status: string }; facts: unknown[] };
    expect([body.source, body.record.bodies.length, body.fit.status, body.facts.length]).toEqual(["record", 2, "ok", 4]);
    const anon = await shapeGet(new NextRequest(url), { params: Promise.resolve({ id: projectId }) });
    expect(anon.status).toBe(401);
  }, 60_000);
});
