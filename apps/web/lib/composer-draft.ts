// 입력창에 적다 만 글을 프로젝트(와 대장간)마다 따로 둔다.
// 전에는 입력창 하나를 모든 프로젝트가 같이 써서, 프로젝트를 바꾸면 글이 따라갔고 새로고침하면 사라졌다.
//
// 이 탭에만 둔다(sessionStorage). 새로고침해도 남고, 탭을 닫으면 사라진다. 프로젝트 내용은 서버에서 본인 열쇠로
// 잠가 두는데, 적던 글을 이 컴퓨터에 계속 남기면 같이 쓰는 컴퓨터에서 다음 사람이 볼 수 있어서다.
// 사진·파일은 커서 저장하지 않고 화면이 떠 있는 동안만 프로젝트별로 기억한다(helper-composer.tsx).

type Store = Pick<Storage, "getItem" | "setItem" | "removeItem">;
const PREFIX = "dalgrak-draft:";
const MAX_CHARS = 20_000;
const tab = (): Store | null => { try { return typeof window === "undefined" ? null : window.sessionStorage; } catch { return null; } };

/** 프로젝트가 아직 없으면 new. 방(대장간)마다도 따로 둔다 */
export const draftKey = (projectId: string | null, channel: string) => `${projectId ?? "new"}:${channel === "chief" ? "main" : channel}`;

export function readDraft(key: string, store: Store | null = tab()): string {
  try { return store?.getItem(PREFIX + key) ?? ""; } catch { return ""; }
}
export function writeDraft(key: string, text: string, store: Store | null = tab()): void {
  try { if (text.trim()) store?.setItem(PREFIX + key, text.slice(0, MAX_CHARS)); else store?.removeItem(PREFIX + key); } catch { /* 저장소가 막혀 있어도 입력은 된다 */ }
}
