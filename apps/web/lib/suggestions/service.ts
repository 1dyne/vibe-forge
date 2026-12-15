import { z } from "zod";
import { audit } from "../audit";
import { emitToOperator, makeNotice } from "../device/notify";
import { notifyOperator } from "../mailer";
import { createSuggestion, listAllSuggestions, type NewSuggestion } from "./store";
import { SUGGESTION_AUDIENCES, SUGGESTION_KINDS, SUGGESTION_LIMITS as L, SUGGESTION_STATUSES, TOPIC_LABEL, TOPIC_PATTERN, type MySuggestion, type Suggestion, type SuggestionKind } from "./types";

// 건의 보내기와 운영자 요약(서버 전용). 라우트만 부른다. AI가 부르는 도구에는 건의 보내기가 없다(사람이 화면에서 직접 보낸다).

/**
 * 달그락 마을에 '달그락 대장간 업데이트 안건'으로 올리는 길을 열어 둘지. 마을이 정비되기 전이라 기본은 닫힘이다.
 * 환경 변수 SUGGEST_VILLAGE=on 하나로 연다. 열면 audience가 village인 건의를 받아 저장하고 운영자 목록에 '마을 안건'으로 보인다.
 * 마을 화면에 실제로 게시하는 일은 마을 쪽이 정비된 뒤에 잇는다(docs/SHAPE3D.md).
 */
export const villageOpen = () => process.env.SUGGEST_VILLAGE === "on";

const clean = (max: number) => z.string().trim().min(1).max(max).transform((s) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, ""));
export const SuggestionInput = z.object({
  kind: z.enum(SUGGESTION_KINDS),
  topic: z.string().regex(TOPIC_PATTERN).or(z.literal("")).default(""),
  title: clean(L.title),
  body: clean(L.body),
  context: z.record(z.string().regex(/^[A-Za-z0-9_]{1,40}$/), z.string().max(L.contextValueChars)).refine((c) => Object.keys(c).length <= L.contextKeys).default({}),
  audience: z.enum(SUGGESTION_AUDIENCES).default("developer")
}).strict();
export const SuggestionPatch = z.object({ status: z.enum(SUGGESTION_STATUSES).optional(), reply: z.string().max(L.reply).optional() }).strict().refine((p) => p.status !== undefined || p.reply !== undefined);

export const mine = (s: Suggestion): MySuggestion => { const { ownerId: _owner, ...rest } = s; return rest; };

/** 운영자 기기 알림의 제목. 서버가 정한 짧은 글만 쓴다: 종류와, 서버가 아는 주제의 이름. 사람이 쓴 제목·내용·맥락은 넣지 않는다 */
const NOTICE_KIND: Record<SuggestionKind, string> = { capability_request: "사양 건의", feature: "기능 제안", bug: "문제 알림", other: "그 밖" };
const NOTICE_TOPIC: Record<string, string> = { shape3d_gpu: "그림으로 외형" };
export const noticeTitle = (s: Pick<Suggestion, "kind" | "topic">) => `건의 접수: ${NOTICE_KIND[s.kind]}${NOTICE_TOPIC[s.topic] ? ` · ${NOTICE_TOPIC[s.topic]}` : ""}`;

/** 건의를 저장하고, 새로 만들어졌으면 운영자 기기에 알리고 감사 기록을 남긴다. 알림이 실패해도 저장은 그대로다 */
export async function submitSuggestion(input: NewSuggestion): Promise<{ suggestion: Suggestion; existing: boolean }> {
  const out = await createSuggestion(input);
  if (!out.existing) {
    await audit("suggestion_created", { userId: input.ownerId, note: `${input.kind}${input.topic ? `/${input.topic}` : ""}/${input.audience}` });
    void notifyOperator({ source: "대장간 건의", kind: NOTICE_KIND[out.suggestion.kind], body: `${out.suggestion.title}\n\n${out.suggestion.body}`, details: [["주제", out.suggestion.topic], ["건의 ID", out.suggestion.id]], adminPath: "/admin" });
    void emitToOperator([makeNotice("suggest", noticeTitle(out.suggestion), "", "info")]).catch((error) => console.error("suggestion notify failed", error instanceof Error ? error.message : "unknown error"));
  }
  return out;
}

/** 운영자 화면: 모든 건의와, 주제별로 몇 명이 같은 것을 원했는지 */
export async function adminSuggestions(nameOf: (ownerId: string) => string) {
  const all = await listAllSuggestions();
  const groups = new Map<string, { topic: string; label: string; count: number; people: Set<string>; open: number; latestAt: string }>();
  for (const s of all) {
    const g = groups.get(s.topic) ?? { topic: s.topic, label: s.topic ? TOPIC_LABEL[s.topic] ?? s.topic : "주제 없는 건의", count: 0, people: new Set<string>(), open: 0, latestAt: s.createdAt };
    g.count++; g.people.add(s.ownerId); if (s.status === "open") g.open++; if (s.createdAt > g.latestAt) g.latestAt = s.createdAt;
    groups.set(s.topic, g);
  }
  return {
    villageOpen: villageOpen(),
    groups: [...groups.values()].map((g) => ({ topic: g.topic, label: g.label, count: g.count, people: g.people.size, open: g.open, latestAt: g.latestAt })).sort((a, b) => b.people - a.people || b.latestAt.localeCompare(a.latestAt)),
    suggestions: all.map((s) => ({ ...s, ownerName: nameOf(s.ownerId) }))
  };
}
