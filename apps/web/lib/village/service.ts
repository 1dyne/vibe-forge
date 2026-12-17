import { randomUUID } from "node:crypto";
import { z } from "zod";
import { nicknameProblem } from "../find/nickname";
import { notifyOperator } from "../mailer";
import { partsList } from "../parts-list";
import { projectStages } from "../progress";
import type { LocalProject } from "../project-types";
import { VillageError } from "./errors";
import { changeDoc, getDoc, listDocs, putDoc, removeDoc, removeImage } from "./store";
import {
  KNOWHOW_TOPICS, LIMITS as L, MOODS, POST_KINDS, REPORT_REASONS, ROOM_SEATS, SEAT_ALIVE_MS, TEAM_MODES, WORK_STATES,
  type Author, type Comment, type CommentTarget, type Post, type Profile, type ProjectCard, type PublicComment, type PublicPost, type PublicProfile,
  type PublicSeat, type PublicWish, type Report, type ReportReason, type Seat, type Wish
} from "./types";

// 달그락 마을의 규칙(서버 전용). 라우트는 여기만 부른다.
// 남에게 내보내는 모양(Public…)에는 사람의 계정 id 대신 마을 프로필만 싣고, 누가 좋아요·신고했는지는 수와 '나'만 내보낸다.

export { VillageError };

const now = () => new Date().toISOString();
const strip = (s: string) => s.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "");
const text = (max: number, min = 1) => z.string().transform((s) => strip(s).trim()).pipe(z.string().min(min).max(max));
const optional = (max: number) => z.string().max(max * 2).default("").transform((s) => strip(s).trim().slice(0, max));
const httpLink = z.string().max(L.link).default("").transform((s) => s.trim()).refine((s) => !s || /^https:\/\/[^\s]+$/.test(s), "링크는 https:// 로 시작해야 해요.");

/** 전화번호·주민번호처럼 보이는 숫자열은 공개 글에 받지 않는다 */
const looksPrivate = (s: string) => /(01[016789][-\s.]?\d{3,4}[-\s.]?\d{4})|(\d{6}[-\s]?[1-4]\d{6})/.test(s);
function publicText(...parts: string[]) { if (parts.some(looksPrivate)) throw new VillageError("전화번호나 주민번호처럼 보이는 숫자는 올릴 수 없어요. 지우고 다시 올려 주세요."); }

// ── 프로필 ───────────────────────────────────────────────────────────

export const ProfileInput = z.object({
  nickname: text(L.nickname),
  bio: optional(L.bio),
  interests: z.array(text(L.interest)).max(L.interests).default([])
}).strict();

export const getProfile = (userId: string) => getDoc<Profile & { ownerId: string }>("profile", userId);

export async function saveProfile(userId: string, input: z.infer<typeof ProfileInput>): Promise<Profile> {
  const problem = nicknameProblem(input.nickname);
  if (problem) throw new VillageError("그 이름은 쓸 수 없어요. 다른 이름으로 해 주세요.");
  publicText(input.bio);
  const taken = (await listDocs<Profile & { ownerId: string }>("profile")).some((p) => p.id !== userId && p.nickname === input.nickname);
  if (taken) throw new VillageError("이미 쓰는 사람이 있는 이름이에요.", 409);
  const before = await getProfile(userId);
  const profile = { id: userId, ownerId: userId, nickname: input.nickname, bio: input.bio, interests: [...new Set(input.interests)], role: before?.role ?? "maker", vendorName: before?.vendorName ?? null, createdAt: before?.createdAt ?? now(), blockedAt: before?.blockedAt ?? null } satisfies Profile & { ownerId: string };
  await putDoc("profile", profile);
  return profile;
}

const GONE: Author = { id: "", nickname: "떠난 대장장이", role: "maker", vendorName: null };
const authorOf = (p: Profile | undefined | null): Author => p ? { id: p.id, nickname: p.nickname, role: p.role, vendorName: p.vendorName } : GONE;
export const publicProfile = (p: Profile): PublicProfile => ({ id: p.id, nickname: p.nickname, bio: p.bio, interests: p.interests, role: p.role, vendorName: p.vendorName });
async function authors(): Promise<Map<string, Profile>> { return new Map((await listDocs<Profile & { ownerId: string }>("profile")).map((p) => [p.id, p])); }

/** 글을 쓸 수 있는 사람인가: 마을 프로필이 있고, 운영자가 막지 않았다 */
export async function writer(userId: string): Promise<Profile> {
  const profile = await getProfile(userId);
  if (!profile) throw new VillageError("마을에서 쓸 이름을 먼저 정해 주세요.", 409);
  if (profile.blockedAt) throw new VillageError("지금은 글을 쓸 수 없어요. 궁금한 점은 운영자에게 문의해 주세요.", 403);
  return profile;
}

// ── 글 ───────────────────────────────────────────────────────────────

export const PostInput = z.object({
  kind: z.enum(POST_KINDS),
  title: text(L.title),
  body: text(L.body),
  tags: z.array(text(L.tag)).max(L.tags).default([]),
  images: z.array(z.string().uuid()).max(L.images).default([]),
  work: z.enum(WORK_STATES).nullable().default(null),
  topic: z.enum(KNOWHOW_TOPICS).nullable().default(null),
  team: z.object({ mode: z.enum(TEAM_MODES), where: optional(L.teamWhere), when: optional(L.teamWhen), seats: z.number().int().min(1).max(L.teamSeats) }).nullable().default(null),
  code: z.string().max(L.code).default("").transform(strip),
  link: httpLink,
  wishId: z.string().uuid().nullable().default(null),
  /** 대장간 프로젝트의 공개 카드를 붙일 때 그 프로젝트 id. 카드는 서버가 주인의 요청 안에서 만든다 */
  projectId: z.string().max(80).nullable().default(null)
}).strict();
export type PostInputT = z.infer<typeof PostInput>;

/** 대장간 프로젝트에서 공개 카드에 옮길 것만 고른다: 이름, 한 줄, 지금 단계, 부품 이름. 대화·측정값·파일·아이디어 원문은 옮기지 않는다 */
export function projectCard(project: LocalProject): ProjectCard {
  const stages = projectStages(project);
  const at = stages.find((s) => s.status === "current") ?? [...stages].reverse().find((s) => s.status === "done");
  return {
    name: project.name.slice(0, 60), oneLiner: (project.oneLiner ?? "").slice(0, 160),
    stage: project.release?.history?.length ? `완성 v${project.release.history.length}` : at?.label ?? "아이디어",
    parts: partsList(project).rows.map((r) => r.name.slice(0, 40)).slice(0, 16)
  };
}

async function recent(kind: "post" | "comment" | "wish", ownerId: string, ms: number) {
  const since = new Date(Date.now() - ms).toISOString();
  return (await listDocs<Post>(kind, ownerId)).filter((d) => d.createdAt > since).length;
}

export async function createPost(userId: string, input: PostInputT, card: ProjectCard | null): Promise<Post> {
  const me = await writer(userId);
  if (input.kind === "part" && me.role !== "vendor") throw new VillageError("부품 소식은 운영자가 확인한 보드·부품사 계정만 올릴 수 있어요. 건의하기로 알려 주시면 확인해 드릴게요.", 403);
  if (input.kind === "team" && !input.team) throw new VillageError("같이 공부할지 같이 만들지와 인원을 적어 주세요.");
  publicText(input.title, input.body, input.team?.where ?? "", input.team?.when ?? "");
  if (await recent("post", userId, 86_400_000) >= L.postsPerDay) throw new VillageError("오늘은 글을 많이 올렸어요. 내일 다시 올려 주세요.", 429);
  if (input.wishId && !(await getDoc<Wish>("wish", input.wishId))) throw new VillageError("이어 붙일 연등을 찾지 못했어요.", 404);
  const at = now();
  const post: Post = {
    id: randomUUID(), ownerId: userId, kind: input.kind, title: input.title, body: input.body, tags: [...new Set(input.tags.map((t) => t.replace(/^#/, "")))].filter(Boolean), images: input.images,
    work: input.kind === "work" ? input.work ?? "making" : null, topic: input.kind === "knowhow" ? input.topic ?? "tip" : null, team: input.kind === "team" ? input.team : null,
    code: input.code, link: input.link, wishId: input.wishId, card,
    likes: [], saves: [], joins: [], reports: [], hidden: false, comments: 0, createdAt: at, updatedAt: at
  };
  await putDoc("post", post);
  return post;
}

const visible = (doc: { hidden: boolean; ownerId: string }, viewerId: string) => !doc.hidden || doc.ownerId === viewerId;

function shapePost(post: Post, viewerId: string, people: Map<string, Profile>, wishes: Map<string, Wish>): PublicPost {
  const { ownerId, likes, saves, joins, reports: _reports, ...rest } = post;
  const wish = post.wishId ? wishes.get(post.wishId) : undefined;
  return { ...rest, author: authorOf(people.get(ownerId)), likes: likes.length, liked: likes.includes(viewerId), saved: saves.includes(viewerId), joins: joins.length, joined: joins.includes(viewerId), mine: ownerId === viewerId, wish: wish && !wish.hidden ? { id: wish.id, wish: wish.wish } : null };
}

export type PostFilter = { kind?: Post["kind"]; ownerId?: string; saved?: boolean; q?: string; tag?: string };
export async function listPosts(viewerId: string, filter: PostFilter = {}, limit = 60): Promise<PublicPost[]> {
  const [posts, people, wishes] = await Promise.all([listDocs<Post>("post", filter.ownerId), authors(), listDocs<Wish>("wish")]);
  const wishBy = new Map(wishes.map((w) => [w.id, w]));
  const q = filter.q?.trim().toLowerCase();
  return posts
    .filter((p) => visible(p, viewerId))
    .filter((p) => !filter.kind || p.kind === filter.kind)
    .filter((p) => !filter.saved || p.saves.includes(viewerId))
    .filter((p) => !filter.tag || p.tags.includes(filter.tag))
    .filter((p) => !q || `${p.title}\n${p.body}\n${p.tags.join(" ")}\n${p.card?.parts.join(" ") ?? ""}`.toLowerCase().includes(q))
    .slice(0, limit)
    .map((p) => shapePost(p, viewerId, people, wishBy));
}

export async function readPost(viewerId: string, id: string): Promise<{ post: PublicPost; comments: PublicComment[] } | null> {
  const post = await getDoc<Post>("post", id);
  if (!post || !visible(post, viewerId)) return null;
  const [people, wishes] = await Promise.all([authors(), listDocs<Wish>("wish")]);
  return { post: shapePost(post, viewerId, people, new Map(wishes.map((w) => [w.id, w]))), comments: await commentsOf("post", id, viewerId, people) };
}

const toggle = (list: string[], id: string, on: boolean) => { const has = list.includes(id); if (on && !has) list.push(id); if (!on && has) list.splice(list.indexOf(id), 1); };

export type PostAct = { like?: boolean; save?: boolean; join?: boolean };
export async function actOnPost(viewerId: string, id: string, act: PostAct): Promise<PublicPost | null> {
  await writer(viewerId);
  const post = await changeDoc<Post>("post", id, (p) => {
    if (p.hidden) return false;
    if (act.like !== undefined) toggle(p.likes, viewerId, act.like);
    if (act.save !== undefined) toggle(p.saves, viewerId, act.save);
    if (act.join !== undefined && p.kind === "team" && p.ownerId !== viewerId) {
      if (act.join && !p.joins.includes(viewerId) && p.team && p.joins.length >= p.team.seats) throw new VillageError("자리가 다 찼어요.", 409);
      toggle(p.joins, viewerId, act.join);
    }
  });
  if (!post) return null;
  const [people, wishes] = await Promise.all([authors(), listDocs<Wish>("wish")]);
  return shapePost(post, viewerId, people, new Map(wishes.map((w) => [w.id, w])));
}

/** 모집 글의 주인만: 같이하겠다고 한 사람들 */
export async function joinersOf(viewerId: string, id: string): Promise<Author[] | null> {
  const post = await getDoc<Post>("post", id);
  if (!post || post.ownerId !== viewerId) return null;
  const people = await authors();
  return post.joins.map((j) => authorOf(people.get(j)));
}

async function dropComments(target: CommentTarget, targetId: string) {
  for (const c of (await listDocs<Comment>("comment")).filter((c) => c.target === target && c.targetId === targetId)) await removeDoc("comment", c.id);
}
export async function deletePost(viewerId: string | null, id: string): Promise<boolean> {
  const post = await getDoc<Post>("post", id);
  if (!post || (viewerId !== null && post.ownerId !== viewerId)) return false;
  await removeDoc("post", id);
  for (const image of post.images) await removeImage(image);
  await dropComments("post", id);
  return true;
}

// ── 댓글 ─────────────────────────────────────────────────────────────

export const CommentInput = z.object({ target: z.enum(["post", "wish"]), targetId: z.string().uuid(), body: text(L.comment), idea: z.boolean().default(false) }).strict();

async function commentsOf(target: CommentTarget, targetId: string, viewerId: string, people: Map<string, Profile>): Promise<PublicComment[]> {
  return (await listDocs<Comment>("comment"))
    .filter((c) => c.target === target && c.targetId === targetId && visible(c, viewerId))
    .reverse()
    .map(({ ownerId, reports: _reports, ...rest }) => ({ ...rest, author: authorOf(people.get(ownerId)), mine: ownerId === viewerId }));
}

export async function addComment(userId: string, input: z.infer<typeof CommentInput>): Promise<PublicComment> {
  const me = await writer(userId);
  publicText(input.body);
  if (await recent("comment", userId, 3_600_000) >= L.commentsPerHour) throw new VillageError("댓글을 너무 자주 달았어요. 잠시 뒤에 다시 달아 주세요.", 429);
  const bump = (d: { hidden: boolean; comments: number }) => { if (d.hidden) return false; d.comments = (d.comments ?? 0) + 1; };
  const parent = input.target === "post" ? await changeDoc<Post>("post", input.targetId, bump) : await changeDoc<Wish>("wish", input.targetId, bump);
  if (!parent || parent.hidden) throw new VillageError("글을 찾지 못했어요.", 404);
  const comment: Comment = { id: randomUUID(), target: input.target, targetId: input.targetId, ownerId: userId, body: input.body, idea: input.target === "wish" && input.idea, reports: [], hidden: false, createdAt: now() };
  await putDoc("comment", comment);
  const { ownerId: _owner, reports: _reports, ...rest } = comment;
  return { ...rest, author: authorOf(me), mine: true };
}

export async function deleteComment(viewerId: string | null, id: string): Promise<boolean> {
  const comment = await getDoc<Comment>("comment", id);
  if (!comment || (viewerId !== null && comment.ownerId !== viewerId)) return false;
  await removeDoc("comment", id);
  const drop = (d: { comments: number }) => { d.comments = Math.max(0, (d.comments ?? 1) - 1); };
  if (comment.target === "post") await changeDoc<Post>("post", comment.targetId, drop); else await changeDoc<Wish>("wish", comment.targetId, drop);
  return true;
}

// ── 소원 연등 ────────────────────────────────────────────────────────

export const WishInput = z.object({ forWhom: optional(L.wishFor), wish: text(L.wish), detail: optional(L.wishDetail) }).strict();

function shapeWish(w: Wish, viewerId: string, people: Map<string, Profile>): PublicWish {
  const { ownerId, needs, makers, reports: _reports, ...rest } = w;
  return { ...rest, author: authorOf(people.get(ownerId)), needs: needs.length, iNeed: needs.includes(viewerId), makers: makers.map((m) => authorOf(people.get(m))), iMake: makers.includes(viewerId), mine: ownerId === viewerId };
}

export async function createWish(userId: string, input: z.infer<typeof WishInput>): Promise<PublicWish> {
  const me = await writer(userId);
  publicText(input.forWhom, input.wish, input.detail);
  if (await recent("wish", userId, 86_400_000) >= L.wishesPerDay) throw new VillageError("오늘은 연등을 많이 걸었어요. 내일 다시 걸어 주세요.", 429);
  const wish: Wish = { id: randomUUID(), ownerId: userId, forWhom: input.forWhom, wish: input.wish, detail: input.detail, needs: [], makers: [], status: "lit", donePostId: null, reports: [], hidden: false, comments: 0, createdAt: now(), doneAt: null };
  await putDoc("wish", wish);
  return shapeWish(wish, userId, new Map([[userId, me]]));
}

export async function listWishes(viewerId: string, filter: { ownerId?: string; status?: Wish["status"] } = {}): Promise<PublicWish[]> {
  const [wishes, people] = await Promise.all([listDocs<Wish>("wish", filter.ownerId), authors()]);
  return wishes.filter((w) => visible(w, viewerId) && (!filter.status || w.status === filter.status)).map((w) => shapeWish(w, viewerId, people));
}

export async function readWish(viewerId: string, id: string): Promise<{ wish: PublicWish; comments: PublicComment[]; posts: PublicPost[] } | null> {
  const wish = await getDoc<Wish>("wish", id);
  if (!wish || !visible(wish, viewerId)) return null;
  const people = await authors();
  const posts = (await listPosts(viewerId, {}, 500)).filter((p) => p.wishId === id);
  return { wish: shapeWish(wish, viewerId, people), comments: await commentsOf("wish", id, viewerId, people), posts };
}

export type WishAct = { need?: boolean; make?: boolean; done?: boolean };
export async function actOnWish(viewerId: string, id: string, act: WishAct): Promise<PublicWish | null> {
  await writer(viewerId);
  const wish = await changeDoc<Wish>("wish", id, (w) => {
    if (w.hidden) return false;
    if (act.need !== undefined && w.ownerId !== viewerId) toggle(w.needs, viewerId, act.need);
    if (act.make !== undefined) toggle(w.makers, viewerId, act.make);
    if (act.done !== undefined) {
      if (w.ownerId !== viewerId) throw new VillageError("연등을 건 사람만 이뤄졌다고 표시할 수 있어요.", 403);
      w.status = act.done ? "done" : "lit"; w.doneAt = act.done ? now() : null;
    }
  });
  return wish ? shapeWish(wish, viewerId, await authors()) : null;
}

export async function deleteWish(viewerId: string | null, id: string): Promise<boolean> {
  const wish = await getDoc<Wish>("wish", id);
  if (!wish || (viewerId !== null && wish.ownerId !== viewerId)) return false;
  await removeDoc("wish", id);
  await dropComments("wish", id);
  return true;
}

// ── 신고와 운영 ──────────────────────────────────────────────────────

export const ReportInput = z.object({ target: z.enum(["post", "comment", "wish"]), targetId: z.string().uuid(), reason: z.enum(REPORT_REASONS) }).strict();

/** 신고한다. 한 사람은 한 글에 한 번. 서로 다른 사람의 신고가 쌓이면 운영자가 보기 전까지 가린다 */
export async function report(userId: string, input: { target: Report["target"]; targetId: string; reason: ReportReason }): Promise<{ hidden: boolean }> {
  await writer(userId);
  let fresh = false;
  const doc = await changeDoc<Post | Comment | Wish>(input.target, input.targetId, (d) => {
    if (d.ownerId === userId || d.reports.includes(userId)) return false;
    d.reports.push(userId); fresh = true;
    if (d.reports.length >= L.autoHideReports) d.hidden = true;
  });
  if (!doc) throw new VillageError("글을 찾지 못했어요.", 404);
  if (fresh) {
    await putDoc<Report & { ownerId: string }>("report", { id: randomUUID(), ownerId: userId, target: input.target, targetId: input.targetId, by: userId, reason: input.reason, createdAt: now(), resolvedAt: null });
    void notifyOperator({ source: "달그락 마을 신고", kind: input.reason, body: `신고가 들어왔어요 (${input.target}).${doc.hidden ? " 신고가 쌓여 자동으로 가렸어요." : ""}`, details: [["대상", input.targetId]], adminPath: "/admin/village" });
  }
  return { hidden: doc.hidden };
}

export type AdminItem = { target: Report["target"]; targetId: string; title: string; body: string; author: string; authorId: string; hidden: boolean; reports: Array<{ reason: ReportReason; at: string }>; open: boolean };
export async function adminOverview() {
  const [reports, posts, comments, wishes, profiles] = await Promise.all([listDocs<Report & { ownerId: string }>("report"), listDocs<Post>("post"), listDocs<Comment>("comment"), listDocs<Wish>("wish"), listDocs<Profile & { ownerId: string }>("profile")]);
  const people = new Map(profiles.map((p) => [p.id, p]));
  const items = new Map<string, AdminItem>();
  for (const r of reports) {
    const key = `${r.target}:${r.targetId}`;
    const doc = r.target === "post" ? posts.find((p) => p.id === r.targetId) : r.target === "comment" ? comments.find((c) => c.id === r.targetId) : wishes.find((w) => w.id === r.targetId);
    if (!doc) continue;
    const item = items.get(key) ?? { target: r.target, targetId: r.targetId, title: "title" in doc ? doc.title : "wish" in doc ? doc.wish : "댓글", body: "body" in doc ? doc.body : "detail" in doc ? doc.detail : "", author: people.get(doc.ownerId)?.nickname ?? "떠난 대장장이", authorId: doc.ownerId, hidden: doc.hidden, reports: [], open: false };
    item.reports.push({ reason: r.reason, at: r.createdAt });
    if (!r.resolvedAt) item.open = true;
    items.set(key, item);
  }
  return {
    counts: { profiles: profiles.length, posts: posts.length, comments: comments.length, wishes: wishes.length, wishesDone: wishes.filter((w) => w.status === "done").length, openReports: reports.filter((r) => !r.resolvedAt).length },
    items: [...items.values()].sort((a, b) => Number(b.open) - Number(a.open)),
    profiles: profiles.map((p) => ({ id: p.id, nickname: p.nickname, role: p.role, vendorName: p.vendorName, blockedAt: p.blockedAt }))
  };
}

export const AdminAct = z.discriminatedUnion("act", [
  z.object({ act: z.enum(["hide", "show", "delete"]), target: z.enum(["post", "comment", "wish"]), targetId: z.string().uuid() }),
  z.object({ act: z.enum(["block", "unblock"]), userId: z.string().min(1).max(80) }),
  z.object({ act: z.literal("vendor"), userId: z.string().min(1).max(80), vendorName: z.string().trim().max(30) })
]);
export async function adminAct(input: z.infer<typeof AdminAct>): Promise<boolean> {
  if ("userId" in input) {
    const userId = input.userId;
    if (input.act === "vendor") { const name = input.vendorName; return Boolean(await changeDoc<Profile & { ownerId: string }>("profile", userId, (p) => { p.role = name ? "vendor" : "maker"; p.vendorName = name || null; })); }
    const block = input.act === "block";
    return Boolean(await changeDoc<Profile & { ownerId: string }>("profile", userId, (p) => { p.blockedAt = block ? now() : null; }));
  }
  const done = input.act === "delete"
    ? (input.target === "post" ? await deletePost(null, input.targetId) : input.target === "comment" ? await deleteComment(null, input.targetId) : await deleteWish(null, input.targetId))
    : Boolean(await changeDoc<Post | Comment | Wish>(input.target, input.targetId, (d) => { d.hidden = input.act === "hide"; }));
  // 이 글에 달린 신고는 처리된 것으로 적는다
  for (const r of (await listDocs<Report & { ownerId: string }>("report")).filter((r) => r.target === input.target && r.targetId === input.targetId && !r.resolvedAt)) await changeDoc<Report & { ownerId: string }>("report", r.id, (d) => { d.resolvedAt = now(); });
  return done;
}

// ── 작업실 ───────────────────────────────────────────────────────────
// 실시간 서버는 두지 않는다. 자리에 앉은 사람의 화면이 45초마다 기척을 보내고, 기척이 끊긴 자리는 빈 것으로 본다.
// 보이는 것은 마을 이름, 지금 하는 일 한 줄, 상태뿐이다. 대화·음성·위치는 없다.

export const SeatInput = z.object({ doing: optional(L.doing), mood: z.enum(MOODS).default("work"), seat: z.number().int().min(0).max(ROOM_SEATS - 1).optional() }).strict();
type SeatDoc = Seat & { ownerId: string; createdAt: string };
const alive = (s: Seat, at = Date.now()) => at - new Date(s.seenAt).getTime() < SEAT_ALIVE_MS;

export async function roomSeats(viewerId: string): Promise<PublicSeat[]> {
  const [seats, people] = await Promise.all([listDocs<SeatDoc>("seat"), authors()]);
  return seats.filter((s) => alive(s) && people.has(s.id)).map(({ seenAt: _seen, ownerId: _owner, createdAt: _created, ...rest }) => ({ ...rest, author: authorOf(people.get(rest.id)), mine: rest.id === viewerId })).sort((a, b) => a.seat - b.seat);
}

export async function sit(userId: string, input: z.infer<typeof SeatInput>): Promise<void> {
  await writer(userId);
  publicText(input.doing);
  const others = (await listDocs<SeatDoc>("seat")).filter((s) => s.id !== userId && alive(s));
  const taken = new Set(others.map((s) => s.seat));
  const before = await getDoc<SeatDoc>("seat", userId);
  let seat = input.seat ?? (before && alive(before) ? before.seat : -1);
  if (seat < 0 || taken.has(seat)) { seat = [...Array(ROOM_SEATS).keys()].find((n) => !taken.has(n)) ?? -1; }
  if (seat < 0) throw new VillageError("작업실 자리가 다 찼어요. 잠시 뒤에 다시 와 주세요.", 409);
  const at = now();
  const keep = before && alive(before);
  await putDoc<SeatDoc>("seat", { id: userId, ownerId: userId, createdAt: before?.createdAt ?? at, doing: input.doing, mood: input.mood, seat, since: keep ? before.since : at, seenAt: at, cheers: keep ? before.cheers : 0, cheerAt: keep ? before.cheerAt : null });
}
/** 기척. 앉아 있지 않으면 아무 일도 없다 */
export const beat = (userId: string) => changeDoc<SeatDoc>("seat", userId, (s) => { if (!alive(s)) return false; s.seenAt = now(); });
export const leave = (userId: string) => removeDoc("seat", userId);
/** 응원: 글 없이 '힘내요' 한 번. 받는 사람의 달그락이 한 번 뛴다 */
export async function cheer(userId: string, toId: string): Promise<boolean> {
  await writer(userId);
  if (userId === toId) return false;
  return Boolean(await changeDoc<SeatDoc>("seat", toId, (s) => { if (!alive(s)) return false; s.cheers += 1; s.cheerAt = now(); }));
}
