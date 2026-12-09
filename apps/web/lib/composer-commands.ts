// 입력창의 '/' 명령어. 화면을 여는 것(run)은 바로 하고, 나머지(fill)는 문장을 채워 주기만 한다(보내는 것은 사람이 한다).
// 지금 달그락에 실제로 있는 일만 둔다. 없는 기능을 흉내 내는 명령은 만들지 않는다.
export const COMMAND_EVENT = "forge:composer-command";
export type CommandRun = "doc" | "sketch" | "checklist" | "uploads" | "file";
export type ComposerCommand = { name: string; hint: string; fill?: string; run?: CommandRun; needsProject?: boolean };

export const COMMANDS: ComposerCommand[] = [
  { name: "파일", hint: "파일·사진 붙이기", run: "file" },
  { name: "링크", hint: "GitHub나 참고 링크 가져오기", fill: "이 링크를 참고해 주세요: " },
  { name: "조사", hint: "조에게 조사 맡기기", fill: "조에게 조사를 맡겨 주세요: " },
  { name: "스케치", hint: "작업대에 3D 스케치 띄우기", fill: "지금까지 이야기한 모양을 작업대에 3D 스케치로 보여 주세요." },
  { name: "정리", hint: "지금까지 정한 것을 설계 정리에 반영", fill: "지금까지 정한 것을 설계 정리에 반영해 주세요. 대화에는 바뀐 것만 짧게 알려 주세요." },
  { name: "설계정리", hint: "조가 받아 적은 설계 정리 열기", run: "doc", needsProject: true },
  { name: "스케치보기", hint: "작업대의 스케치 열기", run: "sketch", needsProject: true },
  { name: "체크리스트", hint: "제작 체크리스트 열기(대화에는 남지 않아요)", run: "checklist", needsProject: true },
  { name: "외형파일", hint: "작업대의 외형 파일 열기", run: "uploads", needsProject: true }
];

/** '/조'처럼 친 글에 맞는 명령어. 이름이 그 글로 시작하는 것을 먼저, 그다음 포함하는 것 */
export function matchCommands(text: string, hasProject: boolean): ComposerCommand[] {
  const q = text.replace(/^\//, "").trim();
  const pool = COMMANDS.filter((c) => hasProject || !c.needsProject);
  return [...pool.filter((c) => c.name.startsWith(q)), ...pool.filter((c) => !c.name.startsWith(q) && c.name.includes(q))];
}
