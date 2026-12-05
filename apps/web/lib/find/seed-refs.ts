import { PROJECTS } from "./projects";
import type { ProjectReference } from "../scope";

// 온보딩이 보여 준 닮은 공개 프로젝트를 가입 뒤 프로젝트의 참고 링크로 바꾼다.
// 목록(projects.json)은 사람이 확인해 넣은 출처·원작자·라이선스·부품을 갖고 있다. 링크를 새로 열지는 않는다.
// 라이선스 표기가 없는 프로젝트는 license null로 둔다(화면과 검사가 "라이선스를 아직 몰라요"로 보여 준다).
export function referencesFromOnboarding(ids: string[] | undefined, now = new Date().toISOString()): ProjectReference[] {
  const out: ProjectReference[] = [];
  for (const id of (ids ?? []).slice(0, 3)) {
    const p = PROJECTS.find((x) => x.id === id);
    if (!p || !/^https:\/\//.test(p.source_url)) continue;
    const license = p.license && !/^(unknown|none|없음)$/i.test(p.license) ? p.license : null;
    out.push({
      id: `ob-${p.id}`.slice(0, 40), url: p.source_url, title: p.title_ko || p.title, kind: /github\.com/.test(p.source_url) ? "repo" : "project",
      mode: "undecided", changes: "", license, author: p.author || null, parts: p.parts ?? [], connections: [], summary: p.summary_ko ?? "",
      addedBy: "onboarding", readStatus: p.parts?.length ? "read" : "not_read", addedAt: now, updatedAt: now
    });
  }
  return out;
}
