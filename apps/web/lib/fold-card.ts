// 대화 화면의 안내 카드(조립 설명서 받기, 체크리스트 작성하기)를 한 줄로 접는 규칙.
// 알파 피드백 "체크리스트 작성해달라는 팝업이 계속 떠 있어서 대화에 방해 됨"(폰 360~390폭)의 답.
// 카드는 없애지 않는다. 접으면 작은 한 줄이 남고, 그 줄을 누르면 다시 펴진다.

export type FoldKind = "instruction" | "checklist";
export type FoldChoice = "open" | "closed" | null;

/** 이 폭 이하를 좁은 화면(폰)으로 본다. styles.css의 폰 배치 기준과 같다 */
export const FOLD_NARROW_PX = 600;

export const foldKey = (projectId: string, kind: FoldKind) => `dalgrak_fold:${projectId}:${kind}`;

/**
 * 카드를 펴 둘지 정한다.
 * - 사람이 직접 접거나 편 적이 있으면 그 선택을 따른다(프로젝트마다 기억).
 * - 고른 적이 없으면: 좁은 화면이고 대화가 한 줄이라도 있으면 접어 둔다. 그 밖에는 펴 둔다.
 */
export function foldOpen(input: { choice: FoldChoice; narrow: boolean; hasMessages: boolean }): boolean {
  if (input.choice) return input.choice === "open";
  return !(input.narrow && input.hasMessages);
}

type Store = Pick<Storage, "getItem" | "setItem">;
const storeOf = (store?: Store | null): Store | null => {
  if (store !== undefined) return store;
  try { return typeof window === "undefined" ? null : window.localStorage; } catch { return null; }
};

/** 저장된 선택을 읽는다. 저장소를 못 쓰거나(사생활 보호 모드) 모르는 값이면 null */
export function readFold(key: string, store?: Store | null): FoldChoice {
  try {
    const value = storeOf(store)?.getItem(key);
    return value === "open" || value === "closed" ? value : null;
  } catch { return null; }
}

/** 선택을 저장한다. 저장하지 못해도 화면은 그대로 움직인다 */
export function writeFold(key: string, choice: Exclude<FoldChoice, null>, store?: Store | null): void {
  try { storeOf(store)?.setItem(key, choice); } catch { /* 저장 못 해도 이번 화면에서는 접힌다 */ }
}
