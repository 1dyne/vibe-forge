import { z } from "zod";
import { mutateProject } from "../local-project-store";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";
import { BODY_EXAMPLES } from "../body/examples";
import { bodyBrief, bodyStale } from "../body/plan";
import { ShapeError } from "../body/scad-parse";
import { buildDesign, type BodyDraft } from "../body/service";
import type { BodyResult } from "../body/types";
import { regionOutputs } from "../housing";
import { applyUse, takeUses } from "../filament/service";

// 몸체 모양을 대장이 직접 만드는 도구. 정해진 틀이 없다: OpenSCAD 글로 어떤 모양이든 적고, 서버는 만든 덩어리를 그대로 재서 돌려준다.

const vec = z.tuple([z.number().finite(), z.number().finite(), z.number().finite()]), plus = z.tuple([z.number().positive(), z.number().positive(), z.number().positive()]);
const id = z.string().trim().regex(/^[A-Za-z_][A-Za-z0-9_]{0,59}$/, "글에 있는 module 이름을 적어요"), side = z.enum(["+x", "-x", "+y", "-y", "+z", "-z"]);
const Input = z.object({
  projectId: z.string().uuid(),
  source: z.string().max(60_000).optional(),
  edits: z.array(z.object({ find: z.string().min(1), replace: z.string() }).strict()).max(40).optional(),
  pieces: z.array(z.object({ id, name: z.string().trim().min(1).max(40), regionId: z.string().max(80).optional(), material: z.string().max(80).optional(), filament: z.string().max(80).nullable().optional(), print: z.object({ turn: vec.default([0, 0, 0]), note: z.string().max(200).optional(), supports: z.boolean().optional() }).strict().default({ turn: [0, 0, 0] }), minWallMm: z.number().positive().max(10).optional() }).strict()).min(1).max(16).optional(),
  parts: z.array(z.object({ ref: z.string().trim().min(1).max(60), name: z.string().trim().min(1).max(60), sizeMm: plus, atMm: vec, turnDeg: z.number().optional(), module: id.optional(), in: z.string().max(60).optional(), opens: z.array(z.object({ to: side, sizeMm: z.tuple([z.number().positive(), z.number().positive()]).optional(), atMm: vec.optional(), through: z.array(z.string()).max(8).optional() }).strict()).max(6).optional(), pressed: z.object({ by: z.string(), from: side, minMm: z.number(), maxMm: z.number() }).strict().optional() }).strict()).max(60).optional(),
  moves: z.array(z.object({ name: z.string().trim().min(1).max(40), pieces: z.array(z.string()).min(1).max(16), parts: z.array(z.string()).max(30).optional(), kind: z.enum(["turn", "slide"]), axis: vec, atMm: vec.optional(), to: z.number(), pin: z.object({ diameterMm: z.number().positive(), lengthMm: z.number().positive(), what: z.string().max(60).optional() }).strict().optional() }).strict()).max(8).optional(),
  touches: z.array(z.object({ between: z.tuple([z.string(), z.string()]), atMm: vec, sizeMm: plus, maxMm: z.number().min(0).max(5), why: z.string().max(120) }).strict()).max(20).optional(),
  steps: z.array(z.object({ title: z.string().trim().min(1).max(40), action: z.string().trim().min(1).max(300), pieces: z.array(z.string()).max(16).default([]), parts: z.array(z.string()).max(30).optional(), check: z.string().max(160).optional() }).strict()).max(40).optional(),
  note: z.string().max(400).optional(), checkOnly: z.boolean().optional()
}).strict();

const SEV = { blocked: "꼭 고칠 것", warning: "살펴볼 것" } as const;
export function resultText(r: BodyResult, names: Map<string, string>): string {
  return [`조각 ${r.pieces.length}개: ${r.pieces.map((p) => `${names.get(p.id) ?? p.id} ${p.sizeMm.join("×")}mm${p.minWallMm == null ? "" : `, 가장 얇은 벽 ${p.minWallMm}mm`}`).join(" / ")}`,
    r.findings.length ? `고칠 곳 ${r.findings.length}개:\n${r.findings.slice(0, 14).map((f) => `- [${SEV[f.severity]}] ${f.text} ${f.fix}`).join("\n")}${r.findings.length > 14 ? `\n- 그 밖에 ${r.findings.length - 14}개` : ""}` : "고칠 곳이 없어요.",
    ...(r.facts.length ? [`잰 값:\n${r.facts.map((f) => `- ${f}`).join("\n")}`] : []), `재지 않은 것: ${r.unchecked.join(", ")}`].join("\n");
}

// 모든 턴이 읽는 앞부분이라 짧게 적는다. 자세한 형식은 위의 Input이 보고 말해 준다
const V = { type: "array", items: { type: "number" } }, S = { type: "string" }, N = { type: "number" }, LIST = { type: "array", items: S }, SIDE = { type: "string", description: "+x -x +y -y +z -z" };
const obj = (required: string[], properties: Record<string, unknown>) => ({ type: "object", additionalProperties: false, required, properties });
const part = (required: string[], properties: Record<string, unknown>) => ({ type: "object", ...(required.length ? { required } : {}), properties });
const list = (required: string[], properties: Record<string, unknown>, description?: string) => ({ type: "array", ...(description ? { description } : {}), items: part(required, properties) });

export const tools: ToolDefinition[] = [{
  name: "set_body_shapes", title: "몸체 모양 직접 만들기",
  description: `뽑을 조각을 OpenSCAD 글로 직접 만든다. 정해진 틀이 없어 어떤 모양이든 된다: 곡면, 경첩, 걸쇠, 휘는 날, 톱니, 인형 몸. 상자 두 쪽보다 조금이라도 다르면 이것을 쓴다. 저장하면 저절로 만들던 조각을 대신해 3D 보기·STL·만들기에 나온다.
- source: OpenSCAD의 도형·변환·합치기(hull minkowski offset projection 포함)·for·function·module을 다 쓴다. 올린 파일은 import("upload/파일id"). text·use·include는 없다.
- 좌표: 앞에서 볼 때 오른쪽 +x, 앞 -y, 위 +z, mm. 조각마다 module 하나, 다 조립한 자리에 그린다.
- 서버가 덩어리를 재서 떨어진 조각, 얇은 벽, 겹침, 부품 자리, 창 앞, 움직이는 길, 여유를 알려 준다. 문제가 있어도 저장되니 고쳐 다시 부른다. 힘과 내구성은 재지 않는다.
- 처음이면 get_body_shapes의 example을 읽는다. 고칠 때는 edits로 바뀌는 곳만 보낸다. 빼먹은 칸은 저장된 값을 쓴다.`,
  inputSchema: obj(["projectId"], {
    projectId: projectIdSchema, source: S, edits: list(["find", "replace"], { find: { type: "string", description: "저장된 글에 한 번만 나오는 부분" }, replace: S }),
    pieces: list(["id", "name"], { id: { type: "string", description: "module 이름" }, name: S, regionId: { type: "string", description: "대신할 하우징 부위 id. 비우면 전부" }, material: { type: "string", description: "쓰임이 드러나는 재료 (예: 빛이 비치는 반투명)" }, filament: { type: "string", description: "쓸 필라멘트의 이름이나 id. 한 물건의 색을 나누려면 색마다 조각을 나눈다" }, print: part([], { turn: { ...V, description: "판에 놓을 때 돌리는 각도" }, note: S, supports: { type: "boolean" } }), minWallMm: { type: "number", description: "일부러 얇게 한 조각의 벽(기본 1.2)" } }, "뽑을 조각"),
    parts: list(["ref", "name", "sizeMm", "atMm"], { ref: S, name: S, sizeMm: V, atMm: { ...V, description: "가운데 x·y, 바닥 z" }, turnDeg: N, module: { type: "string", description: "상자가 아니면 생김새를 그린 module" }, in: { type: "string", description: "들어가는 조각 id" }, opens: list(["to"], { to: SIDE, sizeMm: { ...V, description: "가로·세로" }, atMm: V, through: LIST }, "밖으로 트일 쪽"), pressed: { ...part(["by", "from", "minMm", "maxMm"], { by: S, from: SIDE, minMm: N, maxMm: N }), description: "닫혔을 때 누르는 조각과 깊이" } }, "안에 넣는 부품. 형태에 있는 것은 서버가 넣는다"),
    moves: list(["name", "pieces", "kind", "axis", "to"], { name: S, pieces: LIST, parts: LIST, kind: { type: "string", enum: ["turn", "slide"] }, axis: V, atMm: V, to: { type: "number", description: "끝까지 움직인 각도나 mm. 0이 그린 자리" }, pin: part(["diameterMm", "lengthMm"], { diameterMm: N, lengthMm: N, what: S }) }, "움직이는 조각"),
    touches: list(["between", "atMm", "sizeMm", "maxMm", "why"], { between: LIST, atMm: V, sizeMm: V, maxMm: N, why: S }, "일부러 겹친 자리(걸쇠·억지 끼움)"),
    steps: list(["title", "action"], { title: S, action: S, pieces: LIST, parts: LIST, check: S }, "조립 차례"),
    note: S, checkOnly: { type: "boolean", description: "저장하지 않고 재기만" }
  }),
  run: async (input, context) => {
    const { projectId, edits, checkOnly, ...given } = Input.parse(input), colors = takeUses(given.pieces, "body"), project = await kit.ownedProject(projectId, context), old = project.bodyDesign;
    let source = given.source ?? old?.source; if (!source) throw new ToolError("모양을 적은 글(source)이 필요해요.");
    for (const e of edits ?? []) { const n = source.split(e.find).length - 1; if (n !== 1) throw new ToolError(`고칠 부분이 글에 ${n}번 나와요. 한 번만 나오게 앞뒤를 더 적어요: ${e.find.slice(0, 80)}`); source = source.replace(e.find, () => e.replace); }
    // 형태에서 가져온 부품은 다시 형태에서 읽는다
    const kept = old && !given.parts ? old.parts.filter((p) => !(project.productForm?.internals ?? []).some((n) => n.ref === p.ref) || p.opens || p.pressed || p.module || p.in) : [];
    const draft: BodyDraft = { source, pieces: (given.pieces ?? old?.pieces ?? []) as BodyDraft["pieces"], parts: (given.parts ?? kept) as BodyDraft["parts"], moves: (given.moves ?? old?.moves ?? []) as BodyDraft["moves"], touches: (given.touches ?? old?.touches ?? []) as BodyDraft["touches"], steps: given.steps ?? old?.steps ?? [], ...(given.note ?? old?.note ? { note: given.note ?? old?.note } : {}) };
    if (!draft.pieces.length) throw new ToolError("뽑을 조각(pieces)을 적어요. id는 글의 module 이름이에요.");
    const twice = draft.pieces.find((p, i) => draft.pieces.findIndex((q) => q.id === p.id) !== i); if (twice) throw new ToolError(`조각 '${twice.id}'가 두 번 적혀 있어요.`);
    let built: Awaited<ReturnType<typeof buildDesign>>;
    try { built = await buildDesign(project, draft); } catch (error) { if (error instanceof ShapeError) throw new ToolError(`모양을 만들지 못했어요. ${error.message}`); throw error; }
    const { design, said } = built, names = new Map(design.pieces.map((p) => [p.id, p.name])), text = `${resultText(design.result, names)}${said.length ? `\necho: ${said.join(" / ")}` : ""}`;
    const lost = [...new Set(draft.pieces.map((p) => p.regionId).filter((r): r is string => !!r && !(project.housing?.regions ?? []).some((x) => x.id === r)))], extra = lost.length ? `\n하우징 계획에 없는 부위예요: ${lost.join(", ")}` : "";
    if (checkOnly) return { text: `재기만 했어요. 저장하지 않았어요.\n${text}${extra}`, data: { bodyDesign: bodyBrief(design) } };
    const updated = await mutateProject(projectId, (p) => { p.bodyDesign = design; if (colors.length) applyUse(p, colors, "agent"); if (p.housing) p.housing = { ...p.housing, regions: p.housing.regions.map((r) => ({ ...r, outputs: regionOutputs(r, p) })) }; });
    return kit.stored(updated, context, `몸체 모양을 저장했어요. 상상하기의 3D 보기와 작업대의 파일에 나와요.\n${text}${extra}\n실제로 뽑아 본 것은 아니에요. 움직이거나 끼우는 조각은 먼저 뽑아 맞춰 보라고 말해요.`);
  }
}, {
  name: "get_body_shapes", title: "몸체 모양 읽기",
  description: "저장된 몸체 모양의 글과 검사 결과를 읽는다. example을 주면 완성된 보기를 준다. 보기는 틀이 아니다.",
  inputSchema: obj(["projectId"], { projectId: projectIdSchema, example: { type: "string", enum: Object.keys(BODY_EXAMPLES), description: "flip_lid: 경첩·걸쇠·스위치 누름쇠. wrist_pod: 곡면 껍데기" } }),
  annotations: { readOnlyHint: true },
  run: async (input, context) => {
    const { projectId, example } = z.object({ projectId: z.string().uuid(), example: z.string().optional() }).strict().parse(input), project = await kit.ownedProject(projectId, context);
    if (example) { const x = BODY_EXAMPLES[example]; if (!x) throw new ToolError(`그런 보기가 없어요. ${Object.keys(BODY_EXAMPLES).join(", ")} 가운데 골라요.`); const { title, shows, ...rest } = x; return { text: `보기: ${title} (${shows}). 부품 크기는 가정한 값이라 실물로 바꿔요. 실제로 뽑아 본 것은 아니에요.\n\`\`\`json\n${JSON.stringify({ ...rest, source: undefined })}\n\`\`\`\n\`\`\`scad\n${x.source}\`\`\``, data: rest }; }
    const d = project.bodyDesign; if (!d) return { text: "직접 만든 몸체 모양이 아직 없어요. set_body_shapes로 만들어요. 보기는 example로 읽어요.", data: { bodyDesign: null } };
    const { result, stamp: _stamp, source, ...rest } = d;
    return { text: `${bodyStale(project) ? "검사한 뒤에 완성품 형태의 부품이 바뀌었어요. set_body_shapes를 다시 불러 재요.\n" : ""}${resultText(result, new Map(d.pieces.map((p) => [p.id, p.name])))}\n\`\`\`json\n${JSON.stringify(rest)}\n\`\`\`\n\`\`\`scad\n${source}\`\`\``, data: { ...rest, source, result } };
  }
}];
