import { randomUUID } from "node:crypto";
import { annotateProject } from "../local-project-store";
import type { LocalProject } from "../project-types";
import { secretsHeader } from "./secret-slots";
import { esp32Example, EXAMPLE_FILES, linuxExample } from "./examples";

/** 기기 쪽 예제 두 개를 작업대에 둔다(같은 이름의 예전 예제는 바꾼다). 열쇠는 들어가지 않는다 */
export async function putDeviceExamples(projectId: string, origin: string): Promise<LocalProject | null> {
  return annotateProject(projectId, (p) => {
    const now = new Date().toISOString();
    const files = [{ filename: EXAMPLE_FILES.esp32, content: esp32Example(origin, p.dataContract) }, { filename: EXAMPLE_FILES.linux, content: linuxExample(origin, p.dataContract) },
      // ESP32 예제가 포함하는 헤더(값 없는 빈자리). Arduino IDE로 열 때도 컴파일되게 함께 둔다
      { filename: EXAMPLE_FILES.secrets, content: secretsHeader() }];
    const names = new Set<string>(files.map((f) => f.filename));
    p.workspaceFiles = [...(p.workspaceFiles ?? []).filter((f) => !names.has(f.filename)), ...files.map((f) => ({ ...f, agent: "sw" as const, id: randomUUID(), createdAt: now }))];
  });
}
