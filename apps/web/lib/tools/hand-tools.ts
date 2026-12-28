import { z } from "zod";
import { gateOpen } from "../analysis";
import type { LocalProject } from "../project-types";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";
import { UPLOAD_LIMITS } from "../uploads/analyze";
import { decode, finishPending, HAND_LIMITS, openAddress, removeHandFile, saveHandFile, takeAddress, takePart, type HandResult } from "../uploads/hand";
import { uploadsBrief } from "../uploads/service";
import { formatName, sizeOf, sizeText, UploadError } from "../uploads/types";

// put_project_file: AI가 만든 파일을 그대로 사람에게 넘긴다. 세 길(웹 안의 AI·커넥터·연결 앱) 모두 쓴다.
// 형식을 고르게 하지 않는다. 받아서 저장하고, 읽을 수 있는 것은 검사해 결과를 붙인다 (lib/uploads/hand.ts).

const Input = z.object({
  projectId: z.string().uuid(),
  filename: z.string().trim().min(1).max(400).optional(),
  what: z.string().trim().max(300).optional(),
  text: z.string().min(1).max(HAND_LIMITS.callChars).optional(),
  base64: z.string().min(1).max(HAND_LIMITS.callChars).optional(),
  part: z.object({ n: z.number().int().min(1).max(HAND_LIMITS.maxParts), of: z.number().int().min(1).max(HAND_LIMITS.maxParts) }).strict().optional(),
  address: z.boolean().optional(),
  sent: z.string().uuid().optional(),
  replace: z.boolean().optional(),
  regionId: z.string().max(24).nullable().optional(),
  originFileId: z.string().max(12).nullable().optional(),
  remove: z.string().trim().min(1).max(200).optional()
}).strict();

function savedText({ upload: u, project, notes, same }: HandResult): string {
  const fit = uploadsBrief(project).find((x) => x.id === u.id)?.fit;
  const found = u.findings.filter((f) => f.severity !== "info");
  return [
    `${same ? "" : u.version ? `바꿔 넣었어요(${u.version}번째): ` : "저장했어요: "}${u.name} · ${formatName(u)} · ${sizeOf(u.bytes)} · id ${u.id}`,
    ...notes,
    ...(u.measure ? [`${sizeText(u.measure.sizeMm)} · ${u.measure.watertight ? "닫힌 면" : `닫히지 않은 면이 있어요(열린 모서리 ${u.measure.openEdges}개)`}${u.measure.shells > 1 ? ` · 덩어리 ${u.measure.shells}개` : ""}`] : u.note ? [u.note] : []),
    ...(found.length ? [`검사에서 나온 것(저장은 했어요. 사람에게도 보여요):`, ...found.slice(0, 8).map((f) => `- ${f.message}${f.fix ? ` → ${f.fix}` : ""}`)] : u.measure ? ["메시 검사에서 문제는 나오지 않았어요. 뽑아서 확인한 것은 아니에요."] : []),
    ...(u.skipped.length ? [`하지 못한 검사: ${u.skipped.slice(0, 4).join(" / ")}`] : []),
    ...(fit && u.measure && project.productForm ? [`들어가는지: ${fit.message}`] : []),
    `사람은 작업대의 '파일'에서 내려받아요${u.measure ? `. 3D로 세우려면 show_concept의 assets에 { asset: "upload/${u.id}" }, 부위의 제작 파일로 쓰려면 link_shape_upload` : ""}. 대화에서는 파일 이름을 글자 그대로 말해 주세요.`
  ].join("\n");
}
const dataOf = (project: LocalProject, id: string) => {
  const u = uploadsBrief(project).find((x) => x.id === id);
  // 도구의 답에는 바로 쓸 값만 돌려준다. 속·가르기 제안 같은 긴 것은 list_shape_uploads에서 읽는다
  return { file: u ? { id: u.id, name: u.name, format: u.format, bytes: u.bytes, sha256: u.sha256, by: u.by, ...(u.what ? { what: u.what } : {}), ...(u.version ? { version: u.version } : {}), ...(u.convertedFrom ? { convertedFrom: u.convertedFrom } : {}), ...(u.originalId ? { originalId: u.originalId } : {}), regionId: u.regionId ?? null, measure: u.measure, findings: u.findings, downloadUrl: u.downloadUrl } : null };
};

export const tools: ToolDefinition[] = [{
  name: "put_project_file", title: "만든 파일 넘기기",
  description: `네가 만든 파일을 사람에게 그대로 넘긴다. STL·3MF·OBJ·GLB·STEP·DXF·SVG·PDF·zip·KiCad·SCAD·CSV 등 형식을 가리지 않는다(실행 파일과 비밀 열쇠만 받지 않는다). STL·3MF·OBJ·GLB는 사람이 올린 외형 파일과 똑같이 치수·닫힌 면·메시 검사를 하고 3D로 보여 준다. 검사에서 문제가 나와도 저장하고 알려 준다. 나머지는 '검사하지 않음'으로 보관한다. 보내는 길: (1) 작은 파일은 text(글 STL·OBJ·SVG·DXF·SCAD)나 base64로 한 번에. (2) 한 번에 다 못 쓰면 part { n, of }로 나눠 같은 filename으로 차례로(순서는 상관없고 24시간 안에). (3) 셸을 쓸 수 있으면 address: true로 한 번 쓰는 주소를 받아 curl로 파일째 보내고, sent로 다시 불러 저장한다. 진짜 STL은 이 길이 맞다. 파일 하나 ${Math.floor(UPLOAD_LIMITS.handFileBytes() / 1_000_000)}MB, 프로젝트 합계 ${Math.floor(UPLOAD_LIMITS.projectBytes() / 1_000_000)}MB·${UPLOAD_LIMITS.perProject()}개. 메시는 ${Math.floor(UPLOAD_LIMITS.fileBytes() / 1_000_000)}MB·삼각형 ${UPLOAD_LIMITS.triangles() / 10000}만 개까지 검사한다. 같은 이름을 고쳐 보낼 때는 replace: true.`,
  inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: {
    projectId: projectIdSchema,
    filename: { type: "string", description: "확장자까지. 한글도 된다 (예: 뚜껑.stl)" },
    what: { type: "string", description: "무엇에 쓰는 파일인지 한 줄. 화면에 보인다" },
    text: { type: "string", description: "글 파일의 내용" },
    base64: { type: "string", description: "바이트를 base64로" },
    part: { type: "object", additionalProperties: false, required: ["n", "of"], properties: { n: { type: "integer" }, of: { type: "integer" } }, description: "나눠 보낼 때: of조각 가운데 n번째(1부터). 이어 붙인 글이 파일이 된다" },
    address: { type: "boolean", description: "true면 파일째 보낼 주소를 받는다(filename만 함께)" },
    sent: { type: "string", description: "주소로 보낸 뒤: 받은 id. 이때 검사하고 저장한다" },
    replace: { type: "boolean", description: "네가 전에 올린 같은 이름의 파일을 바꾼다. id와 이은 부위는 그대로다" },
    regionId: { type: ["string", "null"], description: "이 파일로 만들 하우징 부위 id" },
    originFileId: { type: ["string", "null"], description: "원작의 외형 파일이면 그 id" },
    remove: { type: "string", description: "네가 올린 파일을 지운다(id나 이름). 이것만 보낸다" }
  } },
  run: async (raw, context) => {
    const input = Input.parse(raw);
    const project = await kit.ownedProject(input.projectId, context);
    const linking = input.regionId !== undefined && !gateOpen(project) ? { regionId: undefined, late: "하우징 부위는 '설계 받기' 뒤에 이을 수 있어요. 파일은 저장했어요." } : { regionId: input.regionId, late: "" };
    const save = async (p: LocalProject, filename: string, bytes: Uint8Array) => {
      const result = await saveHandFile(p, { filename, what: input.what, replace: input.replace, regionId: linking.regionId, originFileId: input.originFileId }, bytes);
      if (linking.late) result.notes.push(linking.late);
      return { text: savedText(result), data: dataOf(result.project, result.upload.id) };
    };
    try {
      if (input.remove) { const { name } = await removeHandFile(project, input.remove); return { text: `지웠어요: ${name}` }; }
      if (input.sent) {
        const got = await takeAddress(project, input.sent);
        const result = await save(got.project, input.filename ?? got.name, got.bytes);
        await finishPending(got.project, input.sent);
        return result;
      }
      if (!input.filename) throw new UploadError("filename을 확장자까지 적어 주세요 (예: body.stl).");
      if (input.address) {
        const a = await openAddress(project, input.filename);
        const url = new URL("/api/helper/files", context.dashboardUrl).toString();
        return { text: `파일을 보낼 주소예요. 15분 안에 한 번만 쓸 수 있어요. 네 셸에서 그대로 부르세요(사람에게 시키지 않아요).\n\ncurl -sS --fail-with-body -T '<파일 경로>' -H 'x-dalgrak-file: ${a.token}' ${url}\n\n보낸 뒤 put_project_file을 sent: "${a.id}"로 다시 불러야 검사하고 저장해요. 셸이나 인터넷이 막혀 있으면 base64와 part로 보내 주세요.`, data: { sent: a.id, expiresAt: a.expiresAt } };
      }
      const encoding = input.base64 !== undefined ? "base64" : "text", content = input.base64 ?? input.text;
      if (content === undefined || (input.base64 !== undefined && input.text !== undefined)) throw new UploadError("내용은 text나 base64 가운데 하나로 보내 주세요. 큰 파일은 address: true로 주소를 받아요.");
      if (!input.part || input.part.of === 1) return await save(project, input.filename, decode(encoding, content));
      const got = await takePart(project, { filename: input.filename, encoding, content, n: input.part.n, of: input.part.of });
      if (!got.bytes) return { text: `${input.part.n}/${input.part.of} 조각을 받았어요. 아직 저장하지 않았어요. 남은 조각: ${got.missing.slice(0, 30).join(", ")}${got.missing.length > 30 ? " …" : ""}`, data: { missing: got.missing } };
      const result = await save(got.project, input.filename, got.bytes);
      await finishPending(got.project, got.pendingId);
      return result;
    } catch (error) { if (error instanceof UploadError) throw new ToolError(error.message); throw error; }
  }
}];

export const GUIDE_SECTION = `## 만든 파일 넘기기 (put_project_file)
- 네가 파일을 만들 수 있으면 만들어서 넘긴다. 달그락의 도형·틀로 안 되는 모양도 STL·3MF·STEP을 직접 만들어 put_project_file로 보내면 사람이 3D로 보고 내려받는다. "여기서는 파일을 못 드려요", "직접 올려 주세요"라고 하지 않는다.
- 웹 안의 AI처럼 셸이 없으면 글로 쓸 수 있는 형식(글 STL, OBJ, SVG, DXF, SCAD, CSV)을 text로 보낸다. 답 하나에 쓸 수 있는 글이 정해져 있으니 한 조각을 12,000자 안쪽으로 나눈다. 셸이 있으면 address로 파일째 보낸다.
- 검사에서 나온 것은 숨기지 말고 한 줄로 말하고, 고칠 수 있으면 고쳐 replace: true로 다시 보낸다. 고칠지 말지는 사람이 정한다.
- 바로 보여 주려면 show_concept의 assets에 { asset: "upload/<id>" }로 세우고, 하우징 부위의 제작 파일로 쓰려면 regionId나 link_shape_upload로 잇는다.
- 기판 파일(KiCad·거버)은 있는 것을 붙여 두기만 한다. 달그락은 검사하지 않으니 '검사하지 않음'이라고 그대로 말한다.
- 기기에서 돌릴 코드는 code_write로, 짧은 설계 기록은 log_team_turn으로 남긴다.`;
