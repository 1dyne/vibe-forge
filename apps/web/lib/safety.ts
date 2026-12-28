import { builtInParts, sameItem } from "./parts-reconcile";
import { batteryClosed, cutWork } from "./housing-fit";
import type { LocalProject, SafetyItem, SafetyReview } from "./project-types";
import { findCard } from "./parts/catalog";
import { scopeSafety, type RiskDomain } from "./scope";

// 안전 검토 (명세서 2차 v0.1 §11). 조건에 맞으면 서버가 필수 항목을 넣는다(빼거나 지울 수 없다).
// 필수 항목은 서버의 글이 그대로 남고, AI가 무엇이라 적든 사람이 화면에서 확인해야 지나간다.
//
// 무엇이 들어 있는지는 이 순서로 안다: ① 부품 카드(종류·모터 표시) ② 회로에 적힌 부품의 종류(type)와
// 회로 사실(전원 계산의 전원, 전지 갈래, 드라이버에 물린 구동기, 서보 핀) ③ 그래도 모르면 이름의 낱말.
// AI가 영역(domains)을 적지 않아도 220V·드론·리튬·몸에 차는 것은 여기서 서버가 알아낸다.
const BATTERY_NAME = /BAT|배터리|전지|LiPo|Li-?ion|리튬|18650|21700|(?<!load ?)cell|PiSugar|파이슈가|UPS\s?HAT|보조 ?배터리/i;
const BATTERY_KIND = /batter|배터리|전지|cell|lipo|리튬/i;
/** 리튬이 아닌 것이 분명한 전지(건전지·충전지). 이것만 있으면 리튬 항목 대신 단락 항목 하나만 붙인다 */
const NOT_LITHIUM = /알카라인|alkaline|건전지|\bAAA?\b|NiMH|니켈|\b9\s?V\b/i;
const BATTERY_CARDS = ["lipo-1s-jstph", "holder-18650", "tp4056-protected", "lipo-2s-7v4-pack", "mcp73831-charger", "pisugar-3"];
const BATTERY_NET = /^(V?BATT?|BAT[+_-]?|VBAT.*|LIPO.*|CELL.*)$/i;
const MOTOR_KIND = /motor|servo|actuator|모터|서보|구동|액추에이터|펌프|pump|솔레노이드|solenoid|리니어|stepper|스텝/i;
const MOTOR_NAME = /모터|motor|서보|servo|SG90|MG9\d\d|N20|스텝|stepper|28BYJ|NEMA|펌프|pump|솔레노이드|solenoid|리니어 액추|actuator/i;
/** 구동기를 물리는 드라이버 카드. 드라이버가 있으면 그 뒤에 움직이는 것이 있다 */
const DRIVER_CARDS = ["drv8833-driver", "tb6612fng-driver", "pca9685-servo-driver", "drv2605l-haptic"];
const DRIVER_NAME = /드라이버|driver|L298|L9110|DRV8\d\d\d|TB6612|PCA9685|ULN2003|A4988|ESC/i;
const HOT = ["ams1117-3v3", "drv8833-driver", "mt3608-boost", "tp4056-protected"];
const MAINS = /220\s?V|110\s?V|AC\s?(전원|입력|220|110)|교류|콘센트|상용 ?전원|HLK-PM|mains|\bSSR\b|솔리드 ?스테이트/i;
const MAINS_NET = /^(AC[_-]?(L|N|IN)?|LIVE|NEUTRAL|L_?IN|N_?IN|220V.*|MAINS.*)$/i;
const RELAY = /릴레이|relay|\bSSR\b/i;
const DRONE_PART = /프로펠러|propeller|\bESC\b|브러시리스|brushless|BLDC|비행 ?컨트롤러|flight ?controller|쿼드콥터/i;
const DRONE_IDEA = /드론|쿼드콥터|drone|quadcopter/i;
const WEAR_IDEA = /몸에 (차|붙|감|거)|착용|웨어러블|wearable|손목 ?(밴드|에 차)|밴드형|입는|재활/i;

type Comp = NonNullable<LocalProject["build"]>["blueprint"]["components"][number];
const textOf = (c: Comp) => `${c.ref} ${c.valueOrModel}`;
const refOf = (member: string) => member.split(".")[0];

/** 전지: 카드·종류·회로 사실(전원 계산의 전원이 전지, 전지 이름의 전원 갈래)에서 먼저, 이름은 마지막에 본다 */
export function batteryFacts(project: LocalProject): { present: boolean; lithium: boolean; refs: string[] } {
  const comps = project.build?.blueprint.components ?? [];
  const nets = project.build?.blueprint.nets ?? [];
  const onBatNet = new Set(nets.filter((n) => n.kind === "power" && BATTERY_NET.test(n.name)).flatMap((n) => n.members.map(refOf)));
  const boards = new Set(comps.filter((c) => findCard(c.catalogId)?.type === "board").map((c) => c.ref));
  const hits = comps.filter((c) => {
    if (BATTERY_CARDS.includes(c.catalogId ?? "")) return true;
    if (BATTERY_KIND.test(c.type)) return true;
    // 전지 이름의 전원 갈래에 물린 전원 부품(보드가 아닌 것): 전지이거나 전지를 다루는 모듈이다
    if (onBatNet.has(c.ref) && !boards.has(c.ref) && (findCard(c.catalogId)?.type ?? "power") === "power") return true;
    // 이름은 마지막: 카드가 전원 부품이 아니라고 말하면 이름만으로 전지로 보지 않는다
    const card = findCard(c.catalogId);
    return (!card || card.type === "power") && (BATTERY_NAME.test(c.ref) || BATTERY_NAME.test(c.valueOrModel));
  });
  const source = project.power?.source;
  const bySource = source?.kind === "battery";
  const present = hits.length > 0 || bySource || onBatNet.size > 0;
  const names = `${hits.map(textOf).join(" ")} ${bySource ? source?.part ?? "" : ""}`;
  // 리튬이 아니라고 분명히 적힌 경우만 뺀다. 모르면 리튬으로 본다(안전한 쪽)
  const lithium = present && !(NOT_LITHIUM.test(names) && !/리튬|LiPo|Li-?ion|18650|21700|3\.7\s?V|7\.4\s?V/i.test(names));
  return { present, lithium, refs: hits.map((c) => c.ref) };
}

/** 움직이는 것: 모터 카드, 종류가 구동기인 부품, 드라이버에 물린 것, 서보 핀. 이름은 마지막에 본다 */
export function motorRefs(project: LocalProject): string[] {
  const blueprint = project.build?.blueprint;
  const comps = blueprint?.components ?? [];
  const refs = new Set<string>();
  const drivers = new Set<string>();
  for (const c of comps) {
    const card = findCard(c.catalogId);
    const driver = DRIVER_CARDS.includes(c.catalogId ?? "") || (!card && DRIVER_NAME.test(`${c.type} ${c.valueOrModel}`));
    if (driver) drivers.add(c.ref);
    if (card?.isMotor || (card ? card.type === "actuator" : MOTOR_KIND.test(c.type) || MOTOR_NAME.test(c.valueOrModel))) refs.add(c.ref);
  }
  // 드라이버의 출력 쪽에 함께 물린 부품(보드·전원·수동 부품이 아닌 것)은 구동기다
  for (const net of blueprint?.nets ?? []) {
    if (net.kind !== "signal" || !net.members.some((m) => drivers.has(refOf(m)) && /OUT|M[0-9AB]?[+-]|MOTOR|PWM\d/i.test(m.split(".")[1] ?? ""))) continue;
    for (const m of net.members) {
      const c = comps.find((x) => x.ref === refOf(m));
      const type = findCard(c?.catalogId)?.type;
      if (c && !drivers.has(c.ref) && type !== "board" && type !== "power" && type !== "passive") refs.add(c.ref);
    }
  }
  // 서보 핀이 잡혀 있으면 서보가 있다(부품 목록에 이름이 달라도)
  if (!refs.size && blueprint?.firmware?.pinAssignments?.some((p) => p.role === "servo")) refs.add("서보");
  return [...refs];
}

/** 진동 모터(동전형·LRA)와 그 드라이버: 떨기만 하고 손가락·머리카락이 끼일 만큼 움직이는 곳이 없다 */
const VIBRATION = /진동|vibrat|haptic|햅틱|\bERM\b|\bLRA\b|coin ?(type )?motor/i;
const VIBRATION_CARDS = ["vibration-motor-coin-10mm", "drv2605l-haptic"];
const isVibration = (c: Comp) => VIBRATION_CARDS.includes(c.catalogId ?? "") || VIBRATION.test(`${c.type} ${c.valueOrModel}`);

/**
 * 끼임 주의가 필요한 것: 돌거나 밀고 당기는 구동기(모터·서보·펌프·솔레노이드…). 진동 모터는 뺀다.
 * 진동 드라이버에만 물려 있어 구동기로 잡힌 부품(진동자)도 뺀다.
 */
export function pinchRefs(project: LocalProject): string[] {
  const blueprint = project.build?.blueprint;
  const comps = blueprint?.components ?? [];
  const haptic = new Set(comps.filter((c) => c.catalogId === "drv2605l-haptic" || /DRV2605|haptic|햅틱|진동 ?드라이버/i.test(`${c.type} ${c.valueOrModel}`)).map((c) => c.ref));
  const movers = new Set(comps.filter((c) => !isVibration(c) && !haptic.has(c.ref) && (findCard(c.catalogId)?.isMotor || MOTOR_KIND.test(c.type) || MOTOR_NAME.test(c.valueOrModel))).map((c) => c.ref));
  return motorRefs(project).filter((ref) => {
    const c = comps.find((x) => x.ref === ref);
    if (!c) return true;
    if (isVibration(c) || haptic.has(ref)) return false;
    if (movers.has(ref)) return true;
    // 드라이버 출력에 물려서만 구동기로 잡힌 부품: 진동 드라이버에만 물려 있으면 진동자다
    const drivenBy = (blueprint?.nets ?? []).filter((n) => n.members.some((m) => refOf(m) === ref)).flatMap((n) => n.members.map(refOf)).filter((r) => r !== ref);
    return !(drivenBy.some((r) => haptic.has(r)) && !drivenBy.some((r) => { const d = comps.find((x) => x.ref === r); return !!d && !haptic.has(r) && DRIVER_NAME.test(`${d.type} ${d.valueOrModel}`); }));
  });
}

/** 사람이 읽는 부품 이름: 모델 이름이 있으면 그것, 없으면 기호 */
const partName = (project: LocalProject, ref: string) => { const c = project.build?.blueprint.components.find((x) => x.ref === ref); return (c?.valueOrModel || ref).slice(0, 30); };

/** 부품과 회로에서 서버가 알아낸 위험 영역. AI가 급 안내(domains)에 적은 것과 합쳐 쓴다 */
export function derivedDomains(project: LocalProject): RiskDomain[] {
  const blueprint = project.build?.blueprint;
  const comps = blueprint?.components ?? [];
  const parts = comps.map((c) => `${c.type} ${c.valueOrModel}`).join(" | ");
  const idea = `${project.name} ${project.idea}`;
  const out = new Set<RiskDomain>();
  if (batteryFacts(project).lithium) out.add("lithium");
  const source = project.power?.source;
  if (MAINS.test(parts) || (blueprint?.supplyVoltage ?? 0) >= 50 || (source?.voltage ?? 0) >= 50 || (blueprint?.nets ?? []).some((n) => MAINS_NET.test(n.name)) || MAINS.test(idea)) out.add("mains");
  if (DRONE_PART.test(parts) || DRONE_IDEA.test(idea)) out.add("drone");
  if (project.housing?.environment?.skinContact || WEAR_IDEA.test(`${idea} ${project.productForm?.summary ?? ""}`)) out.add("wearable");
  return [...out];
}

export function requiredSafety(project: LocalProject): SafetyItem[] {
  const comps = project.build?.blueprint.components ?? [];
  const env = project.housing?.environment;
  const items: SafetyItem[] = [];
  const add = (id: string, topic: string, text: string) => items.push({ id, topic, text, status: "unknown", required: true });
  const cells = batteryFacts(project);
  const battery = cells.lithium;
  // 전지가 완제품 보드 안에 들어 있으면(따로 고르거나 선을 잇는 전지가 없으면) 전지 고르기·단자 절연은 이 설계에 없는 일이다.
  // 충전할 때와 부풀었을 때의 주의만 남긴다. 회로가 아직 없으면 모르는 것이니 다 묻는다(안전한 쪽).
  const builtIn = builtInParts(project);
  const sourcePart = project.power?.source.kind === "battery" ? project.power.source.part ?? "" : "";
  const looseCell = !comps.length || cells.refs.some((ref) => !builtIn.has(ref)) || (!!sourcePart && !/내장|built[- ]?in|들어 있/i.test(sourcePart) && !cells.refs.length && !comps.some((c) => (c.type === "board" || c.type === "controller") && (sameItem(c.valueOrModel, sourcePart) || /내장 ?(전지|배터리)|built[- ]?in batt/i.test(`${c.valueOrModel} ${c.reason}`))));
  if (cells.present && !cells.lithium && looseCell) add("bat-short", "전지", "전지 단자·전선이 서로 닿지 않게 절연(열수축·테이프)한다");
  if (battery) {
    if (looseCell) add("bat-protect", "리튬 전지", "보호회로가 있는 전지나 보호형 충전 모듈을 쓴다");
    add("bat-unattended", "리튬 전지", "충전 중에 자리를 비우지 않는다");
    add("bat-swell", "리튬 전지", looseCell ? "부풀거나 찍히거나 뜨거운 전지는 바로 쓰지 않고 폐기한다" : "기기가 부풀거나 뜨거워지면 바로 쓰지 않고 충전을 멈춘다");
    if (looseCell) add("bat-short", "리튬 전지", "전지 단자·전선이 서로 닿지 않게 절연(열수축·테이프)한다");
  }
  // 하우징에 전지를 꺼내거나 충전할 곳이 없다: 저장은 되지만 사람이 읽고 눌러야 대장간이 열린다
  if (batteryClosed(project)) add("bat-access", cells.lithium ? "리튬 전지" : "전지", "하우징에 전지를 갈거나 충전할 곳이 없어요. 부풀거나 뜨거워지면 바로 꺼낼 수 있게 여는 곳을 만든다");
  // 셀을 여럿 이은 전지 팩(2셀 7.4V 등): 전원 계산의 cells나 부품 이름으로 안다
  const pack = (project.power?.source.cells ?? 1) >= 2 || comps.some((c) => /\b[2-6]\s?S\b|[2-6]\s?셀|7\.4\s?V|11\.1\s?V|14\.8\s?V/i.test(c.valueOrModel));
  if (battery && pack) add("pack-balance", "리튬 전지", "여러 셀을 이은 전지 팩은 보호회로가 든 것을 쓰고, 그 팩에 맞는 전용(밸런스) 충전기로만 충전해요. 셀 하나용 충전 모듈로 충전하지 않아요");
  if (env?.skinContact) {
    add("skin-temp", "피부 접촉", "닿는 면의 온도가 41℃를 넘지 않게 한다 (발열 부품과 떨어뜨리기)");
    add("skin-edge", "피부 접촉", "날카로운 모서리·버를 다듬는다");
    // 레진 이야기는 레진으로 만드는 부위가 있을 때만 한다
    const resin = (project.housing?.regions ?? []).some((r) => r.method === "print_resin" || r.method === "resin_cast" || r.method === "soft_cast");
    add("skin-material", "피부 접촉", resin ? "알레르기·덜 굳은 레진 같은 재료를 피하거나 코팅한다" : "피부에 닿는 재료(밴드·접착 면·금속)가 알레르기를 일으키지 않는지 확인한다");
  }
  if (env?.childUse) {
    add("child-small", "아이 사용", "지름 31.7mm보다 작은 떨어지는 부품이 없다 (삼킴 위험)");
    add("child-battery", "아이 사용", "배터리 덮개는 나사로 잠근다");
  }
  // 기성품에 구멍을 뚫거나 판을 손으로 자르는 하우징: 칼·드릴 안전
  const methods = (project.housing?.regions ?? []).map((r) => r.method);
  // 뚫거나 자를 것이 있을 때만 묻는다: 구멍이 이미 뚫려 나오는 전용 케이스나 그대로 넣기만 하는 통에는 칼·드릴 항목이 없다 (lib/housing-fit.ts cutWork)
  // 완성품 모양이나 부품 배치가 없어 구멍을 아직 계산할 수 없으면 뚫는 것으로 본다(안전한 쪽). 손으로 자르는 판(PP·폼보드·플라스틱 판)은 칼 항목만 있다.
  const work = cutWork(project), form = project.productForm;
  const unknown = work.readyMade && !work.preCut && (!form || (!(form.internals ?? []).length && (form.features ?? []).length > 0));
  const drills = work.needed || unknown;
  const cuts = methods.some((m) => m === "pp_sheet" || m === "foam_board" || m === "plastic_form");
  if (drills) {
    add("cut-fix", "가공(칼·드릴)", "구멍을 뚫을 때 통을 손으로 잡지 않고 바닥에 고정한다. 부품은 꺼낸 뒤에 뚫는다");
    add("cut-drill", "가공(칼·드릴)", "드릴·송곳을 쓸 때 보안경을 쓰고, 작은 구멍부터 내고 조금씩 넓힌다");
  }
  if (drills || cuts) {
    add("cut-knife", drills ? "가공(칼·드릴)" : "가공(칼)", "칼은 커팅 매트 위에서 자르는 방향에 손을 두지 않고, 한 번에 힘주지 않고 여러 번 얕게 긋는다");
    add("cut-edge", drills ? "가공(칼·드릴)" : "가공(칼)", "자르거나 뚫은 자리의 날카로운 가장자리를 사포·줄로 다듬는다");
  }
  const hot = comps.filter((c) => HOT.includes(c.catalogId ?? "")).map((c) => c.ref);
  if (hot.length || env?.heatSources.length) add("heat-vent", "발열", `열이 나는 부품(${[...hot, ...(env?.heatSources ?? [])].join(", ")}) ${cutWork(project).preCut ? "이 든 케이스의 바람 구멍을 막지 않는다" : " 근처에 통풍 구멍을 두고 손이 닿지 않게 한다"}`);
  // 끼임 주의는 돌거나 밀고 당기는 것에만 붙인다. 진동 모터는 떨기만 하므로 붙이지 않는다. 부품은 기호(M1)가 아니라 이름으로 적는다
  const motors = pinchRefs(project);
  if (motors.length) add("motor-pinch", "모터", `${[...new Set(motors.map((ref) => partName(project, ref)))].join(", ")}: 움직이는 동안 손가락·머리카락·끈을 가까이 대지 않는다. 만질 때는 전원을 먼저 뺀다`);
  // 급 안내에서 고른 위험 영역(드론·리튬·220V·힘센 기구). 같은 id가 이미 있으면 넣지 않는다
  // '리튬 전지를 직접 다룸'은 전지를 따로 고르고 잇는 설계에만 붙는다(보드 안에 든 전지는 직접 다루지 않는다)
  const domains = [...new Set([...(project.scope?.domains ?? []), ...derivedDomains(project)])].filter((d) => d !== "lithium" || looseCell);
  for (const item of scopeSafety(project, domains)) if (!items.some((i) => i.id === item.id)) items.push(item);
  // 릴레이: 220V를 여닫는 데 쓰일 수 있다. 220V 영역으로 잡히지 않았어도 한 줄은 꼭 확인받는다
  const relays = comps.filter((c) => RELAY.test(`${c.type} ${c.valueOrModel}`)).map((c) => c.ref);
  if (relays.length && !domains.includes("mains")) add("relay-load", "릴레이", `릴레이(${relays.join(", ")})로 220V 콘센트 전기를 직접 여닫지 않아요. 꼭 필요하면 인증받은 스마트 플러그나 완제품 릴레이 모듈을 쓰고, 220V 쪽 배선은 전기 기술자에게 맡겨요`);
  if (project.workflow?.profile?.purpose === "sell") add("sell-kc", "판매", "KC 전자파·전기용품 안전 인증 대상인지 확인한다 (판매 전 필수, 아직 모름)");
  return items;
}

/**
 * AI가 보낸 항목과 필수 항목을 합친다.
 * - 필수 항목은 지울 수 없고, 글은 서버의 것이 남는다. AI가 적은 글은 메모(note)로만 붙는다.
 * - 필수 항목의 '확인했어요'는 서버의 글이 같으면 유지한다(AI가 상태를 바꿔도 사람의 확인은 그대로다).
 * - 그 밖의 항목은 상태가 같을 때만 이전 확인을 유지한다.
 */
export function mergeSafety(input: Array<Omit<SafetyItem, "required" | "ackAt">>, project: LocalProject, at = new Date().toISOString()): SafetyReview {
  const prev = new Map((project.safety?.items ?? []).map((i) => [i.id, i]));
  const req = requiredSafety(project);
  const byId = new Map<string, SafetyItem>();
  for (const r of req) byId.set(r.id, r);
  for (const i of input) {
    const base = byId.get(i.id);
    if (base) {
      const note = (i.note ?? (i.text !== base.text ? i.text : "")).trim();
      byId.set(i.id, { ...base, status: i.status, ...(note ? { note } : {}) });
    } else byId.set(i.id, { id: i.id, topic: i.topic, text: i.text, status: i.status, required: false, ...(i.note ? { note: i.note } : {}) });
  }
  const items = [...byId.values()].map((i) => {
    const old = prev.get(i.id);
    const keep = old?.ackAt && (i.required ? old.text === i.text : old.status === i.status);
    return keep ? { ...i, ackAt: old.ackAt } : i;
  });
  return { items, updatedAt: at };
}

/** 지금의 부품·회로에 맞춘 안전 검토. 저장된 검토가 없거나 낡았어도 필수 항목이 빠지지 않는다 */
export function currentSafety(project: LocalProject): SafetyReview {
  return mergeSafety((project.safety?.items ?? []).map(({ required: _required, ackAt: _ackAt, ...item }) => item), project, project.safety?.updatedAt ?? "");
}

/** 사람이 아직 확인하지 않은 것: 필수 항목 전부(AI가 ok라고 적었어도)와, 그 밖의 위험(risk) 항목 */
export const pendingSafety = (project: LocalProject): SafetyItem[] => currentSafety(project).items.filter((i) => !i.ackAt && (i.required || i.status === "risk"));
/** 예전 이름. 대장간 입장을 막는 것은 pendingSafety다 */
export const unackedRisks = pendingSafety;

/** 사람이 화면에서 확인했다. 보여 준 항목(ids)만 확인으로 적는다. 사람의 동작에서만 부른다 */
export function confirmSafety(project: LocalProject, ids: string[], at = new Date().toISOString()): SafetyItem[] {
  const review = currentSafety(project);
  const done = review.items.filter((i) => ids.includes(i.id) && !i.ackAt);
  for (const item of done) item.ackAt = at;
  project.safety = { items: review.items, updatedAt: review.updatedAt || at };
  return done;
}

/** 화면이 한 번에 보이는 묶음: 같은 주제끼리, 한 묶음에 세 개까지. 사람이 묶음 안의 항목을 하나씩 표시하고 확인한다 */
export const SAFETY_GROUP_MAX = 3;
export function safetyGroups(items: SafetyItem[]): Array<{ topic: string; items: SafetyItem[] }> {
  const byTopic = new Map<string, SafetyItem[]>();
  for (const item of items) byTopic.set(item.topic, [...(byTopic.get(item.topic) ?? []), item]);
  const groups: Array<{ topic: string; items: SafetyItem[] }> = [];
  for (const [topic, list] of byTopic) for (let at = 0; at < list.length; at += SAFETY_GROUP_MAX) groups.push({ topic, items: list.slice(at, at + SAFETY_GROUP_MAX) });
  return groups;
}
