import { DEFAULT_CLEARANCE, WALL_LABEL, innerSpace, outerSize, type ShapeBody, type ShapeItem, type ShapeOpening, type ShapeRecord, type Vec3, type Wall } from "./record";

// 맞음새 검사: 몸체마다 안에 놓은 부품이 정말 들어가는지 숫자로 잰다.
// - 안 되는 것(impossible): 어느 방향으로 돌려도 안 들어가거나, 부품 부피의 합이 빈 자리보다 큰 것. 껍데기를 키워야 한다.
// - 고칠 것(fail): 자리를 옮기거나 구멍을 내면 되는 것(벽에 박힘, 서로 겹침, 단자 구멍 없음).
// - 살필 것(warn): 틈이 모자라거나 치수가 추정값인 것.
// 화면과 서버가 같은 함수를 쓴다(node 모듈을 쓰지 않는다). 글은 화면에 그대로 나가므로 짧게 쓴다.

export type FitLevel = "fail" | "warn";
export type FitCheck = { id: string; level: FitLevel; impossible: boolean; bodyId: string; items: string[]; message: string; /** 고칠 때 쓸 숫자. 화면에는 보이지 않고 달그락에게만 간다 */ hint?: string };
export type BodyFit = { bodyId: string; status: "ok" | "warn" | "fail" | "impossible"; checks: FitCheck[]; /** 안 들어갈 때: 안쪽이 최소 이만큼은 돼야 한다(어림) */ needInner?: Vec3; /** 빈 자리 가운데 부품이 차지하는 비율(0~1) */ fill: number | null };
export type FitReport = { status: BodyFit["status"]; bodies: BodyFit[]; checks: FitCheck[]; summary: string };

const r1 = (n: number) => Math.round(n * 10) / 10;
const EPS = 0.05;
/** 프린트 벽의 하한(mm). lib/housing.ts의 규칙과 같다 */
export const MIN_PRINT_WALL = 1.2;
/** 단자가 벽 안쪽 면에서 이보다 멀면 케이블이 닿지 않는다고 본다 */
export const PORT_REACH = 2;
/** 부품이 빈 자리의 이 비율을 넘으면 전선 자리가 없다 */
export const FILL_WARN = 0.7;

type Box = { min: Vec3; max: Vec3 };
const boxOf = (i: ShapeItem): Box => ({ min: [i.at[0] - i.size[0] / 2, i.at[1] - i.size[1] / 2, i.at[2]], max: [i.at[0] + i.size[0] / 2, i.at[1] + i.size[1] / 2, i.at[2] + i.size[2]] });
const PERMS: Array<[number, number, number]> = [[0, 1, 2], [0, 2, 1], [1, 0, 2], [1, 2, 0], [2, 0, 1], [2, 1, 0]];
const clearanceOf = (i: ShapeItem) => i.clearance ?? DEFAULT_CLEARANCE[i.kind];

/** 어느 방향으로든 빈 자리에 들어가는가 (원통은 바닥 대각선이 지름 안에 들어야 한다) */
export function fitsAnyWay(size: Vec3, inner: Vec3, round: boolean): boolean {
  return PERMS.some(([a, b, c]) => (round ? Math.hypot(size[a], size[b]) <= inner[0] + EPS : size[a] <= inner[0] + EPS && size[b] <= inner[1] + EPS) && size[c] <= inner[2] + EPS);
}

type Add = (id: string, level: FitLevel, message: string, items?: string[], impossible?: boolean, hint?: string) => void;

function checkBody(body: ShapeBody): BodyFit {
  const checks: FitCheck[] = [];
  const add: Add = (id, level, message, items = [], impossible = false, hint) => checks.push({ id: `${body.id}:${id}`, level, impossible, bodyId: body.id, items, message, ...(hint ? { hint } : {}) });
  const shell = body.shell;
  const inner = innerSpace(shell);
  const [ox, oy, oz] = outerSize(shell);

  if (shell.kind === "mesh" || !inner) {
    if (body.items.length) add("mesh", "warn", "올린 파일은 속을 못 재요.");
    return { bodyId: body.id, status: checks.length ? "warn" : "ok", checks, fill: null };
  }
  if (inner.size.some((v) => v <= 0)) {
    add("no-room", "fail", "벽 두께를 빼면 빈 자리가 없어요.", [], true);
    return { bodyId: body.id, status: "impossible", checks, fill: null };
  }
  if (body.printable && shell.wall < MIN_PRINT_WALL) add("thin-wall", "fail", `벽 ${shell.wall}mm는 얇아요. ${MIN_PRINT_WALL}mm 이상.`);

  const half: Vec3 = [inner.size[0] / 2, inner.size[1] / 2, 0];
  const top = inner.z0 + inner.size[2];

  for (const item of body.items) {
    const b = boxOf(item);
    if (!fitsAnyWay(item.size, inner.size, inner.round)) {
      add(`too-big:${item.id}`, "fail", `${item.name} ${item.size.map(r1).join("×")}mm는 안 들어가요. 안쪽 ${inner.size.map(r1).join("×")}mm.`, [item.id], true);
      continue;
    }
    const over = inner.round
      ? Math.max(0, Math.max(...[b.min[0], b.max[0]].flatMap((x) => [b.min[1], b.max[1]].map((y) => Math.hypot(x, y)))) - inner.size[0] / 2)
      : Math.max(0, -half[0] - b.min[0], b.max[0] - half[0], -half[1] - b.min[1], b.max[1] - half[1]);
    if (over > EPS) add(`in-wall:${item.id}`, "fail", `${item.name}: 벽에 ${r1(over)}mm 박혀요.`, [item.id]);
    if (inner.z0 - b.min[2] > EPS) add(`in-floor:${item.id}`, "fail", `${item.name}: 바닥에 ${r1(inner.z0 - b.min[2])}mm 박혀요.`, [item.id]);
    if (b.max[2] - top > EPS) add(`too-tall:${item.id}`, "fail", `${item.name}: 위로 ${r1(b.max[2] - top)}mm 넘어요.`, [item.id]);
    // 벽과의 틈 (단자가 내다보는 벽은 붙어 있어야 하니 빼고 잰다)
    const clearance = clearanceOf(item);
    if (clearance > 0 && over <= EPS && !inner.round) {
      const gaps: Array<[Wall, number]> = [["left", b.min[0] + half[0]], ["right", half[0] - b.max[0]], ["back", b.min[1] + half[1]], ["front", half[1] - b.max[1]]];
      const tight = gaps.filter(([wall, gap]) => wall !== item.port?.wall && gap < clearance - EPS);
      if (tight.length) add(`tight-wall:${item.id}`, "warn", `${item.name}: ${tight.map(([w, g]) => `${WALL_LABEL[w]} 틈 ${r1(Math.max(0, g))}mm`).join(", ")}. ${clearance}mm 필요.`, [item.id]);
    }
    if (item.basis === "assumed") add(`assumed:${item.id}`, "warn", `${item.name}: 추정 치수예요.`, [item.id]);
    if (item.port) portCheck(body, item, b, half, top, add);
  }

  // 부품끼리
  for (let i = 0; i < body.items.length; i++) for (let j = i + 1; j < body.items.length; j++) {
    const [a, c] = [body.items[i], body.items[j]]; const [A, C] = [boxOf(a), boxOf(c)];
    const pen = Math.min(...[0, 1, 2].map((k) => Math.min(A.max[k], C.max[k]) - Math.max(A.min[k], C.min[k])));
    if (pen > EPS) { add(`overlap:${a.id}:${c.id}`, "fail", `${a.name} ↔ ${c.name}: ${r1(pen)}mm 겹쳐요.`, [a.id, c.id]); continue; }
    const need = Math.max(clearanceOf(a), clearanceOf(c));
    // 위아래로 포갠 것(보드 위 화면)은 틈을 따지지 않는다. 옆으로 나란한 것만 본다.
    const sideGap = Math.max(...[0, 1].map((k) => Math.max(A.min[k] - C.max[k], C.min[k] - A.max[k])));
    const stacked = A.min[2] >= C.max[2] - EPS || C.min[2] >= A.max[2] - EPS;
    if (!stacked && sideGap >= -EPS && sideGap < need - EPS) add(`tight:${a.id}:${c.id}`, "warn", `${a.name} ↔ ${c.name}: 틈 ${r1(Math.max(0, sideGap))}mm. ${need}mm 필요.`, [a.id, c.id]);
  }

  // 부피: 다 합쳐 빈 자리보다 크면 어떻게 놓아도 안 된다
  const cavity = (inner.round ? Math.PI * (inner.size[0] / 2) ** 2 : inner.size[0] * inner.size[1]) * inner.size[2];
  const used = body.items.reduce((s, i) => s + i.size[0] * i.size[1] * i.size[2], 0);
  const fill = cavity > 0 ? used / cavity : null;
  if (fill != null && fill > 1) add("overfull", "fail", `부품 합이 빈 자리의 ${Math.round(fill * 100)}%예요.`, [], true);
  else if (fill != null && fill > FILL_WARN) add("crowded", "warn", `빈 자리의 ${Math.round(fill * 100)}%가 차요. 전선 자리가 모자라요.`);

  // 구멍: 벽 안에 있는지
  for (const o of body.openings) {
    if (o.wall === "top") {
      if (shell.lid <= 0) add(`open-nolid:${o.id}`, "fail", `${o.name}: 뚜껑이 없어요.`);
      else if (Math.abs(o.x) + o.width / 2 > ox / 2 - shell.wall + EPS || Math.abs(o.y) + o.depth / 2 > oy / 2 - shell.wall + EPS) add(`open-edge:${o.id}`, "fail", `${o.name}: 뚜껑 가장자리를 넘어요.`);
      continue;
    }
    const len = o.wall === "front" || o.wall === "back" ? ox : oy;
    if (Math.abs(o.offset) + o.width / 2 > len / 2 - shell.wall + EPS) add(`open-edge:${o.id}`, "fail", `${o.name}: ${WALL_LABEL[o.wall]} 벽 모서리를 넘어요.`);
    if (o.bottom + o.height > oz - shell.lid + EPS) add(`open-top:${o.id}`, "fail", `${o.name}: 벽 위로 ${r1(o.bottom + o.height - (oz - shell.lid))}mm 넘어요.`);
  }

  const impossible = checks.some((c) => c.impossible);
  let needInner: Vec3 | undefined;
  if (impossible && body.items.length) {
    // 가장 큰 부품이 들어가고, 부품 합이 빈 자리의 FILL_WARN 이하가 되는 가장 작은 안쪽 크기(지금 비율을 지키며 키운다)
    const pad = Math.max(...body.items.map(clearanceOf));
    const grow = fill != null && fill > FILL_WARN ? Math.cbrt(fill / FILL_WARN) : 1;
    const biggest = [0, 1, 2].map((k) => Math.max(...body.items.map((i) => i.size[k])));
    needInner = [0, 1, 2].map((k) => Math.ceil(Math.max(inner.size[k] * grow, biggest[k] + (k < 2 ? 2 * pad : pad)))) as Vec3;
  }
  const status: BodyFit["status"] = impossible ? "impossible" : checks.some((c) => c.level === "fail") ? "fail" : checks.length ? "warn" : "ok";
  return { bodyId: body.id, status, checks, fill, ...(needInner ? { needInner } : {}) };
}

function portCheck(body: ShapeBody, item: ShapeItem, b: Box, half: Vec3, top: number, add: Add) {
  const port = item.port!;
  const wall = WALL_LABEL[port.wall];
  if (port.wall === "top") {
    const gap = top - b.max[2];
    if (gap > PORT_REACH + EPS) add(`port-far:${item.id}`, "warn", `${item.name}: 뚜껑에서 ${r1(gap)}mm 아래예요.`, [item.id]);
    const [w, d] = [port.width ?? item.size[0], port.height ?? item.size[1]];
    const hit = body.openings.some((o) => o.wall === "top" && o.x - o.width / 2 <= item.at[0] - w / 2 + EPS && o.x + o.width / 2 >= item.at[0] + w / 2 - EPS && o.y - o.depth / 2 <= item.at[1] - d / 2 + EPS && o.y + o.depth / 2 >= item.at[1] + d / 2 - EPS);
    if (!hit) add(`port-closed:${item.id}`, "fail", `${item.name}: 뚜껑 구멍이 없어요.`, [item.id], false, `구멍 자리: x ${r1(item.at[0])}, y ${r1(item.at[1])}, ${r1(w)}×${r1(d)}mm 이상`);
    return;
  }
  const along = port.wall === "front" || port.wall === "back" ? 0 : 1;
  const gap = port.wall === "front" ? half[1] - b.max[1] : port.wall === "back" ? b.min[1] + half[1] : port.wall === "right" ? half[0] - b.max[0] : b.min[0] + half[0];
  if (gap > PORT_REACH + EPS) add(`port-far:${item.id}`, "fail", `${item.name}: ${wall} 벽에서 ${r1(gap)}mm 떨어져요.`, [item.id]);
  const [w, h] = [port.width ?? item.size[along], port.height ?? item.size[2]];
  const [u0, u1, z0, z1] = [item.at[along] - w / 2, item.at[along] + w / 2, item.at[2] + (item.size[2] - h) / 2, item.at[2] + (item.size[2] + h) / 2];
  const side = body.openings.filter((o): o is Extract<ShapeOpening, { offset: number }> => o.wall === port.wall);
  const hit = side.some((o) => o.offset - o.width / 2 <= u0 + EPS && o.offset + o.width / 2 >= u1 - EPS && o.bottom <= z0 + EPS && o.bottom + o.height >= z1 - EPS);
  if (!hit) add(`port-closed:${item.id}`, "fail", side.length ? `${item.name}: ${wall} 구멍이 어긋나요.` : `${item.name}: ${wall} 구멍이 없어요.`, [item.id], false, `구멍 자리: offset ${r1(item.at[along])}, bottom ${r1(z0)}, ${r1(w)}×${r1(h)}mm 이상`);
}

/** 기록 전체의 검사. units는 회로에 있는 장치들: 어느 몸체에도 없는 장치를 알려 준다 */
export function checkShape(record: ShapeRecord, units: Array<{ id: string; name: string }> = []): FitReport {
  const bodies = record.bodies.map(checkBody);
  const checks = bodies.flatMap((b) => b.checks);
  const placed = new Set(record.bodies.flatMap((b) => b.unitIds));
  if (placed.size) for (const u of units) if (!placed.has(u.id)) checks.push({ id: `unit:${u.id}`, level: "warn", impossible: false, bodyId: "", items: [], message: `${u.name}: 몸체가 없어요.` });
  const rank = { ok: 0, warn: 1, fail: 2, impossible: 3 } as const;
  const status = bodies.reduce<BodyFit["status"]>((s, b) => (rank[b.status] > rank[s] ? b.status : s), checks.length ? "warn" : "ok");
  const [impossible, fail, warn] = [checks.filter((c) => c.impossible).length, checks.filter((c) => c.level === "fail" && !c.impossible).length, checks.filter((c) => c.level === "warn").length];
  const summary = status === "ok" ? "다 들어가요" : [impossible ? `안 들어감 ${impossible}` : "", fail ? `고칠 것 ${fail}` : "", warn ? `살필 것 ${warn}` : ""].filter(Boolean).join(" · ");
  return { status, bodies, checks, summary };
}

/** 도구 응답에 넣는 글. 안 되는 것 → 고칠 것 → 살필 것 순서 */
export function fitBrief(record: ShapeRecord, report: FitReport): string {
  const nameOf = (id: string) => record.bodies.find((x) => x.id === id)?.name ?? "";
  const lines = [`맞음새: ${report.summary}`];
  const sorted = [...report.checks].sort((a, b) => Number(b.impossible) - Number(a.impossible) || (a.level === b.level ? 0 : a.level === "fail" ? -1 : 1));
  for (const c of sorted.slice(0, 24)) lines.push(`- [${c.impossible ? "안 들어감" : c.level === "fail" ? "고칠 것" : "살필 것"}] ${nameOf(c.bodyId) ? `${nameOf(c.bodyId)} · ` : ""}${c.message}${c.hint ? ` (${c.hint})` : ""}`);
  for (const b of report.bodies) if (b.needInner) lines.push(`- ${nameOf(b.bodyId)}: 안쪽이 ${b.needInner.join("×")}mm쯤은 돼야 해요(어림).`);
  return lines.join("\n");
}
