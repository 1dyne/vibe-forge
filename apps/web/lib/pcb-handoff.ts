import type { CircuitComponent, LocalProject } from "./project-types";
import { footprint } from "./form-check";
import { findCard } from "./parts/catalog";
import { isWearable } from "./scope";
import { innerSpace } from "./shape/record";

// 기판(PCB·PCBA) 제안: 달그락은 산 모듈과 선으로 만드는 데까지만 설계한다. 기판은 그리지 않는다.
// 이 파일은 "이 프로젝트에 전용 기판을 꺼낼 만한가"만 판단한다. 내려받는 묶음은 lib/pcb-package.ts.
//
// 하나만 만들어 쓰는 보통의 물건에는 꺼내지 않는다. 팔고 싶다는 말만으로도 꺼내지 않는다:
// 꽂기만 하면 끝나는 물건은 여러 개를 만들어도 기판이 필요 없다. 까닭이 회로나 말에서 읽힐 때만 꺼낸다.
//   factory  사람이 기판이나 공장 제작을 바란다 (이것만은 회로가 없어도 알려 준다)
//   many     여러 개를 만들거나 팔 생각인데, 하나마다 손으로 이을 곳이 많다
//   tiny     모듈만으로 정해 둔 크기 안이 거의 찬다
//   bare     모듈로 나오지 않은 칩을 쓴다 (손납땜이 어렵다)
//   shake    몸에 차거나 흔들리는데 이은 곳이 많다
// 계산만 한다(Node 모듈 없음). 화면도 이 파일을 읽는다.

export type PcbReasonId = "factory" | "many" | "tiny" | "bare" | "shake";
export type PcbReason = { id: PcbReasonId; /** 화면에 보이는 까닭 한 줄 */ text: string };
export type PcbHandoff = {
  /** 꺼낼 만한가 */
  suggest: boolean;
  reasons: PcbReason[];
  /** 만들 개수. 사람이 말했거나 설계에 적힌 것만. 모르면 null */
  quantity: number | null;
  /** 여러 개를 만들거나 팔 뜻이 있다. 이것만으로는 꺼내지 않는다 */
  wantsMany: boolean;
  /** 손으로 이을 곳의 수 */
  joints: number;
  /** 회로가 있어 내려받을 것이 있다 */
  ready: boolean;
};

/** 손으로 이을 곳이 이보다 적으면 여러 개를 만들어도 손으로 할 만하다고 본다. 달그락이 정한 어림 기준 */
export const MANY_JOINTS = 10;
/** 흔들리는 물건에서 이은 곳이 이만큼이면 풀릴 자리가 많다고 본다. 어림 기준 */
export const SHAKE_JOINTS = 24;
/** 여러 개로 치는 수 */
export const MANY_UNITS = 5;
/** 부품 부피가 안쪽의 이만큼이면 선과 손이 들어갈 자리가 없다고 본다. 어림 기준 */
export const TIGHT_FILL = 0.75;

// ── 사람의 말 ───────────────────────────────────────────────────────────────

/** 이 말이 붙은 '맡기기'는 출력·케이스 이야기다 */
const NOT_BOARD = /출력|프린트|프린팅|프린터|케이스|하우징|아크릴|레이저|도색|배송|설치/;
const BOARD_WORD = /PCBA?|(?<!만능\s?)(?<!퍼프\s?)기판|회로|납땜|조립|제품|양산/i;
const FACTORY = /(공장|제조사|제작\s?업체|업체)[^\n]{0,12}(맡기|맡겨|맡길|의뢰|주문|부탁|만들어\s?(달|주)|만들고\s?싶|찍어)|외주[^\n]{0,8}(맡기|맡겨|맡길|주고|줄|로|제작|생산|하고\s?싶)|위탁\s?생산/;
const BOARD_WISH = /(PCBA?|(?<!만능\s?)(?<!퍼프\s?)기판)[^\n]{0,14}(만들|맡기|맡겨|맡길|주문|뽑|제작|설계|의뢰|하고\s?싶|원해|바꾸)/i;
const PRODUCT = /제품화|상품화|양산|대량\s?(생산|제작)|팔고\s?싶|팔려고|팔아\s?보|팔\s?(예정|계획)|판매하고\s?싶|판매하려|판매할|판매용|정식\s?출시/;
const COUNT = /(\d{1,5})\s?(개|대|세트)(?:\s?(?:를|을|씩|정도|쯤|만))*\s?(?:더\s?)?(만들|제작|생산|팔|판매|나눠|나누|선물|돌리)/;
const SEVERAL = /여러\s?(개|대)(?:를|씩)?\s?(만들|제작|생산|팔|판매|나눠|나누|선물|돌리)/;
/** 만드는 물건이 아니라 물건에 달리는 것의 개수: "버튼 10개 만들어 주세요" */
const PIECE = /(버튼|단추|구멍|센서|LED|엘이디|전구|화면|칸|다리|서랍|바퀴|모터|나사|알람|메뉴|채널)[은는이가을를도]?\s*$/i;
const DENY = /지\s?(않|말|마)|안\s?(할|해|맡|팔|만들)|말고|없이|아니|싫|없어|없는|없습니다|필요\s?없/;
const DENY_ONLY = /(팔|판매하|제품화하|상품화하|양산하|맡기)지(는|도)?\s?(않|말|마)|(안|못)\s?(팔|맡길|맡겨)/;

type Wish = { factory: boolean; product: boolean; quantity: number | null; several: boolean };
const clauses = (text: string) => text.split(/[.!?\n,]|(?<=는데|지만|니까|거든요|어요|아요|에요|예요|해요|워요)\s/).map((s) => s.trim()).filter(Boolean);

/** 사람이 적은 말에서 뜻을 읽는다. 뒤에 한 말이 앞의 말을 고친다("팔고 싶어요" → "파는 건 안 할래요") */
export function readWish(texts: string[]): Wish {
  const wish: Wish = { factory: false, product: false, quantity: null, several: false };
  for (const text of texts) for (const line of clauses(text)) {
    const about = !NOT_BOARD.test(line) || BOARD_WORD.test(line);
    // 싫다는 말은 그 낱말 뒤에서만 찾는다: "직접 만들기 싫어서 공장에 맡기고 싶어요"는 바라는 말이다
    const denied = (at: number) => DENY_ONLY.test(line) || DENY.test(line.slice(at));
    const factory = (about ? FACTORY.exec(line) : null) ?? BOARD_WISH.exec(line);
    const named = /공장|외주|업체|PCB|(?<!만능\s?)기판/i.exec(line);
    if (factory) wish.factory = !denied(factory.index);
    else if (named && about && denied(named.index)) wish.factory = false;
    const product = PRODUCT.exec(line);
    if (product) wish.product = !denied(product.index);
    else if (DENY_ONLY.test(line) && !/맡기|맡길|맡겨/.test(line)) wish.product = false;
    const count = COUNT.exec(line) ?? SEVERAL.exec(line);
    if (count && !PIECE.test(line.slice(0, count.index)) && !denied(count.index)) {
      const n = Number(count[1]);
      if (Number.isFinite(n)) { wish.quantity = n; wish.several = n >= MANY_UNITS; } else wish.several = true;
    }
  }
  return wish;
}

/** 붙여 넣은 긴 글(자료)은 사람의 뜻으로 읽지 않는다 */
const MAX_TALK = 800;
function personTexts(project: LocalProject): string[] {
  const said = (project.messages ?? []).filter((m) => m.role === "user" && !m.button).map((m) => m.text);
  const known = (project.known ?? []).filter((k) => k.kind !== "assume").map((k) => `${k.topic} ${k.text}`);
  return [project.idea, ...known, ...said].filter((t): t is string => !!t && t.length <= MAX_TALK);
}

// ── 회로 ───────────────────────────────────────────────────────────────────

/** 연습할 때 꽂는 판과 선. 기판이 대신하므로 기판의 부품이 아니다 */
export const isBreadboard = (c: Pick<CircuitComponent, "valueOrModel">) => /브레드\s?보드|breadboard|만능\s?기판|퍼프\s?보드|perfboard|점퍼\s?선|jumper\s?wire/i.test(c.valueOrModel);
export const refOf = (member: string) => member.split(".")[0]!;
/** 손으로 잇지 않는 방식 */
const PLUGGED = new Set(["builtin", "socket", "qwiic", "grove"]);

/** 손으로 이을 곳: 꽂기만 하는 부품과 브레드보드를 뺀, 회로에 물린 단자의 수 */
export function handJoints(project: LocalProject, only?: Set<string>): number {
  const bp = project.build?.blueprint;
  if (!bp) return 0;
  const whole = project.buildPlan?.connection.method ?? "";
  const byHand = new Set(bp.components.filter((c) => !isBreadboard(c) && !PLUGGED.has(c.connection ?? whole)).map((c) => c.ref));
  return new Set(bp.nets.flatMap((n) => n.members).filter((m) => byHand.has(refOf(m)) && (!only || only.has(refOf(m))))).size;
}

/** 다리가 밖으로 나오지 않거나 아주 촘촘한 칩의 포장 이름, 또는 모듈이 없다고 적은 말 */
const FINE_CHIP = /\b(V?QFN|DFN|WSON|LQFP|TQFP|QFP|W?LCSP|BGA|LGA|T?SSOP|VSSOP)(?=[-\s\d)]|$)|베어\s?칩|칩만|칩\s?단품|bare\s?(chip|die)/i;
const MODULE = /모듈|브레이크\s?아웃|breakout|module|보드|board|\bDK\b|dev\s?kit|키트|DIP/i;
export const bareChips = (components: CircuitComponent[]) => components.filter((c) => FINE_CHIP.test(c.valueOrModel) && !MODULE.test(c.valueOrModel) && !findCard(c.catalogId));

/** 기판에 옮기면 작아지는 것이 아니라 그대로 자리를 차지하는 것 */
const STAYS = /motor|servo|actuator|battery|display|speaker|모터|서보|전지|배터리|화면|스피커|액추에이터/i;

/** 정해 둔 크기 안에서 부품이 차지하는 정도. 크기나 부품 자리를 모르면 null */
export function moduleFill(project: LocalProject): { fill: number; /** 부품 부피 가운데 모듈·보드의 몫 */ modules: number } | null {
  const form = project.productForm;
  if (!form?.internals.length) return null;
  const vol = (s: readonly number[]) => s[0]! * s[1]! * s[2]!;
  const choice = project.housingChoice;
  const measured = choice?.chosen === "ready_made" ? choice.candidates.filter((c) => c.basis === "measured" && c.measuredInnerMm).map((c) => vol(c.measuredInnerMm!)) : [];
  const bodies = (project.shapeRecord?.bodies ?? []).map((b) => innerSpace(b.shell)).filter((x): x is NonNullable<typeof x> => !!x).map((x) => vol(x.size) * (x.round ? Math.PI / 4 : 1));
  const room = measured.length ? Math.max(...measured) : bodies.length ? bodies.reduce((a, b) => a + b, 0) : form.shape.reduce((a, s) => a + vol(s.size), 0);
  if (room <= 0) return null;
  const comps = new Map((project.build?.blueprint.components ?? []).map((c) => [c.ref, c]));
  const inside = form.internals.filter((p) => { const c = comps.get(p.ref); return !c || (c.connection !== "builtin" && !isBreadboard(c)); });
  const all = inside.reduce((a, p) => a + vol(footprint(p)), 0);
  const stay = inside.filter((p) => { const c = comps.get(p.ref), card = findCard(p.catalogId ?? c?.catalogId); return card?.type === "actuator" || card?.type === "display" || STAYS.test(`${c?.type ?? ""} ${c?.valueOrModel ?? ""} ${p.label}`); }).reduce((a, p) => a + vol(footprint(p)), 0);
  return all > 0 ? { fill: all / room, modules: (all - stay) / all } : null;
}

const SHAKES = /드론|자전거|오토바이|킥보드|스케이트보드|RC\s?카|러닝|달리기|진동이\s?(심|많|큰)|차량/i;

/** 이 프로젝트에 기판을 꺼낼 만한가 */
export function pcbHandoff(project: LocalProject): PcbHandoff {
  const bp = project.build?.blueprint;
  const wish = readWish(personTexts(project));
  const joints = handJoints(project);
  const repeated = (bp?.units ?? []).filter((u) => u.count >= MANY_UNITS && handJoints(project, new Set(u.refs)) >= 1).sort((a, b) => b.count - a.count)[0];
  const wantsMany = wish.product || wish.several || project.workflow?.profile?.purpose === "sell";
  const quantity = wish.quantity ?? repeated?.count ?? null;
  const reasons: PcbReason[] = [];

  if (wish.factory) reasons.push({ id: "factory", text: "공장 제작을 원한다고 하셨어요." });
  // 같은 장치를 여러 대 만드는 설계는 한 대의 이을 곳에 대수를 곱한 만큼 손이 간다
  if (wantsMany && joints >= MANY_JOINTS) reasons.push({ id: "many", text: `하나에 이을 곳이 ${joints}군데라, 여러 개를 손으로 만들기는 어려워요.` });
  else if (repeated && handJoints(project, new Set(repeated.refs)) >= MANY_JOINTS) reasons.push({ id: "many", text: `같은 장치 ${repeated.count}대에 이을 곳이 ${handJoints(project, new Set(repeated.refs)) * repeated.count}군데예요.` });
  const fill = moduleFill(project);
  if (bp && fill && fill.fill >= TIGHT_FILL && fill.modules >= 0.25) reasons.push({ id: "tiny", text: `모듈만으로 안쪽이 ${fill.fill >= 1 ? "넘쳐요" : `${Math.round(fill.fill * 100)}% 차요`}. 선이 지날 자리가 없어요.` });
  const chips = bareChips(bp?.components ?? []);
  if (chips.length) reasons.push({ id: "bare", text: `${chips[0]!.valueOrModel}${chips.length > 1 ? ` 외 ${chips.length - 1}개` : ""}: 다리가 촘촘해 손납땜이 어려운 칩이에요.` });
  const worn = isWearable(project), shaken = SHAKES.test(`${project.idea ?? ""} ${project.name}`);
  if ((worn || shaken) && joints >= SHAKE_JOINTS) reasons.push({ id: "shake", text: `${worn ? "몸에 차서" : "쓸 때"} 흔들리는데 이은 곳이 ${joints}군데예요. 풀릴 자리가 많아요.` });

  return { suggest: reasons.length > 0, reasons, quantity, wantsMany, joints, ready: !!bp?.nets.length };
}

// ── 화면의 글 ───────────────────────────────────────────────────────────────

/**
 * 마을 연결 자리. 달그락 마을에서 기판 설계자를 이어 주게 되면 여기에 주소를 넣는다.
 * 비어 있으면 화면은 의뢰서를 들고 직접 찾아가는 길만 보인다. 마을 쪽에서 고칠 곳은 이 한 줄이다.
 */
export const VILLAGE_DESIGNER_PATH: string | null = null;

export const PCB_WORDS = {
  title: "기판 제작",
  what: [
    { name: "PCB", text: "부품 자리와 선이 새겨진 전용 판이에요." },
    { name: "PCBA", text: "그 판에 부품까지 붙여서 받는 거예요." }
  ],
  first: "지금 모듈 버전이 먼저 잘 돼야 해요. 확인한 연결을 기판으로 옮겨요.",
  time: "설계·제작·배송에 몇 주 걸려요. 틀리면 고쳐서 다시 주문해요.",
  limit: "달그락은 기판을 그리지 않아요. 설계자가 시작할 자료를 드려요.",
  next: [
    { name: "설계자에게 맡기기", text: "의뢰서와 자료 묶음을 그대로 전해요." },
    { name: "직접 주문하기", text: "제작사에는 기판 도면 파일이 필요해요. 도면을 먼저 그려야 해요." }
  ],
  waiting: "회로가 정해지면 의뢰서를 받을 수 있어요."
} as const;

/** get_project에 싣는 짧은 기록. 대장은 이 값으로만 기판을 먼저 꺼낸다 */
export function pcbBrief(project: LocalProject) {
  const h = pcbHandoff(project);
  return { suggest: h.suggest, reasons: h.reasons.map((r) => r.text), ...(h.suggest ? { where: `화면의 '${PCB_WORDS.title}' 카드(상상하기·써 보기)${h.ready ? "에서 의뢰서와 자료 묶음을 받는다" : ". 자료는 회로가 정해진 뒤에 받는다"}` } : {}) };
}
