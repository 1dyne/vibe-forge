import { randomUUID } from "node:crypto";
import { z } from "zod";
import { JO_RULES, LEARNED_TEXT_MAX, LEARNED_TITLE_MAX, addLearned, joContext, joOf, joOpening, myWork, pushJo, type JoEntry } from "../jo-chat";
import { mutateProject } from "../local-project-store";
import { MEMO_FIELD, MEMO_KIND, MEMO_REPLY_MAX, MEMO_TEXT_MAX, MemoError, addMemo, closeMemo, listMemos, memoLine, memosOf } from "../memo";
import { kit, projectIdSchema, ToolError, type ToolDefinition } from "../tool-kit";

// 조와의 채팅과 쪽지의 도구. 계산은 lib/jo-chat.ts · lib/memo.ts에 있다.
// 커넥터·연결 앱의 AI는 이 도구와 아래 안내로 조의 역할을 하고, 웹 안의 AI는 lib/web-ai/jo-turn.ts가 작은 맥락으로 돌린다.

/** 조와의 채팅 중에 부를 수 있는 쓰기 도구. 그 밖의 쓰기는 서버가 거절한다(조는 설계와 코드를 바꾸지 못한다) */
export const JO_WRITE_TOOLS = new Set(["add_memo", "jo_note_learned", "jo_open"]);
export const JO_LOCKED = "지금은 조와의 채팅이에요. 조는 설계와 코드를 바꾸지 못해요. 사람에게 \"대장에게 넘길까요?\"라고 묻고, 그러자고 하면 add_memo로 쪽지를 남겨 주세요.";

export const GUIDE_SECTION = `## 쪽지 (add_memo · list_memos · close_memo)
- 작업 중에 지금 하는 일과 다른 이야기(개선 아이디어, 디자인 피드백, 질문, 바꾸고 싶은 것)가 나오면 그 이야기로 넘어가지 않는다. add_memo로 적고(분야 꼬리표 field: ee 회로 / me 기구 / sw 코드 / id 디자인 / all 전체), reply에 한 줄 답을 남기고, 하던 일을 잇는다.
- 다음 멈추는 자리(지금 카드가 끝났을 때, 사람을 기다리게 됐을 때, 단계가 넘어갈 때)에 list_memos로 열린 쪽지를 꺼내 한 번에 모아 정한다. get_project의 memos.open이 0이 아니면 그 자리에서 꺼낸다. 분야별 달그락은 자기 분야(field)만 걸러 본다.
- 반영했으면 close_memo(done, 무엇으로 했는지 한 줄), 하지 않기로 했으면 dropped. 승인된 설계를 바꾸는 쪽지는 propose_design_change로 낸다.

## 조와의 채팅 (jo_open · jo_note_learned · jo_my_work)
- 사람이 "이게 뭐예요", "왜 이렇게 했어요", "왜 안 됐어요"처럼 배우려고 물으면 대장의 일과 섞지 않고 조로 답한다. jo_open으로 문(낱말 term / 달그락이 방금 한 일 activity / 고쳐진 코드 fix)을 열면 조의 지침과 이 프로젝트의 맥락, 첫 설명이 온다. 그대로 따른다.
- 조는 수업을 하지 않는다. 이 프로젝트의 부품·배선·코드를 예로 2~4문장으로 답하고, '더 알아보기'는 하나만 내민다. 사람이 묻지 않으면 조로 말하지 않는다. 프로젝트 진행을 조의 설명 때문에 멈추지 않는다.
- 조는 설계와 코드를 바꾸지 못한다. 바꿔 달라는 말에는 "대장에게 넘길까요?"를 묻고, 그러자고 하면 add_memo(from jo)로 남긴다.
- 사람이 알게 된 것은 jo_note_learned로 한 줄 적는다("내가 배운 것"). 프로젝트가 끝나면(사람이 완성을 누른 뒤) jo_my_work로 사람이 한 일을 읽어 그대로 보여 준다. 달그락이 한 일을 사람이 한 일처럼 보태지 않는다.
`;

const Entry = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("term"), term: z.string().trim().min(1).max(40) }).strict(),
  z.object({ kind: z.literal("activity"), line: z.string().trim().min(1).max(200), tool: z.string().max(60).optional() }).strict(),
  z.object({ kind: z.literal("fix"), file: z.string().max(120).optional(), summary: z.string().trim().min(1).max(300), before: z.string().max(1200).optional(), after: z.string().max(1200).optional(), error: z.string().max(600).optional() }).strict()
]);
export const JoEntryInput = Entry;
const FIELDS = ["ee", "me", "sw", "id", "all"] as const;
const KINDS = ["idea", "design", "question", "change"] as const;

export const tools: ToolDefinition[] = [
  {
    name: "add_memo", title: "쪽지 적기",
    description: `작업 중에 나온 딴 이야기(개선 아이디어·디자인 피드백·질문·바꿀 것)를 쪽지로 적는다. 지금 하던 일을 멈추지 않고 한 줄로 답한 뒤(reply), 다음 멈추는 자리에서 list_memos로 다시 꺼낸다. 조와의 채팅에서 사람이 설계·코드를 바꿔 달라고 하면 조가 from=jo로 남긴다. 글은 ${MEMO_TEXT_MAX}자 이내 한두 문장.`,
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "kind", "text"], properties: { projectId: projectIdSchema,
      kind: { type: "string", enum: KINDS, description: Object.entries(MEMO_KIND).map(([k, v]) => `${k}=${v}`).join(" / ") },
      field: { type: "string", enum: FIELDS, description: `분야 꼬리표: ${Object.entries(MEMO_FIELD).map(([k, v]) => `${k}=${v}`).join(" / ")}. 생략하면 글에서 어림한다` },
      text: { type: "string", description: "사람이 한 말의 요지 (이름·연락처는 빼고)" },
      from: { type: "string", enum: ["person", "jo", "chief", "hwlead", "hw", "sw", "me", "id"], description: "누가 적는지. 기본 chief" },
      reply: { type: "string", description: `그 자리에서 한 한 줄 답 (${MEMO_REPLY_MAX}자 이내)` } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: z.string().uuid(), kind: z.enum(KINDS), field: z.enum(FIELDS).optional(), text: z.string().trim().min(1).max(MEMO_TEXT_MAX, `쪽지는 ${MEMO_TEXT_MAX}자 이내로 요지만 적어 주세요`), from: z.enum(["person", "jo", "chief", "hwlead", "hw", "sw", "me", "id"]).default("chief"), reply: z.string().max(MEMO_REPLY_MAX, `답은 ${MEMO_REPLY_MAX}자 이내 한 줄로 적어 주세요`).optional() }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      let line = ""; let added = true;
      const updated = await mutateProject(parsed.projectId, (p) => { const done = addMemo(memosOf(p), parsed, randomUUID(), new Date().toISOString()); p.memos = done.list; line = memoLine(done.memo); added = done.added; });
      return kit.stored(updated, context, added ? `쪽지에 적었어요: ${line}\n지금 하던 일을 이어 가고, 다음 멈추는 자리에서 list_memos로 꺼내세요.` : `같은 쪽지가 이미 열려 있어요: ${line}`);
    }
  },
  {
    name: "list_memos", title: "쪽지 보기",
    description: "적어 둔 쪽지를 본다. 분야(field)와 상태(status: 기본 open)로 거른다. 멈추는 자리에서 열린 쪽지를 꺼낼 때, 분야별 달그락이 자기 분야 것만 볼 때 부른다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema, field: { type: "string", enum: FIELDS }, status: { type: "string", enum: ["open", "done", "dropped", "all"] }, kind: { type: "string", enum: KINDS } } },
    annotations: { readOnlyHint: true },
    run: async (input, context) => {
      const parsed = z.object({ projectId: z.string().uuid(), field: z.enum(FIELDS).optional(), status: z.enum(["open", "done", "dropped", "all"]).optional(), kind: z.enum(KINDS).optional() }).strict().parse(input);
      const project = await kit.ownedProject(parsed.projectId, context);
      const memos = listMemos(memosOf(project), parsed);
      return { text: memos.length ? memos.map((m) => `- ${memoLine(m)} · ${m.id}`).join("\n") : "쪽지가 없어요.", data: { memos } };
    }
  },
  {
    name: "close_memo", title: "쪽지 닫기",
    description: "쪽지를 닫는다: 반영했으면 done(무엇으로 했는지 note 한 줄), 하지 않기로 했으면 dropped(이유 한 줄). 잘못 닫았으면 open으로 다시 연다. 설계가 실제로 바뀐 것은 아니다. 설계는 해당 설계 도구나 propose_design_change로 바꾼다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "memoId", "status"], properties: { projectId: projectIdSchema, memoId: { type: "string" }, status: { type: "string", enum: ["done", "dropped", "open"] }, note: { type: "string", description: `한 줄 (${MEMO_REPLY_MAX}자 이내)` } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: z.string().uuid(), memoId: z.string().max(60), status: z.enum(["done", "dropped", "open"]), note: z.string().max(MEMO_REPLY_MAX).optional() }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      try {
        const updated = await mutateProject(parsed.projectId, (p) => { p.memos = closeMemo(memosOf(p), parsed.memoId, parsed, new Date().toISOString()); });
        return kit.stored(updated, context, "쪽지를 닫았어요.");
      } catch (error) { if (error instanceof MemoError) throw new ToolError(error.message); throw error; }
    }
  },
  {
    name: "jo_open", title: "조와의 채팅 열기",
    description: "사람이 배우려고 물을 때 조의 문을 연다. 문은 셋이다: 낱말(term), 달그락이 방금 한 일의 한 줄(activity), 고쳐진 코드(fix: 무엇이 왜 안 됐는지). 결과로 조의 지침, 이 프로젝트의 작은 맥락, 조의 첫 설명이 온다. 그 지침대로 조로서 답한다. 조는 설계와 코드를 바꾸지 못한다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "entry"], properties: { projectId: projectIdSchema, entry: { type: "object", additionalProperties: false, required: ["kind"], properties: {
      kind: { type: "string", enum: ["term", "activity", "fix"] },
      term: { type: "string", description: "kind=term: 낱말 (예: GND, 풀업, PWM)" },
      line: { type: "string", description: "kind=activity: 달그락이 방금 한 일 한 줄" }, tool: { type: "string", description: "kind=activity: 그 일을 한 도구 이름(있으면)" },
      file: { type: "string" }, summary: { type: "string", description: "kind=fix: 무엇을 고쳤는지 한 줄" }, before: { type: "string" }, after: { type: "string" }, error: { type: "string", description: "kind=fix: 났던 오류" } } } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: z.string().uuid(), entry: Entry }).strict().parse(input);
      const project = await kit.ownedProject(parsed.projectId, context);
      const entry = parsed.entry as JoEntry;
      const opening = joOpening(project, entry);
      const at = new Date().toISOString();
      await mutateProject(parsed.projectId, (p) => { p.jo = pushJo(joOf(p), { id: randomUUID(), role: "jo", text: opening.text, at, entry, ...(opening.more ? { more: opening.more } : {}) }); });
      return { text: `${JO_RULES}\n\n${joContext(project, entry)}\n\n# 조의 첫 설명 (이대로 말하고 이어 간다)\n${opening.text}${opening.more ? `\n더: ${opening.more.label}` : ""}`, data: { opening, learned: joOf(project).learned.map((n) => n.title) } };
    }
  },
  {
    name: "jo_note_learned", title: "내가 배운 것 적기",
    description: `조와의 채팅에서 사람이 알게 된 것을 한 줄로 적는다. 제목은 짧은 명사(${LEARNED_TITLE_MAX}자 이내), 내용은 이 프로젝트의 것으로 한 문장(${LEARNED_TEXT_MAX}자 이내). 같은 제목은 새 것으로 바뀐다.`,
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "title", "text"], properties: { projectId: projectIdSchema, title: { type: "string" }, text: { type: "string" } } },
    run: async (input, context) => {
      const parsed = z.object({ projectId: z.string().uuid(), title: z.string().trim().min(1).max(LEARNED_TITLE_MAX, `제목은 ${LEARNED_TITLE_MAX}자 이내 짧은 명사로 적어 주세요`), text: z.string().trim().min(1).max(LEARNED_TEXT_MAX, `내용은 ${LEARNED_TEXT_MAX}자 이내 한 문장으로 적어 주세요`) }).strict().parse(input);
      await kit.ownedProject(parsed.projectId, context);
      const updated = await mutateProject(parsed.projectId, (p) => { p.jo = addLearned(joOf(p), parsed, randomUUID(), new Date().toISOString()); });
      return { text: `'내가 배운 것'에 적었어요: ${parsed.title}`, data: { learned: joOf(updated).learned } };
    }
  },
  {
    name: "jo_my_work", title: "내가 한 일 정리",
    description: "이 프로젝트에서 '사람이' 한 일을 기록에서 모아 준다: 정한 것, 만든 것, 확인한 것, 배운 것. 프로젝트가 끝났을 때(사람이 완성을 누른 뒤)나 사람이 청할 때 부르고, 받은 글을 보태지 않고 그대로 보여 준다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema } },
    annotations: { readOnlyHint: true },
    run: async (input, context) => {
      const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(input);
      const work = myWork(await kit.ownedProject(projectId, context));
      return { text: work.text, data: work };
    }
  }
];
