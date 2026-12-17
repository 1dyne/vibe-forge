import { villageRoute } from "../../../../../lib/village/http";
import { getProfile, listPosts, listWishes, publicProfile } from "../../../../../lib/village/service";

export const dynamic = "force-dynamic";

// 다른 사람의 대장간: 마을 프로필과 그 사람이 올린 글·건 연등. 대장장이 노트와 담아 둔 글은 본인만 본다.
export const GET = villageRoute<{ id: string }>(async ({ user, params }) => {
  const profile = await getProfile(params.id);
  if (!profile) return null;
  return { profile: publicProfile(profile), posts: await listPosts(user.id, { ownerId: profile.id }), wishes: await listWishes(user.id, { ownerId: profile.id }), mine: profile.id === user.id };
});
