import { josa } from "../josa";
import { polite, rename } from "../polite";
import type { LocalProject } from "../project-types";
import { findCard } from "../parts/catalog";
import { boardCatalogId, boardFlashFor } from "../firmware-shared";
import type { GuideStep } from "./types";

// 만든 단계를 사람에게 내기 전에 한 번 더 고른다. 계산만 한다.
//  - 한 부품은 한 이름이다: 가이드가 "진동 유닛", "유닛", "진동 모터"를 섞어 써도 화면에는 하나로 나온다.
//  - 말투는 해요체 하나다.
//  - 기다리는 시간은 손이 가는 시간과 따로 적는다.
//  - 단계에 나오는 도구는 꺼내 놓을 것에도 있다.
//  - 코드가 있어야 하는 단계에는 표시를 남긴다(코드를 미뤄도 끝난 것이 되지 않는다).

type P = Pick<LocalProject, "build"> & Partial<Pick<LocalProject, "assembly">>;

/** 컴퓨터와 보드를 잇는 선의 이름 하나. '충전만 되는 선'과 헷갈리지 않게 데이터라는 말을 붙인다 */
export const DATA_CABLE = "USB 데이터 케이블";
/** 끼우면 끝나는 네 가닥 선(Grove·Qwiic)의 이름 하나 */
export const LINK_CABLE = "연결 케이블";
export const COMPUTER = "컴퓨터";

/** 이 프로젝트의 글에서 부품을 부르는 이름을 하나로 맞춘다 */
export function oneName(project: P, names: { board?: string }): (text: string) => string {
  const parts = project.build?.blueprint.components ?? [];
  const vibration = parts.filter((c) => /진동|vibrat/i.test(`${c.valueOrModel} ${c.type}`) && !/드라이버|driver|drv2605/i.test(c.valueOrModel)), units = parts.filter((c) => /\bunit\b|유닛/i.test(c.valueOrModel));
  const plugged = parts.some((c) => c.connection === "grove" || c.connection === "qwiic");
  const board = names.board, head = board?.split(" ")[0];
  return (text) => {
    let t = text;
    if (vibration.length === 1) {
      t = rename(t, /진동\s*(?:모터\s*)?유닛/g, "진동 모터");
      if (units.length === 1 && units[0] === vibration[0]) t = rename(t, /(?<![가-힣A-Za-z]\s?)유닛/g, "진동 모터");
    }
    if (board && head && board !== head) t = rename(t, new RegExp(`(?<![A-Za-z0-9])${head}(?!\\s*(?:Plus|Pro|Mini|Max|Lite)|[A-Za-z0-9-])`, "g"), board);
    if (plugged) t = rename(t, /(?:(?:Grove|그로브|Qwiic|전용)\s*케이블(?:\s*하나)?)/g, LINK_CABLE);
    // 충전하는 구멍과 컴퓨터에 잇는 구멍은 같은 단자다
    if (/m5stick|xiao|atoms3/i.test(board ?? "")) t = rename(t, /(?:USB(?:-C|\s*C타입)?\s*)?충전\s*(?:단자|구멍)/g, "USB-C 단자");
    return rename(t, /USB(?:-C|\s*C타입|\s*타입\s*C)?\s*(?:데이터\s*)?케이블/g, DATA_CABLE);
  };
}

/** "한두 시간", "30분" 같은 기다림을 읽는다. 분과 사람이 읽을 글 */
export function waitOf(line: string): { minutes: number; label: string } | null {
  if (!/(두|둬|기다|굳|말[려리]|놔)/.test(line)) return null;
  const vague = /(한두|두세|서너)\s*시간/.exec(line); if (vague) return { "한두": { minutes: 120, label: "1~2시간" }, "두세": { minutes: 180, label: "2~3시간" }, "서너": { minutes: 240, label: "3~4시간" } }[vague[1]]!;
  const num = /(\d+)(?:\s*~\s*(\d+))?\s*(시간|분)(?!\s*(전|마다))/.exec(line); if (!num) return /하루|하룻밤/.test(line) ? { minutes: 1440, label: "하루" } : null;
  const n = Number(num[2] ?? num[1]) * (num[3] === "시간" ? 60 : 1);
  return n < 10 ? null : { minutes: n, label: `${num[2] ? `${num[1]}~${num[2]}` : num[1]}${num[3]}` };
}

/** 기다리는 시간 한 가지 말: 기다림이 하나면 그 단계의 글과 같은 말("1~2시간"), 여럿이면 모두 더한 시간 */
export function waitText(steps: Array<Pick<GuideStep, "track" | "waitMinutes" | "action" | "lines">>, minutesText: (n: number) => string): string | null {
  const waits = steps.filter((s) => s.track === "hands" && (s.waitMinutes ?? 0) > 0); if (!waits.length) return null;
  const one = waits.length === 1 ? (waits[0].lines ?? [waits[0].action]).map(waitOf).find(Boolean)?.label : undefined;
  return one ?? minutesText(waits.reduce((n, s) => n + (s.waitMinutes ?? 0), 0));
}

const TEXT_TOOLS: Array<[RegExp, string]> = [[/가위/, "가위"], [/마른\s*(천|수건)/, "마른 천"], [/칼로|커터/, "칼"], [/USB\s*충전기/, "USB 충전기"], [/송곳/, "송곳"], [/줄자/, "줄자"], [/니퍼/, "니퍼"]];
/** 단계의 글에 나오는 도구. 도구 칸에 없으면 꺼내 놓을 것에서 빠진다 */
export const toolsIn = (text: string): string[] => TEXT_TOOLS.filter(([re]) => re.test(text)).map(([, name]) => name);

/** 이 단계에서만 뜻이 통하는 실수. 하는 일과 상관없는 말을 채우지 않는다 */
export function bodyMistake(text: string): string {
  if (/(대\s*[보봐]|자르|잘라|오려)/.test(text) && /패드|벨크로|테이프/.test(text)) return "붙이기 전에 크기부터 맞춰요. 한 번 붙이면 떼기 어려워요.";
  if (/밴드|스트랩|끈/.test(text) && /(감|차|둘러|매)/.test(text)) return "너무 조이면 손이 저려요. 손가락 하나가 들어갈 만큼만 감아요.";
  if (/(붙[이여]|접착)/.test(text)) return "먼지나 기름이 남으면 금방 떨어져요. 닦고 말린 뒤에 붙여요.";
  if (/(접어|접는|접은)/.test(text)) return "접는 선을 자로 먼저 눌러 두면 똑바로 접혀요.";
  if (/(끼우|끼워|딸깍|얹|씌우|덮|닫)/.test(text)) return "억지로 끼우지 않아요. 빡빡하면 자리를 다시 봐요.";
  return "";
}
/** 켜서 써 봐야 알 수 있는 증상. 코드를 올리기 전의 단계에는 맞지 않는다 */
export const WORKING_SYMPTOM = /안\s*(떨|움직|울|들려|바뀌)|떨리지|움직이지|반응(이|하지)?\s*(없|않)|숫자가|값이/;

/** 이 보드의 전원을 켜는 법. 단추로 켜는 보드만 말한다 */
export const powerWord = (project: P): string | null => (/m5stick/i.test((project.build?.blueprint.components ?? []).map((c) => c.valueOrModel).join(" ")) ? "화면이 꺼져 있으면 보드 옆 작은 전원 단추를 2초 눌러 켜요." : null);
/** 화면에 나오는 숫자가 무엇인지. 설계가 각도를 재면 그렇게 말한다 */
export const screenWord = (project: P): string => (/각도|굽/.test(`${project.build?.blueprint.firmware?.behavior ?? ""} ${(project.assembly?.steps ?? []).map((s) => `${s.action} ${s.check}`).join(" ")}`) ? "화면의 숫자(지금 각도)" : "화면의 숫자");
/** 설계에 적힌 목표 각도. 없으면 undefined */
export function targetDeg(project: P & Partial<Pick<LocalProject, "idea">>): string | undefined {
  const said = `${project.build?.blueprint.firmware?.behavior ?? ""} ${(project.assembly?.steps ?? []).map((s) => `${s.action} ${s.check}`).join(" ")} ${project.idea ?? ""}`;
  return /목표(?:\s*각도)?(?:는|가|인|\()?\s*(\d{1,3})\s*(?:°|도)/.exec(said)?.[1] ?? /(\d{1,3})\s*(?:°|도)(?:에서|가 되면|에 닿으면)\s*(?:떨|소리|불)/.exec(said)?.[1];
}

/** 입력과 출력을 짝지어, 책상에서 바로 해 볼 수 있는 확인으로 쓴다. 무엇을 하면 무엇이 보이는지 모르면 null */
export function benchTry(project: P, partName: (ref: string) => string): { lines: string[]; expect: string } | null {
  const b = project.build?.blueprint; if (!b) return null;
  const all = b.components.map((c) => ({ ref: c.ref, t: `${c.valueOrModel} ${c.type}` })), behavior = b.firmware?.behavior ?? "", said = (project.assembly?.steps ?? []).map((s) => `${s.action} ${s.check}`).join(" ");
  const has = (re: RegExp) => all.find((c) => re.test(c.t));
  const vib = has(/진동|vibrat/i), screen = has(/oled|lcd|tft|디스플레이|m5stick|m5stack core/i), led = has(/\bled\b|ws2812|네오픽셀/i), buzz = has(/buzzer|부저|버저/i);
  const tilt = /기울|각도|자세|굽/.test(`${behavior} ${said}`) && !!has(/imu|mpu|bno|m5stick|sense|자이로|가속도/i);
  if (!tilt || (!vib && !screen && !led && !buzz)) return null;
  const out = vib ? `${josa(partName(vib.ref), "이가")} 떨려요` : buzz ? "소리가 나요" : led ? "불이 바뀌어요" : null;
  const feel = vib ? `${josa(partName(vib.ref), "을를")} 다른 손에 쥐어요. 보드를 계속 더 기울여 떨리는지 느껴 봐요.` : buzz ? "보드를 계속 더 기울여 소리가 나는지 들어 봐요." : led ? "보드를 계속 더 기울여 불이 바뀌는지 봐요." : null;
  const power = powerWord(project), lines = [`${power ? `${power} 켜지면 USB를 뽑고` : "전원을 켜고"} 보드를 손에 들어요. 아직 몸에 차지 않아요.`, ...(screen ? [`보드를 천천히 기울여요. ${screenWord(project)}가 따라 바뀌는지 봐요.`] : []), ...(feel ? [feel] : [])];
  return { lines, expect: screen && out ? `기울이면 화면의 숫자가 바뀌고, 더 기울이면 ${out}.` : screen ? "기울이면 화면의 숫자가 바뀌어요." : `기울이면 ${out}.` };
}

/** 이 물건이 재거나 돕는 관절. 아이디어와 하는 일에 적힌 말에서 읽는다(차는 자리인 '손목 가까운 팔뚝'은 관절을 말하는 것이 아니다). 모르면 null */
export function bodyJoint(project: Pick<LocalProject, "build"> & Partial<Pick<LocalProject, "idea">>): string | null {
  return /(팔꿈치|손목|무릎|발목|어깨|손가락|허리)(?=\s*(?:의\s*)?(?:각도|을|를|이|가|굽|움직))/.exec(`${project.build?.blueprint.firmware?.behavior ?? ""} ${project.idea ?? ""}`)?.[1] ?? null;
}
/** 차고 해 보는 일: 어느 관절을 어떻게 움직이고 기기가 무엇을 하면 되는지. 재는 것도 알리는 것도 모르면 null */
export function wornTry(project: P & Partial<Pick<LocalProject, "idea">>): { lines: string[]; doneLook: string } | null {
  const b = project.build?.blueprint, joint = bodyJoint(project); if (!b || !joint) return null;
  const said = (project.assembly?.steps ?? []).map((s) => `${s.action} ${s.check}`).join(" "), all = b.components.map((c) => `${c.valueOrModel} ${c.type}`);
  const act = all.some((t) => /진동|vibrat/i.test(t)) ? "진동 모터가 떨려요" : all.some((t) => /buzzer|부저|버저/i.test(t)) ? "소리가 나요" : all.some((t) => /\bled\b|ws2812|네오픽셀/i.test(t)) ? "불이 바뀌어요" : null;
  if (!act || !/각도|굽/.test(`${b.firmware?.behavior ?? ""} ${said}`)) return null;
  const deg = targetDeg(project), zero = /0°/.test(said) ? `몸에 차고 팔을 편 채 ${/단추 A/.test(said) ? "단추 A를 길게 눌러 " : ""}0°를 다시 맞춰요.` : "몸에 차고 전원을 켜요.";
  return { lines: [/팔/.test(joint) || !/0°/.test(said) ? zero : "몸에 차고, 앞 단계처럼 0°를 다시 맞춰요.", `${josa(joint, "을를")} 천천히 굽혔다 펴기를 5분 해요. ${deg ? `목표인 ${deg}°` : "목표 각도"}까지 굽힐 때마다 ${act.replace(/떨려요$/, "떨리는지").replace(/나요$/, "나는지").replace(/바뀌어요$/, "바뀌는지")} 봐요.`], doneLook: `${deg ? `${deg}°` : "목표 각도"}에 닿을 때마다 ${act}. 덜 굽혔을 때는 가만히 있어요.` };
}

/** 몸에 차는 글에 "단추 A"가 나오면 그 단추를 그림에 표시하고, 코드가 없으면 먹지 않는다고 적는다 */
export const buttonIn = (text: string): GuideStep["button"] | undefined => { const m = /(?:단추|버튼)\s*([A-Z])(?![A-Za-z])/.exec(text); return m ? { name: `단추 ${m[1]}`, note: `단추 ${m[1]}는 코드를 올린 뒤에만 먹어요. 올리기 전에는 눌러도 아무 일이 없어요.` } : undefined; };

/** 처음 나오는 말은 그 자리에서 뜻을 말한다: 단추 A가 어느 것인지, 0°와 목표가 무엇인지. 설계에 적힌 숫자가 있으면 그 숫자로 */
export function explainFirst(project: P, steps: GuideStep[], board = ""): GuideStep[] {
  const deg = targetDeg(project);
  const words: Array<[RegExp, (m: string) => string]> = [
    ...(/m5stick/i.test(board) ? [[/단추 A(?=[를을가이는은])/, (m: string) => `${m}(화면 바로 옆, 앞면의 큰 단추)`] as [RegExp, (m: string) => string]] : []),
    [/0°(?=로 맞)/, (m) => `${m}(재기 시작하는 자리)`],
    [/목표(?: 각도)?(?=에서|에 닿|가 되)/, (m) => `${m}(${deg ? `${deg}°` : "떨리기 시작하게 코드에 정해 둔 각도"})`]
  ];
  const done = new Set<number>(), say = (text: string) => words.reduce((t, [re, to], i) => { if (done.has(i) || !re.test(t)) return t; done.add(i); return t.replace(re, to); }, text);
  return steps.map((s) => { if (s.id === "flash" || s.howto || s.keep) return s; const before = new Set(done), lines = s.lines?.map(say); if (lines) { const after = new Set(done); done.clear(); before.forEach((x) => done.add(x)); const action = say(s.action); after.forEach((x) => done.add(x)); return { ...s, lines, action, doneLook: say(s.doneLook), ...(s.check ? { check: { ...s.check } } : {}) }; } return { ...s, action: say(s.action), doneLook: say(s.doneLook) }; });
}

/** 이 화면에서 바로 올릴 수 있는 보드인가(크롬·엣지 PC 기준) */
export const uploadsHere = (project: P): boolean => !!boardFlashFor(boardCatalogId(project))?.browserFlash;

/** 단계 전부를 마지막으로 고른다 */
export function finishSteps(project: P, steps: GuideStep[], names: { board?: string }, linux: boolean): GuideStep[] {
  const call = linux ? (t: string) => t : oneName(project, names), say = (t: string) => polite(call(t)).replace(/한두\s*시간/g, "1~2시간");
  const flashAt = steps.findIndex((s) => s.id === "flash");
  const out = steps.map((s, i): GuideStep => {
    const lines = s.lines?.map(say), all = [s.title, s.action, ...(s.lines ?? [])].join(" ");
    const waits = s.kind === "wait" ? null : (lines ?? [say(s.action)]).map(waitOf).find(Boolean) ?? null;
    const button = buttonIn(all);
    const needsCode = !linux && flashAt >= 0 && i > flashAt && (!!s.check?.guards.includes("flash") || s.needsCode || s.kind === "tryout" || (s.origin === "assembly" && !s.phase?.startsWith("body") && !s.parts.length && !s.connections.length));
    const { needsCode: _n, ...rest } = s;
    // 그대로 두기: 글은 손대지 않고 기다림·도구·코드 표시만 붙인다
    if (s.keep) return { ...rest, tools: [...new Set([...s.tools, ...(linux ? [] : toolsIn(all))])], ...(waits && s.waitMinutes == null ? { waitMinutes: waits.minutes } : {}), ...(button ? { button } : {}), ...(needsCode ? { needsCode: true } : {}) };
    return { ...rest, title: call(s.title), action: say(s.action), ...(lines ? { lines } : {}), doneLook: say(s.doneLook), mistake: say(s.mistake), tools: [...new Set([...s.tools.map(call), ...(linux || s.id === "prepare" ? [] : toolsIn(call(all)))])],
      ...(s.later ? { later: { ...(s.later.lines ? { lines: s.later.lines.map(say) } : {}), ...(s.later.mistake ? { mistake: say(s.later.mistake) } : {}), ...(s.later.doneLook ? { doneLook: say(s.later.doneLook) } : {}) } } : {}),
      ...(s.check ? { check: { ...s.check, expect: say(s.check.expect), ifNot: say(s.check.ifNot) } } : {}),
      ...(waits ? { waitMinutes: waits.minutes } : {}), ...(button ? { button } : {}), ...(needsCode ? { needsCode: true } : {}) };
  });
  const prepare = out.find((s) => s.id === "prepare"); if (prepare) prepare.tools = [...new Set([...prepare.tools, ...out.flatMap((s) => s.tools)])];
  return linux ? out : explainFirst(project, out, names.board);
}

/** 보드의 USB 단자 모양. 카드가 아는 보드만 말하고, 판매처마다 다른 보드(ESP32 개발 보드)는 지어내지 않는다 */
export const usbPort = (project: Pick<LocalProject, "build">): string | null => { const b = project.build?.blueprint.components.find((c) => findCard(c.catalogId)?.type === "board" || c.type === "board"), card = findCard(b?.catalogId); return card?.interface.some((x) => /^USB-?C/i.test(x)) || /m5stick|xiao|atoms3/i.test(`${b?.catalogId ?? ""} ${b?.valueOrModel ?? ""}`) ? "USB-C" : null; };
