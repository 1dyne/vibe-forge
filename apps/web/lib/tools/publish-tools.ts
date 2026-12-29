import { z } from "zod";
import { CodeError } from "../code-space/ops";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";
import { currentVault } from "../vault";
import { PublishError } from "../web-publish/bundle";
import { NeedsPerson, publish } from "../web-publish/service";

// 웹 화면을 https 주소에 올려 휴대폰에 앱으로 설치하게 한다. 처리는 lib/web-publish/service.ts.

export const GUIDE_SECTION = `## 웹 화면을 주소에 올리고 휴대폰 앱으로 설치하기 (publish_web_app)
- web/ 아래의 웹 화면(HTML·JS·CSS)을 사용자의 Cloudflare 계정에 올려 https 주소를 만든다. 그 주소를 휴대폰으로 열면 홈 화면에 앱(PWA)으로 설치된다. HTML 파일을 내려받아 여는 것으로는 설치되지 않으니, 휴대폰에서 쓸 화면이면 파일 전달이 아니라 이 길로 안내한다. 터미널·Node.js·저장소 만들기를 시키지 않는다.
- Cloudflare 연결과 첫 올리기, 주소 내리기는 사람이 '작업 화면'의 '휴대폰 앱'에서 누른다. 한 번 올린 뒤에는 사용자가 고쳐 달라거나 올려 달라고 한 변경을 다 쓰고 확인한 다음 이 도구로 같은 주소에 다시 올린다. 부탁받지 않은 변경은 올리지 않는다.
- 열쇠(토큰)를 대화에 붙여 달라고 하지 않는다. 화면의 칸에만 넣는다.
- 올릴 화면은 한 폴더에 모으고(web/<이름>/index.html), 부르는 파일은 상대 주소(./app.js)로 적는다. 매니페스트·앱 그림·오프라인 저장은 없으면 서버가 채운다. 직접 만들었으면 그대로 둔다. 바깥 CDN도 올린 주소에서는 된다(미리보기에서만 막힌다).
- 주소를 아는 사람은 누구나 열 수 있다. 개인 기록이나 열쇠를 파일에 넣지 않는다. 기록은 그 휴대폰 안(IndexedDB 등)에 둔다.
- 아이폰·아이패드의 브라우저는 USB·블루투스 기기에 연결하지 못한다. 기기를 직접 이어야 하는 화면이면 안드로이드 크롬이나 PC라고 먼저 말한다.
`;

export const tools: ToolDefinition[] = [{
  name: "publish_web_app", title: "웹 화면을 주소에 다시 올리기",
  description: "작업 공간의 웹 화면을 사용자의 Cloudflare 계정에 올려 https 주소(휴대폰에 앱으로 설치)로 만든다. 사용자가 올려 달라고 했거나 올린 화면을 고쳐 달라고 했을 때만 부른다. 연결과 첫 올리기는 사람이 화면에서 누른다: 아직이면 needsPerson과 안내가 돌아온다.",
  inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema, page: { type: "string", description: "올릴 HTML 파일. 예: web/index.html. 없으면 전에 올린 화면" } } },
  run: async (input, context) => {
    const parsed = z.object({ projectId: z.string().uuid(), page: z.string().max(200).optional() }).strict().parse(input);
    const project = await kit.ownedProject(parsed.projectId, context);
    const vault = currentVault();
    if (!vault || !project.codeSpace) throw new ToolError("올릴 웹 화면이 아직 없어요. 먼저 code_write로 web/ 아래에 화면을 만들어 주세요.");
    try {
      const { app, live, notes, same } = await publish({ projectId: parsed.projectId, ownerId: context.user.id, vault }, { entry: parsed.page, by: "ai" });
      return { text: `${same ? "같은 내용을 다시 올렸어요" : "새 내용을 올렸어요"}: ${app.url}\n${live ? "주소가 열리는 것까지 확인했어요. 화면이 제대로 움직이는지는 사람이 봐야 해요." : "올리기는 끝났고 주소가 아직 열리지 않아요. 새 주소는 몇 분 걸릴 수 있어요."}${notes.length ? `\n${notes.join("\n")}` : ""}`, data: { published: true, url: app.url, live, notes } };
    } catch (error) {
      if (error instanceof NeedsPerson) return { text: error.message, data: { published: false, needsPerson: true } };
      if (error instanceof PublishError || error instanceof CodeError) throw new ToolError(error.message);
      throw error;
    }
  }
}];
