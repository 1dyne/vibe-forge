// 저울의 보정을 화면의 단추로 한다. 사람이 시리얼 창에 "t", "c 500"을 치지 않는다.
// 화면('보정' 카드)과 보드의 코드가 같은 약속을 쓴다. 이 파일은 약속과 줄 읽기만 둔다(계산만, 브라우저·테스트가 같이 읽는다).
//
// 약속 (USB 시리얼 115200):
//   화면 → 보드   "t"          빈 저울을 0으로 (영점)
//   화면 → 보드   "c <그램>"    지금 올린 물건이 <그램>이라고 알려 준다 (맞추기). 보드는 보정값을 저장한다
//   화면 → 보드   "i"          지금 값과 알림 주소를 한 번 더 찍는다
//   보드 → 화면   "W: <그램>"   지금 무게 (g). 1초에 한 번쯤
//   보드 → 화면   "OK: <말>"    명령이 됐다 / "ERR: <말>" 안 됐다
//   보드 → 화면   "ADDR: <값>"  사람이 휴대폰에 옮겨 적어야 하는 값(알림 주소). 켤 때와 "i"에 찍는다

export const CAL_BAUD = 115200;
export const CAL_ZERO = "t";
export const calSet = (grams: number) => `c ${Math.round(grams)}`;
export const CAL_INFO = "i";

/** 대장이 저울 코드를 쓸 때 지킬 약속 (코딩 지침과 코드 도구 안내에 들어간다) */
export const CAL_CONTRACT = "저울(로드셀) 코드는 화면의 '보정' 카드와 같은 약속을 쓴다: USB 시리얼 115200으로 \"t\"(영점), \"c <그램>\"(올린 물건의 무게로 맞추고 보정값을 보드에 저장), \"i\"(지금 값 다시 찍기)를 받고, 1초에 한 번 \"W: <그램>\"을, 명령마다 \"OK: …\"나 \"ERR: …\"를 찍는다. 사람이 휴대폰에 옮겨 적어야 하는 값(알림 주소 같은 것)은 켤 때와 \"i\"에 \"ADDR: <값>\" 한 줄로 찍는다. 그 값을 기기 화면에 몇 초만 보였다 지우지 않는다. 사람에게 \"시리얼 창에 t를 쳐요\"라고 하지 않고 \"만들기 탭의 '보정' 카드에서 [영점]을 눌러요\"라고 말한다.";

export type CalLine = { kind: "weight"; grams: number } | { kind: "ok" | "err"; text: string } | { kind: "addr"; value: string } | { kind: "other"; text: string };
/** 보드가 찍은 한 줄을 읽는다 */
export function readCalLine(raw: string): CalLine {
  const line = raw.trim();
  const w = /^W:\s*(-?\d+(?:\.\d+)?)\s*g?$/i.exec(line);
  if (w) return { kind: "weight", grams: Number(w[1]) };
  const ok = /^OK:\s*(.*)$/i.exec(line); if (ok) return { kind: "ok", text: ok[1] };
  const err = /^ERR:\s*(.*)$/i.exec(line); if (err) return { kind: "err", text: err[1] };
  const addr = /^ADDR:\s*(\S.*)$/i.exec(line); if (addr) return { kind: "addr", value: addr[1].trim().slice(0, 200) };
  return { kind: "other", text: line };
}
/** 사람이 적은 무게 글을 그램으로. "500", "500g", "1.5kg", "2 kg" → 500, 500, 1500, 2000. 읽을 수 없거나 0 이하이면 null */
export function gramsOf(text: string): number | null {
  const m = /^\s*(\d+(?:[.,]\d+)?)\s*(kg|g|킬로|그램)?\s*$/i.exec(text);
  if (!m) return null;
  const n = Number(m[1].replace(",", ".")) * (/kg|킬로/i.test(m[2] ?? "") ? 1000 : 1);
  return Number.isFinite(n) && n > 0 && n <= 500_000 ? Math.round(n) : null;
}
/** 이 프로젝트가 저울인가 (보정 카드를 보일지) */
export const hasScale = (project: { build?: { blueprint: { components: Array<{ valueOrModel: string; catalogId?: string }> } } | null }) =>
  (project.build?.blueprint.components ?? []).some((c) => /로드셀|load ?cell|hx711|nau7802/i.test(`${c.catalogId ?? ""} ${c.valueOrModel}`));
