// 달그락 마을(커뮤니티)의 모양. 화면(브라우저)과 서버가 같이 읽는다. 여기에 서버 전용 코드는 두지 않는다.
//
// 마을은 '작업물을 자랑하는 곳'보다 '필요한 것이 있는 사람들이 만나는 곳'이다.
//   광장      만든 것·만드는 중인 것, 노하우(코드·부품 고르기·메이커스페이스), 같이해요(공부·제작 모집), 부품 소식(보드·부품사)
//   소원 연등  "이런 게 필요해요"를 걸면, 같은 필요가 있는 사람이 모이고 메이커가 풀어 볼 방법을 적는다
//   작업실    각자 자기 작업을 하는 공간. 지금 무엇을 하는지만 보인다(대화·음성 없음)
//   내 대장간  내 글과 연등, 그리고 대장장이 노트(모르는 말을 조에게 묻고 모아 두는 공부 노트, 나만 본다)

export const POST_KINDS = ["work", "knowhow", "team", "part"] as const;
export type PostKind = (typeof POST_KINDS)[number];
export const KIND_LABEL: Record<PostKind, string> = { work: "작업물", knowhow: "노하우", team: "같이해요", part: "부품 소식" };
export const KIND_HINT: Record<PostKind, string> = {
  work: "만든 것, 만드는 중인 것을 보여 주세요. 덜 된 것도 좋아요.",
  knowhow: "달그락에서 쓴 코드, 부품 고른 이유, 메이커스페이스 이용법처럼 다음 사람이 덜 헤매게 해 주는 글이에요.",
  team: "같이 공부하거나 같이 만들 사람을 찾아요.",
  part: "보드·부품을 만드는 곳에서 직접 알리는 소식이에요."
};

export const WORK_STATES = ["making", "done"] as const;
export type WorkState = (typeof WORK_STATES)[number];
export const WORK_LABEL: Record<WorkState, string> = { making: "만드는 중", done: "완성" };

export const KNOWHOW_TOPICS = ["code", "part", "space", "tip"] as const;
export type KnowhowTopic = (typeof KNOWHOW_TOPICS)[number];
export const TOPIC_LABEL: Record<KnowhowTopic, string> = { code: "코드", part: "부품 고르기", space: "메이커스페이스", tip: "그 밖의 요령" };

export const TEAM_MODES = ["study", "build"] as const;
export type TeamMode = (typeof TEAM_MODES)[number];
export const TEAM_LABEL: Record<TeamMode, string> = { study: "같이 공부", build: "같이 만들기" };

export const LIMITS = {
  nickname: 12, bio: 80, interests: 5, interest: 12,
  title: 60, body: 4000, code: 6000, tags: 5, tag: 16, images: 4, imageBytes: 700_000, link: 300,
  teamWhere: 40, teamWhen: 40, teamSeats: 30,
  comment: 600,
  wishFor: 20, wish: 60, wishDetail: 400,
  doing: 40,
  noteTerm: 40, noteBody: 3000, noteClip: 3000, noteJo: 3000, notesPerOwner: 500,
  postsPerDay: 20, commentsPerHour: 60, wishesPerDay: 5,
  /** 서로 다른 사람의 신고가 이만큼 쌓이면 운영자가 보기 전까지 가린다 */
  autoHideReports: 3
} as const;

export type Role = "maker" | "vendor";
export type Profile = {
  id: string; nickname: string; bio: string; interests: string[];
  role: Role; /** 부품사 이름(운영자가 확인하고 붙인다) */ vendorName: string | null;
  createdAt: string; /** 운영자가 글쓰기를 막은 때 */ blockedAt: string | null;
};
export type PublicProfile = Pick<Profile, "id" | "nickname" | "bio" | "interests" | "role" | "vendorName">;
export type Author = { id: string; nickname: string; role: Role; vendorName: string | null };

/** 대장간 프로젝트에서 고른 것만 옮겨 적은 공개 카드. 대화·측정값·파일은 옮기지 않는다 */
export type ProjectCard = { name: string; oneLiner: string; stage: string; parts: string[] };

export type Post = {
  id: string; ownerId: string; kind: PostKind; title: string; body: string; tags: string[]; images: string[];
  work: WorkState | null; topic: KnowhowTopic | null;
  team: { mode: TeamMode; where: string; when: string; seats: number } | null;
  code: string; link: string; wishId: string | null; card: ProjectCard | null;
  likes: string[]; saves: string[]; joins: string[]; reports: string[]; hidden: boolean;
  comments: number; createdAt: string; updatedAt: string;
};
export type PublicPost = Omit<Post, "ownerId" | "likes" | "saves" | "joins" | "reports"> & {
  author: Author; likes: number; liked: boolean; saved: boolean; joins: number; joined: boolean; mine: boolean;
  wish: { id: string; wish: string } | null;
};

export type CommentTarget = "post" | "wish";
export type Comment = { id: string; target: CommentTarget; targetId: string; ownerId: string; body: string; /** 연등에 단 '이렇게 풀어 볼 수 있어요' */ idea: boolean; reports: string[]; hidden: boolean; createdAt: string };
export type PublicComment = Omit<Comment, "ownerId" | "reports"> & { author: Author; mine: boolean };

export type WishStatus = "lit" | "done";
export type Wish = {
  id: string; ownerId: string; forWhom: string; wish: string; detail: string;
  needs: string[]; makers: string[]; status: WishStatus; donePostId: string | null;
  reports: string[]; hidden: boolean; comments: number; createdAt: string; doneAt: string | null;
};
export type PublicWish = Omit<Wish, "ownerId" | "needs" | "makers" | "reports"> & {
  author: Author; needs: number; iNeed: boolean; makers: Author[]; iMake: boolean; mine: boolean;
};

// ── 작업실 ───────────────────────────────────────────────────────────
export const MOODS = ["work", "stuck", "rest", "help"] as const;
export type Mood = (typeof MOODS)[number];
export const MOOD_LABEL: Record<Mood, string> = { work: "작업 중", stuck: "막혔어요", rest: "쉬는 중", help: "도와줄 수 있어요" };
/** 자리에 앉은 사람이 이 시간 안에 기척을 보내지 않으면 자리를 비운 것으로 본다 */
export const SEAT_ALIVE_MS = 150_000;
export const SEAT_BEAT_MS = 45_000;
export const ROOM_SEATS = 24;
export type Seat = { id: string; doing: string; mood: Mood; seat: number; since: string; seenAt: string; cheers: number; cheerAt: string | null };
export type PublicSeat = Omit<Seat, "seenAt"> & { author: Author; mine: boolean };

// ── 대장장이 노트 ─────────────────────────────────────────────────────
export const NOTE_SOURCES = ["dalgrak", "chat", "event", "web", "etc"] as const;
export type NoteSource = (typeof NOTE_SOURCES)[number];
export const SOURCE_LABEL: Record<NoteSource, string> = { dalgrak: "달그락과의 대화", chat: "카톡·단톡방", event: "밋업·행사", web: "글·영상", etc: "그 밖" };
export const NOTE_STATES = ["new", "learning", "got"] as const;
export type NoteState = (typeof NOTE_STATES)[number];
export const STATE_LABEL: Record<NoteState, string> = { new: "아직 몰라요", learning: "알아 가는 중", got: "이제 알아요" };
export type Note = {
  id: string; term: string; /** 들은 말 그대로(스크랩) */ clip: string; source: NoteSource;
  /** 조가 풀어 준 말 */ jo: string; /** 조의 설명이 어디서 왔는지: 달그락의 낱말 풀이 / AI */ joFrom: "book" | "ai" | null;
  /** 내 말로 다시 적은 것 */ body: string; state: NoteState; createdAt: string; updatedAt: string;
};

export const REPORT_REASONS = ["danger", "copy", "ad", "abuse", "privacy", "etc"] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];
export const REASON_LABEL: Record<ReportReason, string> = { danger: "위험한 제작물", copy: "남의 작업물 도용", ad: "광고·도배", abuse: "괴롭힘·욕설", privacy: "개인정보 노출", etc: "그 밖" };
export type Report = { id: string; target: "post" | "comment" | "wish"; targetId: string; by: string; reason: ReportReason; createdAt: string; resolvedAt: string | null };

/** 올리면 안 되는 것. 올리기 화면과 이용 안내가 같은 글을 쓴다 */
export const NOT_ALLOWED = "무기와 그 부품, 몰래 듣거나 찍는 장치, 남을 몰래 추적하는 장치, 가정용 전원(220V)·큰 전류·가열처럼 다칠 수 있는 제작법, 다른 사람의 개인정보는 올릴 수 없어요.";
