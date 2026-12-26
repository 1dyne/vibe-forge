import { buildProgress } from "./forge-tabs";
import { breadCapacity, breadFit } from "./build-guide/breadboard";
import { bodyProblems, bodyShape } from "./housing-body";
import type { LocalProject } from "./project-types";

// 만들기 전에 고칠 곳 한 곳. 몸체 검사와 브레드보드 검사는 작업대 안쪽 문서에서만 보여서, 사람은 부품이 안 들어가는 줄 모르고 출력했다.
// 상상하기의 작은 카드가 이것을 읽는다. 고치는 것은 대장이고(사람이 단추를 누른다), 막지는 않는다.

export type DesignFix = { id: string; text: string; fix: string };
export type DesignFixes = { list: DesignFix[]; /** 고치지 않으면 나사 대신 양면테이프로 붙일 것 */ taped: string[] };

/** 단추가 대신 보내는 말의 첫 줄. 대화에는 '고칠 곳 고치기' 한 줄로 보인다(lib/action-line.ts) */
export const FIX_HEAD = "설계에서 고칠 곳을 고쳐 주세요.";

export function designFixes(project: LocalProject): DesignFixes {
  const none = { list: [], taped: [] };
  try {
    const bread = [breadFit(project), breadCapacity(project)].filter((x) => !!x).map((x, i): DesignFix => ({ id: `bread-${i}`, text: x!.message, fix: "브레드보드를 맞는 것으로 바꿔요." }));
    const body = bodyProblems(project).map((p): DesignFix => ({ id: `${p.code}:${p.refs.join("+")}:${p.text}`, text: p.text, fix: p.fix }));
    const shape = bodyShape(project), eared = new Set([...(shape?.regions.values() ?? [])].flatMap((r) => [...r.ears]));
    const taped = shape ? [...shape.layout.parts.values()].filter((p) => p.shaft && !eared.has(p.ref)).map((p) => p.name) : [];
    return { list: [...body, ...bread], taped };
  } catch { return none; }
}

/** 카드를 띄울 때인가: 고칠 것이 있고, 아직 만들기를 시작하지 않았다(손을 댄 뒤에는 설계를 바꾸라고 부추기지 않는다) */
export const showFixes = (project: LocalProject, fixes: DesignFixes) => fixes.list.length > 0 && !(buildProgress(project)?.done ?? 0);

export const fixText = (fixes: DesignFixes) => [FIX_HEAD, ...fixes.list.map((f) => `- ${f.text} ${f.fix}`)].join("\n");
