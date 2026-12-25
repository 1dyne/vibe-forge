import { chargeTurn } from "./credit";
import { recordAlert, takeOrphans } from "./spend-guard";

// 턴이 도는 중에 서버가 다시 켜지면(배포) 그 턴은 끝나지 못한다. 모델 회사의 청구에는 남는데 장부에는 없게 된다.
// 예약은 장부에 남아 있고(spend-guard.ts의 holds), 모델을 부를 때마다 그때까지 쓴 금액이 적혀 있다.
// 새 턴을 시작하기 전에, 시간이 다 지난 예약을 꺼내 그 금액을 그 사람의 잔액에서 뺀다.
// 마지막으로 적은 뒤에 돌던 호출 하나의 비용은 알 수 없어서 빠진다(운영자가 낸다).

export const ORPHAN_WHAT = "웹 안의 AI · 서버가 다시 켜져 끊긴 답";

export async function settleOrphans(now = new Date()): Promise<number> {
  const orphans = await takeOrphans(now);
  let charged = 0;
  for (const hold of orphans) {
    if (!(hold.spentUsd > 0)) continue;
    try {
      await chargeTurn(hold.userId, hold.spentUsd, hold.what ? `${hold.what} · 서버가 다시 켜져 끊김` : ORPHAN_WHAT, undefined, { ...(hold.model ? { model: hold.model } : {}), projectId: hold.projectId ?? null }, now);
      charged += 1;
    } catch (error) {
      await recordAlert("model_error", `끊긴 턴의 비용 $${hold.spentUsd}를 계정 ${hold.userId}에서 빼지 못했어요: ${error instanceof Error ? error.message : "알 수 없는 오류"}`).catch(() => {});
    }
  }
  return charged;
}
