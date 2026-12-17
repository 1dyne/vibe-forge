import { hit, tooMany } from "../../../../lib/rate-limit";
import { bodyOf, villageRoute } from "../../../../lib/village/http";
import { ReportInput, report } from "../../../../lib/village/service";

export const dynamic = "force-dynamic";
export const POST = villageRoute(async ({ user, request }) => {
  const limited = hit("villageReport", user.id);
  if (!limited.ok) return tooMany(limited.retryAfterSec, "신고를 너무 자주 보냈어요. 잠시 뒤에 다시 보내 주세요.");
  return report(user.id, ReportInput.parse(await bodyOf(request)));
});
