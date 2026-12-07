import { randomUUID } from "node:crypto";
import { z } from "zod";
import { mutateProject } from "../local-project-store";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";
import { addFlash, firmwareBrief, NotesError, toNotes } from "../firmware-notes";
import { boardCatalogId, boardFlashFor, sketchFor } from "../firmware-flash";

// "이 펌웨어는 이렇게 동작해요" 설명과 올린 기록. 업로드 화면과 시리얼 창 옆에 그대로 나온다.

export const GUIDE_SECTION = `## 펌웨어 설명과 올린 기록 (set_firmware_notes · record_firmware_flash)
사람은 시리얼 창에 찍힌 줄이 정상인지 고장인지 모른다. 펌웨어를 만들거나 고칠 때마다 set_firmware_notes로 "이 펌웨어가 하는 일"을 구조 데이터로 남긴다. 화면은 이것을 업로드 화면과 시리얼 창 옆에 보여 주고, 시리얼에 들어온 줄 옆에 그 뜻을 붙인다.
- summary: 한두 문장. onBoot: 켜면 순서대로 일어나는 일(사람 눈에 보이는 것 위주: "LED가 파랗게 한 번 깜빡여요").
- serialLines: 시리얼에 찍히는 줄의 모양(pattern)과 뜻(meaning), 종류(normal·warning·fault). 숫자 자리는 아무 숫자로, <무엇>·* 는 아무 글자로 맞춰 본다. fault 줄에는 사람이 할 다음 동작(next) 하나를 꼭 적는다.
- normal: 정상이면 보이는 것. faults: 고장 신호(sign) → 뜻(meaning) → 다음 동작(next).
- version은 소스의 #define FW_VERSION "x.y.z"와 같게 쓴다. 소스에 버전을 꼭 넣는다(올린 기록이 버전을 소스에서 읽는다). baud는 Serial.begin 숫자.
- 테스트 계획(set_test_plan)의 expect.serial은 이 serialLines의 pattern과 같은 말로 쓴다. 화면은 기대 줄이 나왔는지 표시만 하고, 통과는 사람이 버튼으로 정한다.
- 사람이 "Arduino IDE로 올렸어요"라고 말하면 record_firmware_flash로 기록한다(버전을 모르면 null). 화면에서 올리면 화면이 스스로 기록한다.
- 원작 펌웨어를 그대로 쓰는 프로젝트(get_project의 firmware.original이 있음): 달그락이 펌웨어를 새로 만들지 않는다. 화면의 펌웨어 올리기에 원작의 저장소 경로·빌드 방법·넣을 설정 값·버전과 커밋이 보이고, 사람은 원작의 방법(PlatformIO 등)으로 자기 컴퓨터에서 빌드해 올린다. 달그락 서버는 원작 코드를 가져오거나 보관하지 않는다. set_firmware_notes에는 원작 펌웨어가 하는 일을 네가 원작에서 읽은 대로 적고(읽지 못한 줄은 지어내지 않는다), 사람이 올렸다고 말하면 record_firmware_flash에 source original과 그 커밋(commit)을 적는다.
`;

const FlashInput = z.object({ projectId: z.string().uuid(), version: z.string().trim().min(1).max(32).nullable(), ok: z.boolean(), note: z.string().max(300).optional(), source: z.enum(["original", "generated"]).optional(), commit: z.string().trim().min(1).max(80).optional() }).strict();

export const tools: ToolDefinition[] = [
  {
    name: "set_firmware_notes", title: "이 펌웨어가 하는 일 (켜지면·시리얼 줄·정상·고장 신호)",
    description: "펌웨어마다 사람이 업로드 화면과 시리얼 창 옆에서 볼 설명을 남긴다: summary, version(소스의 FW_VERSION), baud, onBoot(켜면 순서대로 일어나는 일), serialLines(줄 모양 pattern·뜻 meaning·kind normal|warning|fault·fault면 next 필수), normal(정상이면 보이는 것), faults(sign·meaning·next). 덮어쓴다. 해요체로 쓴다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "summary", "onBoot", "serialLines", "normal", "faults"], properties: {
      projectId: projectIdSchema,
      summary: { type: "string" },
      version: { type: ["string", "null"], description: "소스의 #define FW_VERSION 값" },
      baud: { type: ["integer", "null"], description: "Serial.begin 숫자" },
      onBoot: { type: "array", items: { type: "string" } },
      serialLines: { type: "array", items: { type: "object", additionalProperties: false, required: ["pattern", "meaning", "kind"], properties: { pattern: { type: "string", description: "예: weight=12.3 g (숫자는 아무 숫자로 맞춘다)" }, meaning: { type: "string" }, kind: { type: "string", enum: ["normal", "warning", "fault"] }, next: { type: "string", description: "fault면 필수: 사람이 할 다음 동작 하나" } } } },
      normal: { type: "array", items: { type: "string" } },
      faults: { type: "array", items: { type: "object", additionalProperties: false, required: ["sign", "meaning", "next"], properties: { sign: { type: "string" }, meaning: { type: "string" }, next: { type: "string" } } } }
    } },
    run: async (input, context) => {
      const { projectId, ...rest } = (input ?? {}) as { projectId?: unknown };
      const id = z.string().uuid().parse(projectId);
      const project = await kit.ownedProject(id, context);
      let notes;
      try { notes = toNotes(rest); } catch (error) { if (error instanceof NotesError) throw new ToolError(error.message); throw error; }
      // 원작 펌웨어를 쓰면 달그락의 소스가 기준이 아니다(버전은 원작의 것)
      const sketch = project.firmware?.original ? null : sketchFor(project);
      const warn = sketch?.version && notes.version && sketch.version !== notes.version ? `\n주의: 소스의 FW_VERSION(${sketch.version})과 적은 version(${notes.version})이 달라요. 같게 맞춰 주세요.` : sketch && !sketch.version ? "\n주의: 펌웨어 소스에 #define FW_VERSION \"…\"이 없어요. 넣어 두면 올린 기록에 버전이 남아요." : "";
      const updated = await mutateProject(id, (p) => {
        p.firmware = { ...(p.firmware ?? { flashes: [] }), notes };
        p.messages.push({ id: randomUUID(), role: "assistant", agent: "sw", channel: "main", text: `펌웨어${notes.version ? ` ${notes.version}` : ""}가 하는 일을 적었어요.\n\n${notes.summary}\n\n'테스트'의 업로드 화면과 시리얼 창 옆에서 볼 수 있어요.`, createdAt: notes.updatedAt, shared: true });
      });
      return kit.stored(updated, context, `펌웨어 설명을 저장했어요(시리얼 줄 ${notes.serialLines.length}개, 고장 신호 ${notes.faults.length}개).${warn}`);
    }
  },
  {
    name: "record_firmware_flash", title: "펌웨어를 올린 기록 (사람이 말해 준 것)",
    description: "사람이 Arduino IDE 등으로 직접 올렸다고 말했을 때 버전과 성공 여부를 남긴다. 사람이 말하지 않은 업로드는 적지 않는다. 버전을 모르면 null. 원작 펌웨어를 원작의 방법으로 빌드해 올렸으면 source를 original로, 올린 커밋·태그를 commit에 적는다(생략하면 설계에 적힌 원작 커밋).",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "version", "ok"], properties: { projectId: projectIdSchema, version: { type: ["string", "null"] }, ok: { type: "boolean" }, note: { type: "string" }, source: { type: "string", enum: ["original", "generated"], description: "original=원작 펌웨어, generated=달그락이 만든 펌웨어. 원작 펌웨어를 쓰는 프로젝트에서 생략하면 original" }, commit: { type: "string", description: "원작 펌웨어의 커밋·태그" } } },
    run: async (input, context) => {
      const parsed = FlashInput.parse(input) as z.infer<typeof FlashInput>;
      const project = await kit.ownedProject(parsed.projectId, context);
      const board = boardFlashFor(boardCatalogId(project))?.boardName ?? project.build?.blueprint.board ?? "보드 미정";
      // 원작 펌웨어를 쓰는 프로젝트: 무엇을 올렸는지(원작/달그락)와 커밋을 함께 남긴다
      const original = project.firmware?.original;
      const source = parsed.source ?? (original ? "original" : undefined);
      const commit = source === "original" ? parsed.commit ?? original?.commit ?? undefined : undefined;
      const updated = await mutateProject(parsed.projectId, (p) => { addFlash(p, { id: randomUUID(), version: parsed.version ?? (source === "original" ? original?.version ?? null : null), at: new Date().toISOString(), board, method: "ide", by: "agent", ok: parsed.ok, ...(parsed.note ? { note: parsed.note } : {}), ...(source ? { source } : {}), ...(commit ? { commit } : {}) }); });
      return kit.stored(updated, context, `올린 기록을 남겼어요: ${board}${source === "original" ? ` · 원작 펌웨어${commit ? ` (${commit})` : " (커밋은 확인하지 못함)"}` : ""}${parsed.version ? ` · ${parsed.version}` : ""} · ${parsed.ok ? "성공" : "실패"}. 지금까지 ${firmwareBrief(updated).flashCount}번.`);
    }
  }
];
