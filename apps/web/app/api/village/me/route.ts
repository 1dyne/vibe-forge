import { bodyOf, villageRoute } from "../../../../lib/village/http";
import { ProfileInput, getProfile, publicProfile, saveProfile } from "../../../../lib/village/service";

export const dynamic = "force-dynamic";

// 마을에서 쓰는 내 프로필. 없으면 profile: null이고, 화면이 이름부터 정하게 한다.
export const GET = villageRoute(async ({ user }) => {
  const profile = await getProfile(user.id);
  return { profile: profile ? publicProfile(profile) : null, blocked: Boolean(profile?.blockedAt), suggestedName: user.name?.slice(0, 12) ?? "" };
});
export const PUT = villageRoute(async ({ user, request }) => ({ profile: publicProfile(await saveProfile(user.id, ProfileInput.parse(await bodyOf(request)))) }));
