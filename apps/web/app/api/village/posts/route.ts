import { getProject } from "../../../../lib/local-project-store";
import { VillageError } from "../../../../lib/village/errors";
import { bodyOf, villageRoute } from "../../../../lib/village/http";
import { PostInput, createPost, listPosts, projectCard } from "../../../../lib/village/service";
import { POST_KINDS, type PostKind } from "../../../../lib/village/types";
import { withViewerVault } from "../../../../lib/viewer";

export const dynamic = "force-dynamic";

// 광장의 글 목록과 올리기.
export const GET = villageRoute(async ({ user, request }) => {
  const q = request.nextUrl.searchParams;
  const kind = q.get("kind");
  const owner = q.get("owner");
  return { posts: await listPosts(user.id, { kind: POST_KINDS.includes(kind as PostKind) ? (kind as PostKind) : undefined, ownerId: owner === "me" ? user.id : owner || undefined, saved: q.get("saved") === "1", q: q.get("q") ?? undefined, tag: q.get("tag") ?? undefined }) };
});

// 대장간 프로젝트의 공개 카드를 붙일 때는 주인의 요청 안에서(금고가 열린 채로) 그 프로젝트를 읽어, 고른 것만 옮겨 적는다.
export const POST = withViewerVault(villageRoute(async ({ user, request }) => {
  const input = PostInput.parse(await bodyOf(request));
  let card = null;
  if (input.projectId) {
    const project = await getProject(input.projectId);
    if (!project || project.ownerId !== user.id) throw new VillageError("붙일 프로젝트를 찾지 못했어요.", 404);
    card = projectCard(project);
  }
  const post = await createPost(user.id, input, card);
  return { id: post.id };
}) as never);
