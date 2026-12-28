import { josa } from "./josa";
import type { LocalProject } from "./project-types";

// 저장된 설계의 글을 만드는 사람의 말로. 검사 글은 대장(AI)이 함께 읽어서 부품 번호(DISP1)와 칸 이름(process)이 들어 있다.
// 저장된 글은 그대로 두고, 화면에 보일 때만 바꾼다. 화면도 읽으므로 node 모듈을 쓰지 않는다.

type P = Partial<Pick<LocalProject, "productForm" | "build" | "assembly" | "housing">>;
/** 부품 번호 → 사람이 부르는 이름. 형태에 놓은 이름이 먼저 */
export function partNames(project: P): Map<string, string> {
  const out = new Map<string, string>(), add = (ref: string, name?: string) => { if (name?.trim() && !out.has(ref) && name.trim() !== ref) out.set(ref, name.trim()); };
  for (const n of project.productForm?.internals ?? []) add(n.ref, n.label);
  for (const p of project.assembly?.parts ?? []) add(p.ref, p.label);
  for (const c of project.build?.blueprint.components ?? []) add(c.ref, c.valueOrModel);
  return out;
}
const PAIR: Record<string, "을를" | "이가" | "과와" | "은는"> = { 을: "을를", 를: "을를", 이: "이가", 가: "이가", 과: "과와", 와: "과와", 은: "은는", 는: "은는" };
const FIELD: Array<[RegExp, string]> = [
  [/출력 방향과 서포트 여부를 process에 적어 주세요/g, "출력 방향과 서포트를 아직 정하지 않았어요"],
  [/(\S+?)(을|를) process에 (?:\d+단계 이상 )?적어 주세요/g, "$1$2 아직 정하지 않았어요"],
  [/ ?순서(를|을)? process에 (?:\d+단계 이상 )?적어 주세요/g, " 순서를 아직 정하지 않았어요"],
  [/ 무엇으로 붙일지 join에 적어 주세요/g, " 무엇으로 붙일지 아직 정하지 않았어요"],
  [/기성 케이스는 구매 링크\(outputs buy_link url\)나 사용자가 잰 기성품 기록\(record_ready_made\)이 필요해요/g, "기성 케이스의 살 곳이나 잰 크기가 아직 없어요"],
  [/ ?\(material\.thicknessMm\)/g, ""], [/\(toleranceMm, /g, "("], [/ ?\((?:fabric_sew|soft_cast|plastic_form|pp_sheet)\)/g, ""],
  [/ 더 두꺼운 판을 자르고 열로 굽혀 만들 거면 method를 plastic_form으로 바꿔 주세요\./g, ""], [/칼금으로 접는 pp_sheet가 맞아요/g, "칼금으로 접어요"],
  [/외형을 넣어 set_product_form으로 형태를 확정해야/g, "형태를 확정해야"], [/부위의 split으로/g, "대장에게 말해"],
  [/ 카드 치수로 고치거나, 직접 잰 값이면 sizeBasis를 measured로 적어 주세요\./g, " 어느 쪽이 맞는지 재 봐 주세요."],
  [/ 위치를 옮기거나, 헤더로 서로 꽂히는 부품이면 stackedWith에 적어주세요\./g, " 위치를 옮겨야 해요."], [/ find_part_cards로 다시 찾아주세요\./g, ""]
];
/** 부품 번호를 이름으로, 칸 이름을 쉬운 말로 */
export function plainText(project: P, text: string): string {
  let out = text; for (const [re, to] of FIELD) out = out.replace(re, to);
  const names = partNames(project), refs = [...names.keys()].filter((r) => /^[A-Z][A-Z_]*\d+[A-Z]?$/.test(r)).sort((a, b) => b.length - a.length);
  if (!refs.length) return out;
  const labels = new Map<string, Set<string>>(); for (const x of [...(project.productForm?.internals ?? []), ...(project.assembly?.parts ?? [])]) if (x.label) labels.set(x.ref, (labels.get(x.ref) ?? new Set()).add(x.label));
  // "DISP1(0.96인치 OLED)가" · "DISP1 (OLED):" · "DISP1가" → "0.96인치 OLED가"
  return out.replace(new RegExp(`(?<![A-Za-z0-9_])(${refs.join("|")})(?![A-Za-z0-9_])(?: ?\\(([^()]*(?:\\([^()]*\\))?[^()]*)\\))?(을|를|이|가|과|와|은|는)?(?![가-힣])`, "g"), (_m, ref: string, said: string | undefined, tail: string | undefined) => {
    // 글이 이미 이름을 달아 두었으면 번호만 뗀다: "DISP1(얼굴 화면 OLED)" → "얼굴 화면 OLED"
    const name = said && labels.get(ref)?.has(said) ? said : names.get(ref)!;
    const shown = said && !name.includes(said) && !said.includes(name) ? `${name}(${said})` : name;
    return tail ? josa(shown, PAIR[tail]) : shown;
  });
}
/** 결합하는 상대: 부위 이름, 아니면 쉬운 말 */
export const joinTarget = (project: P, to: string): string => project.housing?.regions.find((r) => r.id === to)?.name ?? ({ internal: "안 부품", base: "바닥판" } as Record<string, string>)[to] ?? partNames(project).get(to) ?? to;
