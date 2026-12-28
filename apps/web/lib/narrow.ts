import { SECTION_ORDER, type SectionKey } from "./design-doc";
import type { Primary, TabId } from "./forge-tabs";

// 좁은 화면(휴대폰)에서 무엇을 보일지 정하는 규칙. 화면은 app/project-workspace.tsx, 모양은 app/css/tabs.css.

/** 이보다 좁으면 탭 화면과 대화를 한 번에 하나만 보인다 (app/css/tabs.css의 @container chat과 같은 값) */
export const NARROW_PX = 860;

/** 키보드로 볼 만큼 화면이 줄었을 때만 보이는 높이와 자리를 준다. 주소창이 접히는 정도(120px 아래)나 확대는 키보드가 아니다 */
export function keyboardView(v: { inner: number; height: number; top: number; scale: number; typing: boolean }): { height: number; top: number } | null {
  if (!v.typing || v.scale > 1.05 || v.inner - v.height <= 120) return null;
  return { height: Math.round(v.height), top: Math.max(0, Math.round(v.top)) };
}

/** 아래에 고정하는 단추: 지금 진짜 누를 수 있는 것 하나. 안전 확인이 남았으면 그 목록을 여는 단추. 나머지는 고정하지 않는다(null) */
export function pinnedPrimary(primary: Primary | null, at: { chat: boolean; busy: boolean; safety: number }): "primary" | "safety" | null {
  if (!primary || at.busy) return null;
  // 대화를 보는 동안에는 대화에서 이어지는 것(설계 받기, 이어서 설계)만
  if (at.chat) return !primary.disabled && (primary.act === "confirm" || primary.act === "resume") ? "primary" : null;
  if (!primary.disabled) return "primary";
  return primary.act === "start" && at.safety > 0 ? "safety" : null;
}

/** 답 아래의 작은 단추: 그 답이 바꾼 것을 볼 수 있는 자리 */
export type GoTo = { key: "form" | "circuit" | "parts" | "plan" | "doc"; label: string; tab?: TabId; section?: SectionKey };
export function goTargets(sections: string[], at: { started: boolean }): GoTo[] {
  const has = (key: SectionKey) => sections.includes(key);
  const out: GoTo[] = [];
  if (has("form")) out.push({ key: "form", label: "3D 보기", tab: "imagine" });
  if (has("circuit")) out.push({ key: "circuit", label: "회로 보기" });
  if (has("parts")) out.push({ key: "parts", label: "살 것 보기", ...(at.started ? { tab: "prepare" as const } : { section: "parts" as const }) });
  if (has("plan")) out.push({ key: "plan", label: "만들기 보기", ...(at.started ? { tab: "build" as const } : { section: "plan" as const }) });
  const rest = SECTION_ORDER.find((s) => sections.includes(s) && !["form", "circuit", "parts", "plan"].includes(s));
  if (rest) out.push({ key: "doc", label: "설계 정리", section: rest });
  return out;
}
