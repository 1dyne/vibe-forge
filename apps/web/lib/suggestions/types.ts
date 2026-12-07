// 건의: 사람이 개발자(운영자)에게 보내는 글. 나중에는 달그락 마을의 '달그락 대장간 업데이트 안건'으로도 올릴 수 있게 자리를 둔다.
// 이 파일은 화면(브라우저)도 읽으므로 node 모듈을 쓰지 않는다. 저장은 lib/suggestions/store.ts, 문서는 docs/SHAPE3D.md의 건의 장.
//
// 달그락 마을의 우체통(lib/find/village-store.ts의 MailRecord: kind·body·context·status·reply)과 같은 뼈대다.
// 우체통은 이름 없는 기기(대장간) 단위이고, 건의는 로그인한 계정 단위라 따로 둔다.

export const SUGGESTION_KINDS = ["capability_request", "feature", "bug", "other"] as const;
export type SuggestionKind = (typeof SUGGESTION_KINDS)[number];
export const SUGGESTION_STATUSES = ["open", "seen", "planned", "done", "declined"] as const;
export type SuggestionStatus = (typeof SUGGESTION_STATUSES)[number];
export const SUGGESTION_AUDIENCES = ["developer", "village"] as const;
export type SuggestionAudience = (typeof SUGGESTION_AUDIENCES)[number];

export type Suggestion = {
  id: string;
  /** 누가 (계정 id) */
  ownerId: string;
  createdAt: string;
  updatedAt: string;
  kind: SuggestionKind;
  /** 주제. 같은 것을 원하는 사람을 세는 묶음 이름(예: shape3d_gpu). 일반 건의는 빈 글 */
  topic: string;
  /** 짧은 제목 */
  title: string;
  /** 사람이 쓴 글 */
  body: string;
  /** 자동으로 붙는 맥락. 보내기 전에 화면에서 그대로 보고 뺄 수 있다 */
  context: Record<string, string>;
  status: SuggestionStatus;
  /** 운영자 답글. 없으면 null */
  reply: string | null;
  repliedAt: string | null;
  /** developer = 개발자에게. village = 달그락 마을의 '달그락 대장간 업데이트 안건'으로 (마을이 열리기 전에는 받지 않는다) */
  audience: SuggestionAudience;
};

export const SUGGESTION_LIMITS = { title: 80, body: 2000, reply: 2000, contextKeys: 10, contextKeyChars: 40, contextValueChars: 200, perOwner: 30, topicChars: 40 } as const;
export const TOPIC_PATTERN = /^[a-z0-9_]{1,40}$/;

export const KIND_LABEL: Record<SuggestionKind, string> = { capability_request: "내 사양으로는 안 돼요", feature: "기능 제안", bug: "문제 알림", other: "그 밖의 이야기" };
export const STATUS_LABEL: Record<SuggestionStatus, string> = { open: "보냈어요", seen: "개발자가 읽었어요", planned: "만들 계획이에요", done: "반영했어요", declined: "이번에는 하지 않아요" };
/** 서버가 아는 주제의 이름. 모르는 주제는 주제 글자 그대로 보인다 */
export const TOPIC_LABEL: Record<string, string> = { shape3d_gpu: "그림으로 외형 만들기: 내 컴퓨터 사양" };
/** 맥락 항목의 이름. 화면이 "무엇이 함께 가는지"를 쉬운 말로 보여 줄 때 쓴다 */
export const CONTEXT_LABEL: Record<string, string> = { gpu: "그래픽카드", vramMb: "그래픽카드 메모리(MB)", state: "연결 앱이 알린 상태", code: "실패한 이유", projectId: "프로젝트 번호", screen: "보낸 화면" };

export const VILLAGE_CLOSED_NOTE = "마을이 열리면 안건으로도 올릴 수 있어요.";

/** 화면과 내보내기에 가는 내 건의 (계정 id는 뺀다) */
export type MySuggestion = Omit<Suggestion, "ownerId">;
