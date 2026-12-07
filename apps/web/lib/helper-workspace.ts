import { contractHeader, contractMarkdown, contractTs } from "./contract";
import { BOARD_FLASH } from "./firmware-shared";
import { findCard } from "./parts/catalog";
import type { LocalProject } from "./project-types";

// 연결 앱이 코드 작업 턴을 열 때 내 컴퓨터의 프로젝트 작업 폴더에 내려놓을 것(POST /api/helper/workspace).
//   files  = write_dev_spec이 만든 SW 작업 파일(SPEC.md·CLAUDE.md·AGENTS.md)과 데이터 약속에서 만든 파일
//   boards = 이 프로젝트의 보드와, 아는 만큼의 컴파일 정보. 모르는 값은 지어내지 않고 null
// 순수 함수라 테스트가 그대로 부른다.

export type WorkspaceFile = { filename: string; content: string };
export type WorkspaceBoard = { name: string; id: string | null; ref: string | null; kind: "mcu" | "linux"; fqbn: string | null; core: string | null; coreUrl: string | null; coreVersion: string | null; baud: number | null };
export type WorkspacePayload = { files: WorkspaceFile[]; boards: WorkspaceBoard[]; skipped: Array<{ filename: string; why: string }> };

/** 응답 크기 상한. 파일 하나의 상한은 연결 앱이 받는 상한(workspace.mjs의 MAX_FILE_BYTES)과 같다 */
export const WORKSPACE_LIMITS = { files: 30, fileBytes: 200_000, totalBytes: 1_000_000, boards: 8 } as const;

const SPEC_FILES = ["SPEC.md", "CLAUDE.md", "AGENTS.md"];
/** 연결 앱이 받아 주는 파일 이름(workspace.mjs의 FILE_OK와 같다) */
const FILE_OK = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,99}$/;
const bytes = (text: string) => Buffer.byteLength(text, "utf8");
const LINUX_NAME = /raspberry\s*pi(?!\s*pico)|라즈베리\s*파이(?!\s*피코)|jetson|orange\s*pi|radxa|beaglebone|리눅스|linux/i;

/** 이 프로젝트의 보드들. 부품 카드와 보드 표(firmware-shared.ts)에서 아는 것만 채운다 */
export function workspaceBoards(project: Pick<LocalProject, "build">): WorkspaceBoard[] {
  const blueprint = project.build?.blueprint;
  if (!blueprint) return [];
  const boards: WorkspaceBoard[] = [];
  for (const c of blueprint.components ?? []) {
    const card = findCard(c.catalogId);
    if (card?.type !== "board") continue;
    const flash = BOARD_FLASH[card.id] ?? null;
    const linux = card.board?.platform === "linux";
    boards.push({ name: (flash?.boardName ?? card.model ?? c.valueOrModel).slice(0, 80), id: card.id, ref: c.ref ?? null, kind: linux ? "linux" : "mcu", fqbn: linux ? null : flash?.fqbn ?? null, core: linux ? null : flash?.core ?? null, coreUrl: linux ? null : flash?.coreUrl ?? null, coreVersion: linux ? null : flash?.coreVersion ?? null, baud: linux ? null : flash?.baud ?? null });
  }
  // 부품 카드로 보드를 찾지 못했으면 설계도의 보드 이름을 그대로 알린다. 컴파일 정보는 모르므로 null이다.
  if (!boards.length && blueprint.board?.trim()) {
    const linux = blueprint.firmware?.platform === "linux" || LINUX_NAME.test(blueprint.board);
    boards.push({ name: blueprint.board.trim().slice(0, 80), id: null, ref: null, kind: linux ? "linux" : "mcu", fqbn: null, core: null, coreUrl: null, coreVersion: null, baud: null });
  }
  return boards.slice(0, WORKSPACE_LIMITS.boards);
}

/** 작업 폴더에 내려놓을 파일. 상한을 넘는 파일은 말없이 빼지 않고 skipped에 이유와 함께 적는다 */
export function workspaceFor(project: LocalProject): WorkspacePayload {
  const found: WorkspaceFile[] = [];
  const sw = (project.workspaceFiles ?? []).filter((f) => f.agent === "sw");
  // 같은 이름이 여럿이면 가장 나중 것
  for (const name of SPEC_FILES) { const file = sw.filter((f) => f.filename === name).at(-1); if (file) found.push({ filename: name, content: file.content }); }
  // 데이터 약속 파일은 지금의 약속에서 새로 만든다(저장해 둔 사본은 약속이 바뀌면 낡는다).
  const dc = project.dataContract;
  if (dc) found.push({ filename: "contract.h", content: contractHeader(dc, project) }, { filename: "contract.ts", content: contractTs(dc) }, { filename: "CONTRACT.md", content: contractMarkdown(dc, project) });
  const files: WorkspaceFile[] = []; const skipped: WorkspacePayload["skipped"] = [];
  let total = 0;
  for (const file of found) {
    const size = bytes(file.content);
    if (!FILE_OK.test(file.filename)) skipped.push({ filename: file.filename.slice(0, 100), why: "파일 이름을 작업 폴더에 둘 수 없어요" });
    else if (size > WORKSPACE_LIMITS.fileBytes) skipped.push({ filename: file.filename, why: `파일 하나의 상한(${WORKSPACE_LIMITS.fileBytes.toLocaleString("ko-KR")}바이트)을 넘어요` });
    else if (files.length >= WORKSPACE_LIMITS.files || total + size > WORKSPACE_LIMITS.totalBytes) skipped.push({ filename: file.filename, why: "한 번에 내려 주는 상한을 넘어요" });
    else { files.push(file); total += size; }
  }
  return { files, boards: workspaceBoards(project), skipped };
}
