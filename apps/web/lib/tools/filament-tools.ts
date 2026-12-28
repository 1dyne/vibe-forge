import { z } from "zod";
import { cleanHex, filamentLine, filamentsOf, projectOwned, type Filament } from "../filament/filament";
import { filamentReport, reportText } from "../filament/report";
import { applyUse, putOwned, saveOwned, setAsked, setFast, setPrinter, setSlot, type FilamentInput, type UseInput } from "../filament/service";
import { mutateProject } from "../local-project-store";
import { projectShape } from "../shape/print-service";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";

// 가진 필라멘트와 조각마다의 색을 적는 도구. 규칙과 계산은 lib/filament에 있다.

const Input = z.object({
  projectId: z.string().uuid(),
  asked: z.enum(["known", "unknown"]).optional(),
  owned: z.array(z.object({ id: z.string().max(40).optional(), material: z.string().max(40).optional(), colorName: z.string().max(40).optional(), hex: z.string().max(20).nullable().optional(), diameterMm: z.number().min(0.5).max(10).nullable().optional(), gramsLeft: z.number().min(0).max(100_000).nullable().optional(), translucent: z.boolean().optional(), brand: z.string().max(40).optional(), note: z.string().max(120).optional(), bambu: z.string().max(60).optional() }).strict()).max(40).optional(),
  remove: z.array(z.string().max(40)).max(80).optional(),
  use: z.array(z.object({ piece: z.string().trim().min(1).max(120), filament: z.string().max(80).nullable() }).strict()).max(60).optional(),
  slotMinutes: z.number().min(10).max(10_080).nullable().optional(),
  fastPrinter: z.boolean().optional(),
  printer: z.string().max(80).nullable().optional()
}).strict();

const S = { type: "string" }, N = { type: ["number", "null"] };
export const tools: ToolDefinition[] = [{
  name: "set_filaments", title: "필라멘트 적기",
  description: "사람이 가진 필라멘트(모든 프로젝트가 함께 쓴다), 조각마다 쓸 필라멘트, 예약 시간을 적고 색별 시간·무게를 돌려준다. owned에는 사람이 가지고 있다고 말한 것만 넣는다. 재질과 색은 말한 그대로 적고, 모르는 칸은 비운다. 가진 것에 없는 색을 쓰자고 할 때는 use에만 적는다('살 것'이 된다).",
  inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: {
    projectId: projectIdSchema,
    asked: { type: "string", enum: ["known", "unknown"], description: "known=읽어 준 목록을 사람이 맞다고 했다, unknown=모른다고 했다(회색으로 둔다)" },
    owned: { type: "array", description: "더하거나 고칠 것만. 보낸 칸만 바뀐다", items: { type: "object", properties: { id: S, material: { type: "string", description: "PLA, PETG, TPU 95A …" }, colorName: S, hex: { type: ["string", "null"], description: "#RRGGBB" }, diameterMm: N, gramsLeft: N, translucent: { type: "boolean" }, brand: S, note: S, bambu: { type: "string", description: "뱀부 스튜디오 이름(Bambu PLA Matte). 비우면 브랜드+재질에서 읽는다" } } } },
    remove: { type: "array", items: S, description: "지울 id" },
    use: { type: "array", items: { type: "object", required: ["piece", "filament"], properties: { piece: { type: "string", description: "조각 id나 하우징 부위 id" }, filament: { type: ["string", "null"], description: "이름(흰색 PLA)이나 id. null이면 비운다" } } } },
    slotMinutes: { ...N, description: "한 번 예약하는 시간(분)" },
    fastPrinter: { type: "boolean", description: "Bambu Lab처럼 빠른 프린터로 뽑으면 true" },
    printer: { type: "string", description: "프린터 기종과 노즐(Bambu Lab X2D 0.4). 뱀부면 3MF가 기종·필라멘트까지 잡혀 열린다" }
  } },
  run: async (input, context) => {
    const { projectId, asked, owned, remove, use, slotMinutes, fastPrinter, printer } = Input.parse(input), project = await kit.ownedProject(projectId, context);
    const badHex = (owned ?? []).filter((f) => f.hex && !cleanHex(f.hex)).map((f) => f.hex);
    const nameless = (owned ?? []).some((f) => !f.id && !f.material?.trim() && !f.colorName?.trim()); if (nameless) throw new ToolError("재질이나 색 이름 가운데 하나는 적어 주세요.");
    let list: Filament[] | null = null, said: string[] = [];
    if (owned?.length || remove?.length) list = await saveOwned(context.user.id, (owned ?? []) as FilamentInput[], remove);
    const updated = await mutateProject(projectId, (p) => {
      if (list) putOwned(p, list);
      if (asked) setAsked(p, asked);
      if (slotMinutes !== undefined) setSlot(p, slotMinutes);
      if (fastPrinter !== undefined) setFast(p, fastPrinter);
      if (printer !== undefined) setPrinter(p, printer);
      if (use?.length) said = applyUse(p, use as UseInput[], "agent");
    });
    const have = projectOwned(updated), state = filamentsOf(updated).asked?.state;
    const lines = [
      have.length ? `가진 필라멘트: ${have.map(filamentLine).join(", ")}.` : "가진 필라멘트가 아직 없어요.",
      ...(owned?.length && !state ? ["이 목록을 읽어 주고 맞는지 물은 뒤, 맞다고 하면 asked: known으로 적어요."] : []),
      ...(state === "unknown" ? ["가진 필라멘트를 모른다고 했어요. 색을 정하지 않은 조각은 회색으로 보여요. 그렇게 말해 주세요."] : []),
      ...(badHex.length ? [`색 값 ${badHex.join(", ")}은 읽지 못해서 색 이름으로 어림했어요. #RRGGBB로 적어요.`] : []), ...said
    ];
    let colors = "";
    try { const shape = await projectShape(updated); colors = reportText(updated, filamentReport(updated, shape.facts, shape.ownBed?.size ?? null)); } catch { colors = "색별 시간은 지금 재지 못했어요."; }
    return kit.stored(updated, context, `필라멘트를 적었어요. ${lines.join("\n")}${colors ? `\n${colors}` : ""}`);
  }
}];

export const GUIDE_SECTION = `## 필라멘트와 색 (set_filaments)
- 3D 출력이 있으면 색을 고르기 전에 가진 필라멘트를 먼저 묻고(재질·색·굵기·남은 양·반투명인지), 읽어 주고 확인받는다. 이미 적힌 것이 있으면 다시 캐묻지 않고 "이걸로 만들까요?"만 묻는다. 모른다고 하면 회색으로 두고 그렇다고 말한다.
- 가진 것을 지어내지 않는다. 메이커스페이스에 필라멘트가 있다고 보지 않는다.
- 색이 정해지면 조각마다 필라멘트를 적는다(set_body_shapes·set_housing_plan의 filament, 또는 set_filaments의 use). 한 물건의 색을 나누려면 색마다 조각을 나눈다.
- 시간은 색별로 말한다. 예약하는 시간을 들으면 slotMinutes로 적고, 색이 바뀌는 데서 나눠 준다. 값은 어림이라 범위로 말한다.`;
