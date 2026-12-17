"use client";
import { KIND_LABEL, TEAM_LABEL, TOPIC_LABEL, WORK_LABEL, type PublicPost } from "../../lib/village/types";
import { Name, timeAgo } from "./kit";

/** 글의 갈래를 한눈에: 작업물은 완성/만드는 중, 노하우는 주제, 같이해요는 공부/제작 */
export function KindBadge({ post }: { post: Pick<PublicPost, "kind" | "work" | "topic" | "team"> }) {
  const detail = post.kind === "work" && post.work ? WORK_LABEL[post.work] : post.kind === "knowhow" && post.topic ? TOPIC_LABEL[post.topic] : post.kind === "team" && post.team ? TEAM_LABEL[post.team.mode] : null;
  return <span className={`v-badge is-${post.kind}${post.work === "done" ? " is-done" : ""}`}>{KIND_LABEL[post.kind]}{detail && <i>{detail}</i>}</span>;
}

export default function PostCard({ post }: { post: PublicPost }) {
  return <article className={`v-post${post.hidden ? " is-hidden" : ""}`}>
    <a className="v-post-link" href={`/village/p/${post.id}`} aria-label={post.title}>
      {post.images[0] && <span className="v-post-photo"><img src={`/api/village/images/${post.images[0]}`} alt="" loading="lazy" />{post.images.length > 1 && <i>+{post.images.length - 1}</i>}</span>}
      <span className="v-post-body">
        <KindBadge post={post} />
        <strong>{post.title}</strong>
        <span className="v-post-text">{post.body}</span>
        {post.wish && <span className="v-post-wish">연등에서 시작: {post.wish.wish}</span>}
        {post.team && <span className="v-post-team">{[post.team.where, post.team.when].filter(Boolean).join(" · ") || "장소·시간은 글에서"} · {post.joins}/{post.team.seats}명</span>}
        {post.card && <span className="v-post-parts">{post.card.stage}{post.card.parts.length > 0 && ` · 부품 ${post.card.parts.length}가지`}</span>}
      </span>
    </a>
    <footer><Name author={post.author} /><span className="v-quiet">{timeAgo(post.createdAt)}</span><span className="v-post-count" title="좋아요">♥ {post.likes}</span><span className="v-post-count" title="댓글">댓글 {post.comments}</span></footer>
    {post.hidden && <p className="v-quiet">신고가 쌓여 지금은 나에게만 보여요. 운영자가 확인하고 있어요.</p>}
  </article>;
}
