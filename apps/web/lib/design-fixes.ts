import { buildProgress } from "./forge-tabs";
import { breadCapacity, breadFit } from "./build-guide/breadboard";
import { bodyProblems, bodyShape } from "./housing-body";
import { designChecks } from "./checkers";
import { checkProductForm } from "./form-check";
import { BATTERY_CLOSED, batteryClosed } from "./housing-fit";
import { checkMockup } from "./mockup";
import { josa } from "./josa";
import { isComplete } from "./release";
import { workflowFor } from "./workflow";
import { usbBackfeed } from "./build-guide/steps";
import type { LocalProject } from "./project-types";

// 만들기 전에 고칠 곳 한 곳. 몸체 검사와 브레드보드 검사는 작업대 안쪽 문서에서만 보여서, 사람은 부품이 안 들어가는 줄 모르고 출력했다.
// 상상하기의 작은 카드가 이것을 읽는다. 고치는 것은 대장이고(사람이 단추를 누른다), 막지는 않는다.

export type DesignFix = { id: string; /** 대장에게 보내는 글(치수가 든 설계의 말) */ text: string; /** 대장이 할 일 */ fix: string; /** 사람에게 보이는 글: 무엇이 틀렸는지 */ plain: string; /** 그대로 만들면 어떻게 되는지 */ then: string };
export type DesignFixes = { list: DesignFix[]; /** 고치지 않으면 나사 대신 양면테이프로 붙일 것 */ taped: string[] };

/** 단추가 대신 보내는 말의 첫 줄. 대화에는 '고칠 곳 고치기' 한 줄로 보인다(lib/action-line.ts) */
export const FIX_HEAD = "설계에서 고칠 곳을 고쳐 주세요.";
/** 안 부품이 바뀐 뒤 뽑을 조각을 다시 맞추는 단추가 보내는 말 */
export const REFIT_TEXT = "뽑을 조각을 다시 맞춰 주세요.\n안 부품이 바뀌었어요. 지금 부품의 크기와 자리에 맞게 조각의 모양을 고쳐 주세요.";

const first = (text: string) => text.split(/(?<=요\.)\s+/)[0];
/** 설계의 경고를 만드는 사람의 말로: 무엇이 틀렸고, 그대로 만들면 어떻게 되는지. 어디를 몇 mm 옮길지는 대장이 할 일이라 적지 않는다 */
export function plainFix(code: string, text: string): Pick<DesignFix, "plain" | "then"> {
  switch (code) {
    case "body-part-fit": return / 위로 [\d.]+mm 나와요/.test(text) ? { plain: text.replace(/ 위로 [\d.]+mm 나와요\./, "보다 높아서 위로 튀어나와요."), then: "그대로 만들면 위에 얹는 조각이 뜨거나 부품이 눌려요." } : { plain: first(text), then: "그대로 뽑으면 부품이 안 들어가서 그 조각을 다시 뽑아야 해요." };
    case "body-weight-touch": return { plain: first(text).replace(/ 사이가 [\d.]+mm뿐이에요/, "가 너무 가까워요").replace(/(보드|센서|화면|드라이버)가 너무/, (_m, w: string) => `${josa(w, "이가")} 너무`), then: "그대로 만들면 쇠가 전기 부품에 닿아 고장 나거나 뜨거워질 수 있어요." };
    case "body-board-flat": return { plain: `${text.split(" 핀이")[0]} 핀이 아래로 나와 있어서 바닥에 붙일 수 없어요.`, then: "그대로 만들면 보드가 고정되지 않고 선이 눌려 빠질 수 있어요." };
    case "body-usb-closed": return { plain: "코드를 넣는 USB 구멍이 몸체에 없어요.", then: "그대로 만들면 코드를 고칠 때마다 몸체를 열어야 해요." };
    case "body-parts-touch": return { plain: first(text), then: "그대로 만들면 둘 가운데 하나가 자리에 안 들어가요." };
    case "body-servo-size": return { plain: `${text.split("의 크기가")[0]}가 들어갈 자리가 실제 서보보다 작아요.`, then: "그대로 뽑으면 서보가 안 들어가요." };
    case "body-screw-blocked": return { plain: first(text).replace("날개 나사를 넣을 길을", "나사를 조일 드라이버의 길을"), then: "그대로 만들면 그 나사를 조일 수 없어서 팔이 헛돌 수 있어요." };
    case "body-feature-missing": return /선/.test(text) && !/나사/.test(text) ? { plain: `${text.split(":")[0]}에 선이 지나갈 구멍을 낼 수 없어요.`, then: "그대로 만들면 구멍을 손으로 뚫거나 선을 밖으로 빼야 해요." } : { plain: `${text.split(":")[0]}에 나사 구멍을 낼 자리가 모자라요.`, then: "그대로 만들면 그 자리는 나사 대신 양면테이프로 붙여요. 흔들리면 떨어질 수 있어요." };
    case "usb-feed": return { plain: "코드를 넣는 USB와 어댑터의 전기가 한 줄에서 만나요.", then: "그대로 만들면 USB를 꽂기 전에 언제나 어댑터부터 뽑아야 해요. 둘을 함께 꽂으면 보드나 컴퓨터가 상할 수 있어요." };
    case "outside": return { plain: `${josa(text, "이가")} 몸체 밖으로 나와요.`, then: "그대로 만들면 부품이 몸체에 안 들어가요." };
    case "overlap": return { plain: `${josa(text, "이가")} 같은 자리에 겹쳐 있어요.`, then: "그대로 만들면 둘 가운데 하나가 자리에 안 들어가요." };
    case "card_size": return { plain: `${text}의 크기가 알려진 부품과 달라요.`, then: "그대로 만들면 부품 자리가 안 맞을 수 있어요." };
    case "mockup": return { plain: `${text}: 정밀 목업의 치수가 맞지 않아요.`, then: "그대로 만들면 조각이나 부품이 서로 걸릴 수 있어요." };
    case "print": return { plain: `${josa(text, "은는")} 지금 치수로는 뽑기 어려워요.`, then: "그대로 뽑으면 조각이 안 나오거나 약해서 다시 뽑아야 해요." };
    case "tolerance": return { plain: `${text}의 끼우는 자리가 서로 맞지 않아요.`, then: "그대로 뽑으면 끼울 때 안 들어가거나 헐거워요." };
    case "bat-access": return { plain: "배터리를 갈거나 충전할 곳이 없어요.", then: "그대로 만들면 배터리가 부풀거나 뜨거워져도 바로 꺼낼 수 없어요." };
    case "bread-fit": return { plain: "보드가 넓어서 이 브레드보드에 바로 꽂을 수 없어요.", then: "그대로 만들면 보드를 옆에 두고 선을 하나씩 이어요. 이을 선이 늘어요." };
    case "bread-room": return { plain: "브레드보드에 선을 꽂을 구멍이 모자라요.", then: "그대로 만들면 구멍 몇 줄을 짧은 선으로 이어 써요. 할 일이 늘어요." };
    default: return { plain: first(text), then: "그대로 만들면 그 자리에서 다시 손봐야 할 수 있어요." };
  }
}

/** 얼마나 위험한가: 뜨거워지거나 합선되는 것 → 전기 부품이 상하는 것 → 부품이 눌리는 것 → 다시 만들 것 → 할 일이 느는 것. 급한 것을 먼저 보인다 */
const RANK: Array<[RegExp, number]> = [[/뜨거워|뜨겁|합선|불이 나|끼일|끼여|다칠/, 0], [/상할|고장/, 1], [/눌려|눌리/, 2]];
export const rankOf = (f: DesignFix): number => RANK.find(([re]) => re.test(f.then))?.[1] ?? (f.id.startsWith("bread-") ? 9 : 5);

/** 그대로 시작하기 전에 한 번 보여 줄 만큼 심한 것: 뜨거움·다침, 고장, 눌림, 그리고 안 들어가거나 다시 뽑아야 하는 것. 할 일이 조금 느는 것은 묻지 않는다 */
export const severeFixes = (fixes: DesignFixes): DesignFix[] => fixes.list.filter((f) => rankOf(f) <= 2 || (rankOf(f) < 9 && /안 들어가|다시 뽑|조각이 안 나오|안 나와/.test(f.then)));

/** 빌드 시작 바로 위에 보이는 한 줄: 고치지 않고 시작하면 어떻게 되는지 */
export function startAsIs(fixes: DesignFixes): string {
  const worst = fixes.list[0];
  if (worst && rankOf(worst) <= 1) return worst.then.split(/(?<=요\.)\s+/).at(-1)!.replace(/^(그대로 만들면 )?/, "그대로 시작하면 ");
  const some = (...codes: string[]) => fixes.list.some((f) => codes.some((c) => f.id.startsWith(c)));
  if (some("body-part-fit", "body-parts-touch", "body-servo-size")) return "그대로 시작하면 안 들어가는 부품이 있어서 조각을 다시 뽑아야 해요.";
  if (some("check-")) return "그대로 시작하면 만들다가 멈추고 고쳐야 할 수 있어요.";
  if (some("body-")) return "그대로 시작하면 몇 곳은 테이프로 붙이거나 다시 손봐야 해요.";
  return "그대로 시작해도 되지만 이을 선이 늘어요.";
}

/** 저장을 막지 않는 대신 여기에 남기는 검사 결과: 배치·정밀 목업·프린트·끼움에서 꼭 고칠 것. 몸체 검사(body-)와 배선은 각자의 자리에서 보인다 */
function saved(project: LocalProject): DesignFix[] {
  const out: DesignFix[] = [], names = new Map([...(project.productForm?.internals ?? []).map((n) => [n.ref, n.label] as const), ...(project.housing?.regions ?? []).map((r) => [r.id, r.name] as const)]), called = (refs: string[]) => [...new Set(refs.map((r) => names.get(r)).filter(Boolean))].join("와 ") || "몸체";
  /** code는 사람 말(plainFix)을 고르고, who는 그 말에 들어갈 이름이다 */
  const add = (code: string, id: string, who: string, text: string, fix: string) => { if (!out.some((f) => f.text === text)) out.push({ id: `check-${code}:${id}`, text, fix, ...plainFix(code, who) }); };
  const assembled = !!bodyShape(project); // 조립하는 몸체의 자리는 몸체 검사가 창과 축까지 헤아려 따로 본다
  if (batteryClosed(project)) add("bat-access", "", "", BATTERY_CLOSED, "전지를 꺼내거나 충전할 곳을 하우징에 만들어요.");
  if (project.productForm) for (const f of checkProductForm(project.productForm)) if (f.severity === "blocked" && !(f.code === "outside" && assembled)) add(f.code, f.refs.join("+"), called(f.refs), f.message, "");
  if (project.preciseMockup) for (const c of checkMockup(project.preciseMockup).failed) add("mockup", c.id, c.title, `${c.title}: ${c.detail}.`, "정밀 목업의 자리나 크기를 고쳐요.");
  const checks = designChecks(project);
  for (const r of [checks.print, checks.tolerance]) for (const f of r?.findings ?? []) if (f.severity === "blocked" && !f.ruleId.startsWith("body-")) add(f.checker, `${f.ruleId}:${f.affected.join("+")}`, called(f.affected), f.text ?? f.message, f.fixText ?? f.fix ?? "");
  return out;
}

export function designFixes(project: LocalProject): DesignFixes {
  const none = { list: [], taped: [] };
  try {
    const bread = [{ code: "bread-fit", x: breadFit(project) }, { code: "bread-room", x: breadCapacity(project) }].filter(({ x }) => !!x).map(({ code, x }): DesignFix => ({ id: code, text: x!.message, fix: "브레드보드를 맞는 것으로 바꿔요.", ...plainFix(code, x!.message) }));
    const body = bodyProblems(project).map((p): DesignFix => ({ id: `${p.code}:${p.refs.join("+")}:${p.text}`, text: p.text, fix: p.fix, ...plainFix(p.code, p.text) }));
    const shape = bodyShape(project), eared = new Set([...(shape?.regions.values() ?? [])].flatMap((r) => [...r.ears]));
    const taped = shape ? [...shape.layout.parts.values()].filter((p) => p.shaft && !eared.has(p.ref)).map((p) => p.name) : [];
    // 테이프로 붙이게 되는 서보는 그 까닭을 말하는 줄에 함께 적는다. 따로 떨어진 줄은 무엇 때문인지 알 수 없다
    const why = body.find((f) => f.id.startsWith("body-feature-missing") && /나사 대신 양면테이프/.test(f.then)) ?? body.find((f) => /^body-(servo-size|part-fit)/.test(f.id) && taped.some((n) => f.text.includes(n)));
    if (why && taped.length) why.then = /나사 대신/.test(why.then) ? `그대로 만들면 ${josa(taped.join("·"), "은는")} 나사 대신 양면테이프로 붙여요. 흔들리면 떨어질 수 있어요.` : `${why.then} ${josa(taped.join("·"), "은는")} 나사 대신 양면테이프로 붙여요.`;
    const feed = usbBackfeed(project), power: DesignFix[] = feed ? [{ id: "usb-feed", text: `USB의 5V와 어댑터의 5V가 ${feed.net} 줄에서 바로 만나요(${feed.pin}).`, fix: `${feed.net} 줄과 ${feed.pin} 사이에 쇼트키 다이오드(1N5819 등)를 넣어 USB의 전기가 서보로 거꾸로 가지 않게 해요.`, ...plainFix("usb-feed", "") }] : [];
    return { list: [...body, ...power, ...saved(project), ...bread].map((f, i) => ({ f, i })).sort((a, b) => rankOf(a.f) - rankOf(b.f) || a.i - b.i).map(({ f }) => f), taped };
  } catch { return none; }
}

/** 카드를 띄울 때인가: 고칠 것이 있고, 아직 만들기를 시작하지 않았다(손을 댄 뒤에는 설계를 바꾸라고 부추기지 않는다) */
export const showFixes = (project: LocalProject, fixes: DesignFixes) => fixes.list.length > 0 && !(buildProgress(project)?.done ?? 0);

/** 시작한 뒤에도 준비하기·만들기·파일을 받는 자리에 짧게 남긴다. 다 만들었으면 보이지 않는다 */
export const leftFixes = (project: LocalProject, fixes: DesignFixes) => fixes.list.length > 0 && workflowFor(project).phase === "workshop" && !buildProgress(project)?.finished && !isComplete(project);

export const fixText = (fixes: DesignFixes) => [FIX_HEAD, ...fixes.list.map((f) => `- ${f.text} ${f.fix}`)].join("\n");
