import type { GuideStep } from "./types";

// 안전 테스트: 전원이나 전지를 잇기 전에 합선·극성·이어짐을 재거나 짚어 보는 단계.
// 보통의 확인과 섞이면 그냥 넘기게 된다. 서버가 만든 것이든 달그락이 쓴 것이든 이름과 모양을 하나로 한다.

export const SAFETY_TEST = "안전 테스트";
const OWN_ID = /^(real:|bread:)?check:(short|polarity|joint|adapter)/;
const NAMED = /합선|단락|쇼트|극성|통전|절연|안전\s*(테스트|점검|확인|검사)/, WORK = /^(solder|wire|flash|prepare|print_|housing|close|fix|wait|tryout)/;
type S = Pick<GuideStep, "id" | "kind" | "title" | "connections"> & Partial<Pick<GuideStep, "check" | "action" | "lines">>;
export function isSafetyTest(s: S): boolean {
  if (OWN_ID.test(s.id)) return true;
  if (s.kind === "check" && (s.check?.how === "continuity" || s.check?.how === "voltage")) return true;
  // 달그락이 쓴 단계: 선을 잇거나 납땜하는 일이면 안전 테스트가 아니다. 할 일이 재 보는 것뿐일 때만
  return !WORK.test(s.kind) && NAMED.test(s.title) && (s.kind === "check" || !s.connections.length);
}
const subject = (title: string) => title.replace(/안전\s*(테스트|점검|확인|검사)(하기|해요)?\s*[·:：-]?\s*/g, "").replace(/\s*(확인|점검|검사|테스트)(하기|해요|해 보기)?$/, "").trim();
export function labelSafety(s: GuideStep): GuideStep {
  if (!isSafetyTest(s)) { if (!s.safetyTest) return s; const { safetyTest: _t, ...rest } = s; return rest; }
  const about = subject(s.title);
  return { ...s, safetyTest: true, title: about ? `${SAFETY_TEST} · ${about}` : SAFETY_TEST };
}
