import { hit, tooMany } from "../../../../../lib/rate-limit";
import { bodyOf, villageRoute } from "../../../../../lib/village/http";
import { AskInput, askJo } from "../../../../../lib/village/notes";

export const dynamic = "force-dynamic";

// 조에게 묻기: 달그락의 낱말 풀이에 있으면 바로, 없으면 웹 안의 AI를 한 번 불러 풀이를 받는다. 저장은 화면이 따로 한다.
export const POST = villageRoute(async ({ user, request }) => {
  const limited = hit("villageAsk", user.id);
  if (!limited.ok) return tooMany(limited.retryAfterSec, "조에게 너무 자주 물었어요. 잠시 뒤에 다시 물어봐 주세요.");
  return askJo(user, AskInput.parse(await bodyOf(request)));
});
