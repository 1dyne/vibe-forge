import type { LocalProject } from "../project-types";
import { BREADBOARD } from "./breadboard";
import { computerPlan } from "./computer";
import { perDevice } from "./devices";
import type { GuideState } from "./types";

// 잇는 방식: 브레드보드에서 먼저 꽂아 볼지, 바로 납땜할지.
// 사람이 만들기 화면에서 고르든 대장이 설계도(set_build_plan)에서 고르든 같은 값(buildPlan.connection.method) 하나를 바꾼다.
// 대화의 말을 읽어 몰래 바꾸지 않는다.

type P = Pick<LocalProject, "build"> & Partial<Pick<LocalProject, "buildPlan" | "assembly">>;
export type ConnectWay = "solder" | "breadboard";

/** 조립 가이드가 브레드보드에 꽂아 보는 연습이다 */
const practiceGuide = (p: P) => p.assembly?.base?.kind === "breadboard" && !!p.assembly.steps?.length;
/** 회로가 브레드보드를 부품으로 쓰면 선이 그 판을 지난다: 방식만 바꿔서는 배선이 맞지 않는다(회로를 고쳐야 한다) */
const throughBoard = (p: P) => !!p.build?.blueprint.components.some((c) => BREADBOARD.test(c.valueOrModel));

/** 리눅스 컴퓨터 한 대짜리는 카드·케이스·설정의 순서라 잇는 방식을 고르지 않는다 */
const onlyComputer = (p: P) => !perDevice(p as LocalProject) && !!computerPlan(p as LocalProject);

/** 지금 방식. 고를 것이 없는 설계(이을 선이 없음, 브레드보드가 회로의 부품, 원래 브레드보드를 쓰지 않음)면 null */
export function connectWay(p: P): ConnectWay | null {
  const plan = p.buildPlan?.connection;
  if (!plan || !p.build?.blueprint.nets.length || throughBoard(p) || onlyComputer(p)) return null;
  if (plan.method === "solder") return practiceGuide(p) || plan.before ? "solder" : null;
  return practiceGuide(p) || plan.method === "breadboard" ? "breadboard" : null;
}
/** 바로 납땜: 브레드보드 연습 단계를 빼고 회로 기록으로 만든 납땜 단계를 쓴다. 이 값이 참일 때만 달라진다 */
export const solderDirect = (p: P): boolean => connectWay(p) === "solder";

/** 고른 방식을 설계도에 적는다. 바꾸기 전의 값은 되돌릴 수 있게 함께 둔다 */
export function chooseWay(p: P, way: ConnectWay): boolean {
  const now = connectWay(p), plan = p.buildPlan;
  if (!now || !plan) return false;
  if (now === way) return true;
  const old = plan.connection;
  plan.connection = way === "solder"
    ? { method: "solder", why: "브레드보드 없이 바로 납땜해요. 하나만 먼저 납땜해 합선과 전원을 확인하고, 전지는 마지막에 이어요.", before: { method: old.method, why: old.why } }
    : old.before ? { ...old.before } : { method: "mixed", why: "브레드보드에서 먼저 꽂아 보고, 되는 것을 확인한 뒤 납땜해요." };
  return true;
}

/** 바로 납땜하면 사지 않는 것. 점퍼선만 적힌 줄은 남긴다: 잘라서 납땜할 전선으로 쓴다 */
export const unusedWhenDirect = (p: P, name: string): boolean => solderDirect(p) && BREADBOARD.test(name);

/** 조립 가이드에는 있는데 회로 기록에는 없는 부품. 회로로 만든 납땜 단계에 나오지 않으므로 사람에게 알린다 */
export function guideOnlyParts(p: P): string[] {
  if (!solderDirect(p)) return [];
  const known = new Set(p.build!.blueprint.components.map((c) => c.ref));
  return [...new Set(p.assembly?.parts?.filter((x) => !known.has(x.ref) && !BREADBOARD.test(x.label)).map((x) => x.label) ?? [])];
}

/** 납땜과 그 확인: 꽂아 볼 때와 납땜한 뒤에 따로 하는 일이다 */
const JOINING = /^(solder|joint|check:(joint|short|power-on))/;
/**
 * 방식이 바뀌어도 사람이 끝낸 기록을 잃지 않게 옮긴다. 화면에서 바꾸든 대장이 설계도를 바꾸든 가이드를 다시 만들 때 한 번 부른다.
 * 연습 뒤의 납땜 단계는 이름 앞에 'real:'이 붙는다. 꽂아 놓고 한 합선·전원 확인은 납땜한 것의 확인이 아니므로 'bread:'로 옮겨 두고, 납땜한 뒤에 다시 본다.
 */
export function carryResults(state: GuideState, way: ConnectWay): GuideState {
  const [from, to] = way === "solder" ? ["real:", "bread:"] : ["bread:", "real:"], results: GuideState["results"] = {};
  for (const [k, r] of Object.entries(state.results)) if (JOINING.test(k)) results[to + k] = r; else if (k.startsWith(from) && JOINING.test(k.slice(from.length))) results[k.slice(from.length)] = r; else if (!(k in results)) results[k] = r;
  const rename = (id: string) => (id.startsWith(from) ? id.slice(from.length) : JOINING.test(id) ? to + id : id);
  // 단계 안에서 하나씩 끝낸 자리도 같은 규칙으로 이름이 바뀐다 (solder-plan.ts의 renameJoin)
  const ticks = Object.fromEntries(Object.entries(state.ticks ?? {}).map(([k, v]) => { const [, head, id] = /^(hole:|cut:)?(.*)$/.exec(k)!; return [head ? head + (id.startsWith(from) ? id.slice(from.length) : id.startsWith(to) ? id : to === "real:" ? to + id : id) : k, v]; }));
  return { ...state, ...(state.ticks ? { ticks } : {}), results, fixes: state.fixes.map((f) => ({ ...f, beforeId: rename(f.beforeId) })), stuck: state.stuck.map((x) => ({ ...x, stepId: rename(x.stepId) })) };
}
