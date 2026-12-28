import { meshSize } from "../shape-mesh";
import { shellMesh } from "../shape/record";
import { z } from "zod";
import { mutateProject } from "../local-project-store";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";
import { checkShape, fitBrief } from "../shape/fit";
import { BEDS, PRINT_MODEL, durationText, gramsText, type PrintFact } from "../shape/print-estimate";
import { projectShape } from "../shape/print-service";
import { filamentReport, reportText } from "../filament/report";
import { ShapeRecordInput, assemblyBrief, buildShapeRecord, outerSize, sizeText, toMockupSpec } from "../shape/record";

// 외형 기록 도구: 모양을 한 군데(외형 기록)에만 적고, 맞음새와 출력 정보를 서버가 잰다.
//   set_shape_record  몸체·안 부품·구멍을 저장하고 맞음새를 돌려준다
//   get_shape_record  지금 기록(없으면 옛 자리에서 읽어 온 어림)과 맞음새, 조립 가이드용 줄
//   get_print_facts   뽑을 조각마다 크기·판에 올라가는지·무게·시간

const v3 = { type: "array", minItems: 3, maxItems: 3, items: { type: "number" } };
const WALLS = ["front", "back", "left", "right"];

const bodySchema = { type: "object", additionalProperties: false, required: ["id", "name", "shell"], properties: {
  id: { type: "string", description: "짧은 영문 id (예: remote, base)" },
  name: { type: "string", description: "사람이 부르는 이름 (예: 리모컨, 받침대)" },
  unitIds: { type: "array", items: { type: "string" }, description: "이 몸체에 들어가는 장치의 id (get_project의 units). 장치가 따로 떨어져 있으면 몸체도 따로 만든다" },
  shell: { type: "object", description: "껍데기. box: { kind, size:[x,y,z] 뚜껑까지 포함한 바깥 크기, wall, floor, lid(뚜껑 두께, 없으면 0), radius? } · cylinder: { kind, diameter, height, wall, floor, lid } · mesh: { kind, uploadId(list_shape_uploads의 id) 또는 pieceId(set_body_shapes 조각 id), size, rotation?[x,y,z] 도 }", required: ["kind"], properties: { kind: { type: "string", enum: ["box", "cylinder", "mesh"] }, size: v3, diameter: { type: "number" }, height: { type: "number" }, wall: { type: "number" }, floor: { type: "number" }, lid: { type: "number" }, radius: { type: "number" }, uploadId: { type: "string" }, pieceId: { type: "string" }, rotation: v3 } },
  items: { type: "array", maxItems: 40, description: "안에 놓는 실물 부품", items: { type: "object", additionalProperties: false, required: ["id", "name", "size", "at"], properties: {
    id: { type: "string" }, name: { type: "string" }, kind: { type: "string", enum: ["board", "battery", "connector", "display", "sensor", "actuator", "other"] },
    size: { ...v3, description: "놓인 그대로의 감싸는 크기 [x,y,z] mm" }, at: { ...v3, description: "부품 바닥 가운데의 자리 [x,y,z] mm. 원점은 몸체 바깥 바닥의 가운데, x 오른쪽, y 앞, z 위. 바닥에 놓으면 z = floor" },
    basis: { type: "string", enum: ["measured", "datasheet", "assumed"], description: "치수의 근거" },
    clearance: { type: "number", description: "둘레에 비워 둘 틈 mm (없으면 종류별 기본값: 전지 1.5, 보드 1)" },
    port: { type: "object", additionalProperties: false, required: ["wall"], description: "바깥에서 꽂거나 보거나 눌러야 하면: 어느 벽(뚜껑은 top)으로 내다보는지. 그 벽에 구멍이 없으면 검사가 알려 준다", properties: { wall: { type: "string", enum: [...WALLS, "top"] }, width: { type: "number" }, height: { type: "number" } } },
    ref: { type: "string", description: "회로의 부품 이름(REF)" }, catalogId: { type: "string" }
  } } },
  openings: { type: "array", maxItems: 24, description: "구멍. 옆벽: { id, name, wall, offset(벽 가운데에서 옆으로), bottom(바깥 바닥에서 아랫변), width, height } · 뚜껑: { id, name, wall:\"top\", x, y, width, depth }", items: { type: "object", required: ["id", "wall", "width"], properties: { id: { type: "string" }, name: { type: "string" }, wall: { type: "string", enum: [...WALLS, "top"] }, offset: { type: "number" }, bottom: { type: "number" }, width: { type: "number" }, height: { type: "number" }, x: { type: "number" }, y: { type: "number" }, depth: { type: "number" } } } },
  printable: { type: "boolean", description: "3D 프린터로 뽑는 몸체인지 (기성품 통·천이면 false)" },
  material: { type: "string" }, count: { type: "integer", description: "같은 것을 몇 개 만드는지" },
  basis: { type: "string", enum: ["design", "sketch"], description: "sketch = 아직 어림" }, color: { type: "string", description: "#RRGGBB" }
} };

const factLine = (f: PrintFact) => `- ${f.name}${f.count > 1 ? ` ×${f.count}` : ""}: ${sizeText(f.sizeMm)} · ${f.beds.map((b) => `${b.name}판 ${b.fit === "flat" ? "됨" : b.fit === "turn" ? "눕히면 됨" : "안 됨"}`).join(", ")} · ${gramsText(f.grams.low)}~${gramsText(f.grams.high)} · ${durationText(f.minutes.low)}~${durationText(f.minutes.high)}(빠른 프린터 ${durationText(f.fastMinutes)})${f.supports ? " · 받침 필요" : ""} · ${f.source === "mesh" ? "제작 파일에서 잼" : "치수에서 어림"}`;

export const tools: ToolDefinition[] = [
  {
    name: "set_shape_record", title: "외형 기록 저장 (몸체 · 안 부품 · 구멍)",
    description: "물건의 모양을 한 군데에 적는다. 손에 따로 잡히는 물건 하나가 몸체 하나다: 장치가 둘(리모컨과 본체)이면 몸체도 둘로 넣는다. 한 상자로 합치지 않는다. 몸체마다 실제 치수(mm)의 껍데기와, 안에 놓을 부품(보드·전지·단자)의 크기와 자리, 벽과 뚜껑의 구멍을 넣는다. 서버가 맞음새를 잰다: 어느 방향으로도 안 들어가는 부품, 벽에 박히거나 서로 겹치는 부품, 단자 구멍이 없거나 어긋난 곳, 모자란 틈. '안 들어감'이 있으면 껍데기를 키우거나 부품을 바꿔 다시 저장한다. 사용자 화면의 목업(3D)과 출력 정보가 이 기록에서 바로 나온다. 아이디어 단계('설계 받기' 전)에도 쓸 수 있고, 치수가 어림이면 basis를 sketch로 둔다. 부품 치수를 지어내지 않는다: 부품 카드나 사용자가 잰 값을 쓰고, 추정이면 basis를 assumed로 둔다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "bodies"], properties: { projectId: projectIdSchema, bodies: { type: "array", minItems: 1, maxItems: 12, items: bodySchema } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: z.string().uuid() }).passthrough().safeParse(input);
      if (!parsed.success) throw new ToolError("projectId를 확인해 주세요.");
      const { projectId, ...rest } = parsed.data;
      const body = ShapeRecordInput.safeParse(rest);
      if (!body.success) throw new ToolError(`외형 기록을 받지 못했어요:\n${body.error.issues.slice(0, 8).map((i) => `- ${i.path.join(".") || "(입력)"}: ${i.message}`).join("\n")}`);
      const project = await kit.ownedProject(projectId, context);
      const built = buildShapeRecord(body.data, new Date().toISOString());
      if (!built.record) throw new ToolError(`외형 기록을 받지 못했어요:\n${built.errors.map((e) => `- ${e}`).join("\n")}`);
      const record = built.record;
      // 가리키는 파일의 실제 크기로 맞춘다. 찾지 못해도 적힌 크기로 저장하고 알린다
      const notes: string[] = [];
      for (const b of record.bodies) if (b.shell.kind === "mesh") {
        const ref = shellMesh(b.shell)!, real = meshSize(project, ref);
        if (real) b.shell.size = real.map((v) => Math.round(v * 100) / 100) as typeof b.shell.size;
        else notes.push(`${b.name}: ${ref.from === "piece" ? "만든 조각" : "올린 외형 파일"} '${ref.id}'을 찾지 못해 적힌 크기로 자리만 잡았어요. 모양은 검사하지 않음.`);
      }
      const units = (project.build?.blueprint?.units ?? []).map((u) => ({ id: u.id, name: u.name }));
      const report = checkShape(record, units);
      const updated = await mutateProject(projectId, (p) => {
        p.shapeRecord = record;
        // 정밀 목업을 따로 손으로 짜 둔 것이 없으면 이 기록에서 만든다(겹침 검사·STL·SCAD가 같은 모양을 읽는다)
        if (!p.preciseMockup || p.preciseMockup.source === "shape_record") p.preciseMockup = { ...toMockupSpec(record, `${p.name} 외형`), source: "shape_record" };
      });
      const sizes = record.bodies.map((b) => `${b.name} ${sizeText(outerSize(b.shell))}`).join(" · ");
      const result = kit.stored(updated, context, `외형 기록을 저장했어요: 몸체 ${record.bodies.length}개 (${sizes}).\n${fitBrief(record, report)}${notes.length ? `\n확인 필요:\n${notes.map((x) => `- ${x}`).join("\n")}` : ""}\n사용자 화면의 목업에 바로 보여요. 출력 크기·무게·시간은 get_print_facts로 읽어요. 대화에서는 바뀐 점만 한 줄로 말해요.`);
      return { ...result, data: { ...(result.data as object), shape: { bodies: record.bodies.length, fit: report } } };
    }
  },
  {
    name: "get_shape_record", title: "외형 기록과 맞음새 읽기",
    description: "지금의 외형 기록(몸체·안 부품·구멍)과 맞음새 검사를 읽는다. 따로 저장한 기록이 없으면 정밀 목업이나 완성품 형태에서 읽어 온 어림을 주고(source로 알린다), 서로 떨어진 덩어리는 몸체를 나눠 준다. 조립 가이드를 쓸 때는 assembly의 줄(몸체마다 무엇을 어디에 넣는지)을 그대로 따른다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema } },
    annotations: { readOnlyHint: true },
    run: async (input, context) => {
      const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(input);
      const project = await kit.ownedProject(projectId, context);
      const shape = await projectShape(project);
      if (!shape.record || !shape.fit) return { text: "외형 기록이 아직 없어요. set_shape_record로 몸체와 안 부품을 넣어 주세요.", data: { source: "none", record: null } };
      const from = shape.source === "record" ? "저장한 기록" : shape.source === "precise_mockup" ? "정밀 목업에서 읽어 온 어림" : "완성품 형태에서 읽어 온 어림";
      return { text: `외형 기록 (${from}): 몸체 ${shape.record.bodies.length}개.\n${shape.record.bodies.map((b) => `- ${b.name}: ${sizeText(outerSize(b.shell))} · 부품 ${b.items.length}개 · 구멍 ${b.openings.length}개`).join("\n")}\n${fitBrief(shape.record, shape.fit)}`, data: { source: shape.source, record: shape.record, fit: shape.fit, assembly: assemblyBrief(shape.record) } };
    }
  },
  {
    name: "get_print_facts", title: "출력 정보 읽기 (크기 · 판 · 무게 · 시간)",
    description: `메이커스페이스를 예약하기 전에 사용자가 알아야 하는 것을 읽는다. 뽑을 조각마다 감싸는 크기, 흔한 프린터 판(${BEDS.map((b) => b.size.join("×")).join(", ")}mm)에 올라가는지, 필라멘트 무게, 걸리는 시간이 온다. 제작 파일(메시)이 있으면 그 부피·겉넓이·높이에서 재고, 없으면 치수에서 어림한다. 슬라이서를 돌린 값이 아니라 어림이다(가정: 노즐 ${PRINT_MODEL.nozzleMm}mm, 층 ${PRINT_MODEL.layerMm}mm, 벽 2줄, 속 채움 ${PRINT_MODEL.infill * 100}%, PLA. 오차: 무게 ±${PRINT_MODEL.gramsError * 100}%, 시간 −25%~+40%). 사용자에게는 범위로 말하고, 정확한 값은 슬라이서에서 확인하라고 한 줄로 덧붙인다. 숫자를 표로 다시 적지 않는다(화면에 보인다). 필라멘트(색)마다의 조각·시간·무게·판 수, 색 교체 횟수, 예약 시간에 맞춘 나누기도 함께 온다: 메이커스페이스에서는 색별 시간이 중요하니 그것부터 말한다.`,
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema } },
    annotations: { readOnlyHint: true },
    run: async (input, context) => {
      const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(input);
      const project = await kit.ownedProject(projectId, context);
      const shape = await projectShape(project);
      if (!shape.facts.length || !shape.totals) return { text: "뽑을 조각이 아직 없어요. set_shape_record로 몸체를 넣으면 출력 정보가 나와요.", data: { facts: [], totals: null } };
      const t = shape.totals;
      const own = shape.ownBed ? `\n등록한 프린터 판 ${shape.ownBed.size.join("×")}mm: ${shape.facts.map((f) => `${f.name} ${shape.ownBed!.fits[f.id] === "flat" ? "됨" : shape.ownBed!.fits[f.id] === "turn" ? "눕히면 됨" : "안 됨"}`).join(", ")}` : "";
      const colors = filamentReport(project, shape.facts, shape.ownBed?.size ?? null);
      return { text: `출력 정보 (어림): 조각 ${t.pieces}개 · ${gramsText(t.grams.low)}~${gramsText(t.grams.high)} · 보통 프린터 ${durationText(t.minutes.low)}~${durationText(t.minutes.high)}, 빠른 프린터 약 ${durationText(t.fastMinutes)}${t.supports ? " · 받침 필요한 조각 있음" : ""}\n${shape.facts.map(factLine).join("\n")}${own}\n\n${reportText(project, colors)}`, data: { colors, source: shape.source, facts: shape.facts, totals: t, ownBed: shape.ownBed, model: PRINT_MODEL } };
    }
  }
];
