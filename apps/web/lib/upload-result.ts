import type { FirmwareNotes, FlashCheck } from "./firmware-notes";

// 올린 뒤의 결과를 사람의 말로. 계산만 한다.
// 확인하지 못한 것을 확인된 것처럼 말하지 않는다: 답이 없으면 없다고 하고, 눈으로 볼 것을 준다.

export type ResultTone = "ok" | "look" | "bad";
export type UploadResult = { tone: ResultTone; title: string; /** 다음에 할 일 */ next: string | null; /** 눈으로 볼 것 */ sign: string | null; /** 다시 올려야 하나 */ reflash: boolean };

/** 정상이면 보이는 것 한 줄 */
export const signOf = (notes?: FirmwareNotes): string | null => notes?.normal[0] ?? notes?.onBoot[0] ?? null;

export function uploadResult(check: Pick<FlashCheck, "state" | "version" | "note">, notes?: FirmwareNotes): UploadResult {
  const sign = signOf(notes), of = (tone: ResultTone, title: string, next: string | null = null, reflash = false): UploadResult => ({ tone, title, next, sign, reflash });
  switch (check.state) {
    case "seen": return of("ok", `보드에서 확인됐어요${check.version ? ` · ${check.version}` : ""}`);
    case "spoke": return of("look", "보드가 켜졌어요. 버전은 못 읽었어요", null);
    case "old": return of("bad", `보드에 다른 버전${check.version ? `(${check.version})` : ""}이 돌고 있어요`, "'다시 올리기'를 눌러요.", true);
    case "other": return of("bad", "다른 번호로 켜졌어요", "보드를 바꿔 꽂았는지 보고 '다시 올리기'를 눌러요.", true);
    case "fault": return of("bad", "보드가 문제를 알렸어요", check.note ?? null);
    case "download": return of("bad", "보드가 올리기 대기에 멈춰 있어요", "보드의 리셋 단추(R·EN·RST)를 한 번 누르고 '다시 확인'을 눌러요.");
    case "wait": return of("look", "올렸어요. 켜졌는지는 아직 못 봤어요", "'다시 확인'을 눌러요.");
    case "port": return of("look", "올렸지만 보드의 답은 못 받았어요", "'다시 확인'을 누르고 보드를 다시 골라요.");
    default: return of("look", "올렸지만 보드의 답은 못 받았어요", "케이블을 뽑았다 꽂고 '다시 확인'을 눌러요.");
  }
}
