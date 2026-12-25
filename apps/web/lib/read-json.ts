// 서버의 답을 읽는다. 답이 비었거나(서버가 깨어나는 중, 게이트웨이 오류) JSON이 아니면
// 브라우저의 원문 오류("Unexpected end of JSON input")를 사람에게 보이지 않고, 다시 눌러 달라는 한 줄로 바꾼다.

export const RETRY_LINE = "서버가 잠깐 답하지 못했어요. 잠시 뒤 다시 눌러 주세요.";

export async function readJson<T = Record<string, unknown>>(response: Response): Promise<T> {
  const text = await response.text().catch(() => "");
  if (!text.trim()) throw new Error(RETRY_LINE);
  try { return JSON.parse(text) as T; } catch { throw new Error(RETRY_LINE); }
}

/** 사람에게 보일 오류 글. 한글이 없는 글(브라우저·네트워크의 원문 오류)은 다시 눌러 달라는 말로 바꾼다 */
export function errorLine(error: unknown, fallback = RETRY_LINE): string {
  const message = error instanceof Error ? error.message : "";
  return /[가-힣]/.test(message) ? message : fallback;
}
