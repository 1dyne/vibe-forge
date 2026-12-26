import type { LocalProject } from "./project-types";
import { withCodeSpace } from "./code-space/service";
import type { DesignUnit } from "./units";
import { setupFile, type SetupSource } from "./units-linux";

/** 기기로 옮길 설정 파일 하나를 만든다. 코드 작업 공간이 있으면 그 안의 만든 코드를, 없으면 저장된 파이썬 파일을 담는다 (서버에서만 쓴다) */
export async function deviceSetup(project: LocalProject, unit: DesignUnit): Promise<string> {
  if (project.codeSpace) {
    const opened = await withCodeSpace(project.id, project.ownerId ?? null, { create: false }, ({ space }) => space.files.map(({ path, content }) => ({ path, content })));
    return setupFile(opened.project, unit, opened.result);
  }
  const latest = new Map<string, SetupSource & { at: string }>();
  for (const f of project.workspaceFiles ?? []) {
    if (!/\.py$|(^|\/)requirements\.txt$/i.test(f.filename)) continue;
    const before = latest.get(f.filename);
    if (!before || before.at <= f.createdAt) latest.set(f.filename, { path: f.filename, content: f.content, at: f.createdAt });
  }
  return setupFile(project, unit, [...latest.values()]);
}
