import type { BoardFlash } from "./firmware-shared";

// 올리기·시리얼 창에서 나는 오류를 "지금 할 일"로 바꾼다. 계산만 한다(테스트가 바로 부른다).
//
// 브라우저가 주는 글은 영어 한 줄이라("Failed to open serial port.") 사람이 할 수 있는 것이 없었고, 그 글이 그대로
// 사람의 말로 대화에 적히기도 했다. 화면에는 할 일을 보이고, 원래 글은 올린 기록(note)에만 남겨 대장이 읽는다.

export type UploadTroubleKind = "port_busy" | "port_gone" | "no_boot" | "wrong_board" | "unknown";
export type UploadTrouble = { kind: UploadTroubleKind; title: string; steps: string[]; raw: string };

const RULES: Array<[UploadTroubleKind, RegExp]> = [
  ["port_busy", /failed to open serial port|already open|access denied|resource busy|port .*(in use|busy)|open' on 'SerialPort'/i],
  ["port_gone", /device has been lost|device (was )?disconnected|port is closed|no port selected|break condition|has been closed|readable.*null/i],
  ["wrong_board", /unexpected chip|chip .*not (match|supported)|wrong chip/i],
  ["no_boot", /failed to connect|timed? ?out|timeout|invalid head of packet|no serial data|wrong boot mode|sync|serial noise|couldn'?t/i]
];
export const rawError = (error: unknown): string => (error instanceof Error ? `${error.name && error.name !== "Error" ? `${error.name}: ` : ""}${error.message}` : String(error ?? "")).slice(0, 280) || "알 수 없는 오류";

export function uploadTrouble(error: unknown, board?: Pick<BoardFlash, "boardName" | "bootButton"> | null): UploadTrouble {
  const raw = rawError(error);
  const kind = RULES.find(([, re]) => re.test(raw))?.[0] ?? "unknown";
  const boot = board?.bootButton?.how.split(/(?<=\.)\s+/).filter((s) => !/그다음 다시|진행 막대/.test(s)).join(" ") || null;
  const again = "'다시 올리기'를 눌러요.";
  if (kind === "port_busy") return { kind, raw, title: "다른 곳에서 보드를 쓰고 있어요", steps: ["보드를 연 다른 탭이나 프로그램을 닫아요.", "케이블을 뽑았다 다시 꽂아요.", again] };
  if (kind === "port_gone") return { kind, raw, title: "보드와 연결이 끊겼어요", steps: ["케이블을 뽑았다 끝까지 다시 꽂아요.", again] };
  if (kind === "wrong_board") return { kind, raw, title: "다른 보드를 골랐어요. 아무것도 안 올렸어요", steps: [`${board?.boardName ?? "올릴 보드"}만 꽂아요.`, again] };
  if (kind === "no_boot") return { kind, raw, title: "보드가 대답하지 않아요", steps: [boot ?? "케이블을 뽑았다 다시 꽂아요.", again] };
  return { kind, raw, title: "올리다가 멈췄어요", steps: ["케이블을 뽑았다 다시 꽂아요.", again] };
}

/** 시리얼 창을 못 열었을 때의 한 줄 */
export const serialTrouble = (error: unknown): string => { const t = uploadTrouble(error); return `${t.title}. ${t.steps.slice(0, -1).join(" ")} 그다음 다시 열어 주세요.`; };
