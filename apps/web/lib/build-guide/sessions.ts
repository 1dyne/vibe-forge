import { baseId } from "./devices";
import { pieceCount } from "./print-estimate";
import type { BuildSession, GuideStep, Outcome, PrintJob, SessionPart, SessionTrack } from "./types";

// 단계를 '자리'(하루, 한 번 앉는 자리)로 나눈다.
//
// 사람은 손으로 한 번에 하나만 한다. 프린터는 그동안 혼자 돈다. 그래서 자리마다 손 줄(hands)과
// 기계 줄(print·wait)을 따로 두고, 출력이 끝나야 할 수 있는 단계(needs: print)는 출력 시간에 맞춘다.
// 자리를 끊는 까닭(달그락만 읽는다. 사람 화면에는 보이지 않는다): 다음이 다른 일이거나 되풀이 묶음이다 / 시간이 찼다 / 출력이 오늘 안 끝난다 / 출력물이 와야 한다 / 접착제가 굳어야 한다.
// 위험한 단계와 그 확인 사이에서는 끊지 않는다.
//
// 날은 권장이다. 사람은 여러 날의 것을 몰아서 할 수 있고, 한 날을 끝내면 다음 날의 일로 바로 이어진다(막지 않는다).
// 그래서 예약한 시간이 없으면 같은 일을 시간 때문에 잘게 쪼개지 않는다(LONG_MINUTES까지는 한 날에 둔다).
//
// 하루는 한 가지 일이다: 만드는 장치나 하는 일(코드 올리기, 전지 잇기)이 바뀌면 시간이 조금 남아도 날을 끊는다.
// 그보다 긴 되풀이는 개수로 나눈다. 그래서 단계 하나(id 하나)가 여러 날에 걸칠 수 있고, 어느 날에 몇 번째부터
// 몇 번째까지 하는지는 parts에 적는다. 단계의 id와 사람의 기록은 나뉘지 않는다.

export type SessionOptions = {
  /** 한 자리에 쓸 수 있는 시간(분). 없으면 메이커스페이스 240, 집 120 */
  sessionMinutes?: number;
  /** 출력을 어디서 하는지 */
  printWhere: "makerspace" | "home" | "service" | "none";
};

/** 같은 일이면 이만큼까지는 한 날에 둔다. 사람이 시간을 정했으면 쓰지 않는다 */
const MAKERSPACE_MINUTES = 240, HOME_MINUTES = 120, LONG_MINUTES = 240;

/** 하루에 넣을 일 하나. 되풀이 단계면 몇 번째부터 몇 번째까지인지(from 이상 to 미만). whole이면 시간이 넘쳐도 한 날에 둔다(사람이 정한 개수) */
export type WorkItem = { step: GuideStep; from?: number; to?: number; whole?: true; /** 나중으로 미룬 나머지: 이어서 하는 한 묶음이다 */ rest?: true };
type Draft = { parts: Record<string, SessionPart>; steps: GuideStep[]; clock: number; hands: number; printStartAt: number | null; printWaited: number; breakReason?: string };

/** 되풀이 한 번에 드는 시간(분) */
export const eachMinutes = (s: Pick<GuideStep, "minutes" | "repeat">): number => s.minutes / Math.max(1, s.repeat?.units.length ?? 1);

/** 되풀이를 하루에 담을 만큼씩 고르게 나눈다: 9개를 하루 4개까지면 4·4·1이 아니라 3·3·3 */
function split(items: WorkItem[], capacity: number): WorkItem[] {
  return items.flatMap((x): WorkItem[] => {
    if (!x.step.repeat) return [x];
    const from = x.from ?? 0, to = x.to ?? x.step.repeat.units.length, n = to - from; if (n <= 0) return [];
    const most = Math.max(1, Math.floor(capacity / Math.max(1, eachMinutes(x.step)))), size = x.whole ? n : Math.ceil(n / Math.ceil(n / most));
    return Array.from({ length: Math.ceil(n / size) }, (_, i) => ({ step: x.step, from: from + i * size, to: Math.min(to, from + (i + 1) * size), ...(x.whole ? { whole: true as const } : {}), ...(x.rest ? { rest: true as const } : {}) }));
  });
}

/**
 * 이 단계가 무슨 일에 드는가. 장치가 하나인 설계면 모두 null이다(일로 끊지 않는다).
 * 여러 장치의 것을 이어서 하는 코드 올리기·전지·몸체는 그 일이 이름이고, 나머지는 만드는 장치가 이름이다.
 */
export function jobKeys(steps: GuideStep[]): Array<string | null> {
  if (!steps.some((s) => s.unit)) return steps.map(() => null);
  const batches = steps.reduce<Array<GuideStep["batch"]>>((all, s, i) => [...all, s.batch ?? (s.unit ? all[i - 1] : undefined)], []), keys: Array<string | null> = steps.map((s) => (s.unit ? (s.unit.id === "link" ? "together" : s.unit.id) : s.batch === "body" ? "body" : null));
  for (let i = 0; i < steps.length;) {
    let end = i + 1; while (end < steps.length && batches[end] === batches[i]) end++;
    const own = new Set(keys.slice(i, end).filter(Boolean)), b = batches[i];
    if (own.size > 1 && (b === "code" || b === "power" || b === "body")) for (let k = i; k < end; k++) keys[k] = b;
    i = end;
  }
  return keys;
}

export function deriveSessions(input: Array<GuideStep | WorkItem>, jobs: PrintJob[], options: SessionOptions): BuildSession[] {
  const drafts: Draft[] = [], given = input.map((x): WorkItem => ("step" in x ? x : { step: x }));
  const fresh = (): Draft => ({ parts: {}, steps: [], clock: 0, hands: 0, printStartAt: null, printWaited: 0 });
  let cur = fresh();
  const printMinutes = jobs.length && jobs.every((j) => j.minutes != null) ? jobs.reduce((sum, j) => sum + j.minutes!, 0) : null;
  let printSession = -1;          // 출력을 건 자리의 번호
  let arrivalBroken = false;      // 출력물이 와야 해서 이미 한 번 끊었는지
  const anyMakerspace = given.map((x) => x.step).some((s) => s.where === "makerspace") || options.printWhere === "makerspace";
  const capacity = options.sessionMinutes ?? (anyMakerspace ? MAKERSPACE_MINUTES : HOME_MINUTES);
  const many = given.some((x) => x.step.unit), room = many && !options.sessionMinutes ? Math.max(capacity, LONG_MINUTES) : capacity;
  const items = split(given, room), steps = items.map((x) => x.step), keysOf = jobKeys(steps).map((k, i) => (k && items[i].rest ? "rest" : k)), spend = items.map((x) => (x.to == null ? x.step.minutes : eachMinutes(x.step) * (x.to - x.from!)));
  let job: string | null = null;  // 지금 날에 하는 일
  const close = (reason: string) => { if (!cur.steps.length) return; cur.breakReason = reason; drafts.push(cur); cur = fresh(); job = null; };
  const restNeedingPrint = (from: number) => steps.reduce((sum, s, i) => sum + (i >= from && s.needs === "print" ? spend[i] : 0), 0);

  // 한 부품의 전원선 납땜부터 그 통전 확인까지는 한 덩어리다: 그 사이에서는 자리를 끊지 않는다
  const locked = new Set<number>();
  steps.forEach((s, i) => {
    // 납땜을 몰아서 하면(check:joint:all) 기판 사이에서 쉬어도 된다
    if (!s.id.startsWith("check:joint") || s.id.startsWith("check:joint:all") || !s.check?.guards.length) return;
    const first = Math.min(...s.check.guards.map((g) => steps.findIndex((x) => x.id === g)).filter((x) => x >= 0));
    for (let k = first + 1; k <= i; k++) locked.add(k);
  });

  steps.forEach((s, i) => {
    if (s.needs === "print") {
      if (printSession === -1) {
        // 출력을 자리 안에서 걸지 않는다(출력 서비스): 도착한 뒤의 자리로 넘긴다
        if (!arrivalBroken) { arrivalBroken = true; close("출력물이 와야 해요"); }
      } else if (printSession === drafts.length && cur.printStartAt != null) {
        const doneAt = printMinutes == null ? null : cur.printStartAt + printMinutes;
        if (doneAt == null) close("출력 시간을 몰라요");
        else if (cur.clock < doneAt) {
          if (doneAt + restNeedingPrint(i) <= capacity * 1.15) { cur.printWaited += doneAt - cur.clock; cur.clock = doneAt; }
          else close("출력이 오늘 안 끝나요");
        }
      }
    }
    // 확인 단계는 그것이 지키는 단계와 같은 자리에 둔다
    const guarded = s.kind === "check" && (s.check?.guards.length ?? 0) > 0;
    // 남은 일이 조금이면(15분, 또는 한 자리의 5분의 1) 자리를 새로 열지 않고 마저 한다
    const rest = steps.reduce((sum, x, k) => sum + (k >= i && x.track === "hands" ? spend[k] : 0), 0);
    const tail = rest <= Math.max(15, capacity * 0.2);
    // 다른 일로 넘어가는 자리: 시간이 남아도 끊는다. 맨 끝의 잠깐(서로 이어 보고 써 보기)만 이어서 한다
    const next = keysOf[i], other = !!job && !!next && next !== job && !(rest <= 15 && next === "together"), part = items[i];
    if (cur.steps.length && !guarded && !locked.has(i)) {
      if (other) close("다음은 다른 일이에요");
      // 되풀이의 뒤쪽은 다음 날이고, 첫 쪽도 통째로 들어가지 않으면 새 날에 시작한다
      else if (s.repeat && (part.whole || cur.parts[s.id] || cur.clock + spend[i] > room || items[i + 1]?.step === s)) close(cur.parts[s.id] ? "되풀이가 길어 개수로 나눴어요" : "다음이 되풀이 묶음이에요");
      else if (!tail && cur.clock + spend[i] > room) close("시간이 찼어요");
    }
    cur.steps.push(s);
    if (next) job = next;
    if (part.to != null) cur.parts[s.id] = { from: part.from!, to: part.to };
    cur.clock += spend[i];
    cur.hands += spend[i];
    if (s.kind === "print_start") { cur.printStartAt = cur.clock; printSession = drafts.length; }
    // 접착제가 굳어야 다음 일을 할 수 있다
    // 사람이 오늘 할 개수를 정했다: 그만큼 하면 그날은 거기까지다
    if (part.whole && i < steps.length - 1) close("사람이 이번에 할 개수를 정했어요");
    if (s.kind === "wait" && s.id.includes(":dry:") && i < steps.length - 1) close("접착제가 굳어야 해요");
  });
  if (cur.steps.length) drafts.push(cur);

  return drafts.map((d, index) => {
    const where = d.steps.some((s) => s.where === "makerspace") ? "makerspace" as const : "home" as const;
    const hands = d.steps.filter((s) => s.track === "hands");
    const tracks: SessionTrack[] = [{ id: "hands", label: "손", minutes: Math.round(hands.reduce((sum, s) => sum + (d.parts[s.id] ? eachMinutes(s) * (d.parts[s.id].to - d.parts[s.id].from) : s.minutes), 0)), stepIds: hands.map((s) => s.id) }];
    const printStart = d.steps.find((s) => s.kind === "print_start");
    let printFinishes: boolean | null = null;
    if (printStart) {
      printFinishes = printMinutes != null && d.printStartAt! + printMinutes <= d.clock;
      tracks.push({ id: "print", label: "출력", minutes: printMinutes, stepIds: [printStart.id], startsAfter: d.steps[d.steps.indexOf(printStart) - 1]?.id ?? null, finishesHere: printFinishes });
    }
    const waits = d.steps.filter((s) => s.kind === "wait");
    if (waits.length) tracks.push({ id: "wait", label: "대기", minutes: waits.every((s) => s.waitMinutes != null) ? waits.reduce((sum, s) => sum + (s.waitMinutes ?? 0), 0) : null, stepIds: waits.map((s) => s.id) });
    return {
      id: `s${index + 1}`, index: index + 1, title: `${index + 1}일차`, work: workOf(d.steps, d.parts), where, minutes: Math.round(d.clock),
      outcome: outcomeOf(d.steps, jobs, printFinishes, options.printWhere), tracks, stepIds: d.steps.map((s) => s.id), ...(Object.keys(d.parts).length ? { parts: d.parts } : {}),
      tools: [...new Set(d.steps.flatMap((s) => s.tools))], ...(d.printWaited > 0 ? { idleMinutes: Math.round(d.printWaited) } : {}), ...(d.breakReason && index < drafts.length - 1 ? { breakReason: d.breakReason } : {})
    };
  });
}

const WIRING = new Set(["solder", "wire"]), BODY = new Set(["housing", "close", "print_collect"]);
/** 그날 하는 일의 짧은 이름: "조종기 납땜", "나머지 4개 납땜", "코드 올리기", "몸체 조립" */
export function workOf(steps: GuideStep[], parts: Record<string, SessionPart> = {}): string {
  const has = (test: (s: GuideStep) => boolean) => steps.some(test), joins = (s: GuideStep) => (WIRING.has(s.kind) || (s.kind === "place" && s.connections.length > 0)) && !s.cell, flash = has((s) => s.kind === "flash" && s.role !== "os_image");
  if (has((s) => !!s.role)) return has((s) => s.role === "verify" || s.role === "setup" || s.role === "login") ? (has((s) => s.role === "seat_board" || s.role === "insert_card") ? "조립과 설정" : "컴퓨터 설정") : "컴퓨터 조립";
  const wiring = has((s) => s.kind === "solder" && !s.cell) ? "납땜" : "배선", body = has((s) => BODY.has(s.kind) || s.phase === "body"), owners = [...new Map(steps.filter((s) => s.unit && s.unit.id !== "link").map((s) => [s.unit!.id, s.unit!])).values()];
  const again = steps.find((s) => s.repeat), count = again ? parts[again.id] : undefined;
  if (again && count) return again.repeat!.battery ? "전지 잇기" : has((s) => s.batch === "first") ? `첫 대와 나머지 ${count.to - count.from}개` : `나머지 ${count.to - count.from}개 ${flash ? "만들기" : again.kind === "solder" ? "납땜" : "배선"}`;
  if (owners.length === 1) {
    const u = owners[0], name = u.instance ? `${u.label.replace(/ · .*$/, "")}${u.no ? ` ${u.no}` : ""}` : u.name;
    return `${name} ${has(joins) ? (flash ? "만들기" : wiring) : flash ? "코드" : has((s) => !!s.cell) ? "전지" : body ? "조립" : "확인"}`;
  }
  if (owners.length > 1) return has(joins) ? `${owners.map((u) => u.name).join(" · ")} ${wiring}` : flash ? "코드 올리기" : has((s) => !!s.cell) ? "전지 잇기" : body ? "몸체 조립" : "켜 보기";
  if (has((s) => s.unit?.id === "link")) return body ? "서로 잇기와 몸체" : "서로 잇기";
  const circuit = has(joins) || has((s) => s.kind === "place" && s.phase !== "body"), names = [circuit ? "회로" : flash ? "코드" : "", body ? "몸체" : ""].filter(Boolean);
  return names.length === 2 ? `${names[0]}와 몸체` : names[0] === "회로" ? (flash ? "회로와 코드" : "회로 잇기") : names[0] === "코드" ? "코드 올리기" : body ? "몸체 조립" : has((s) => s.kind === "print_start") ? "출력 걸기" : has((s) => s.kind === "tryout") ? "써 보기" : "확인";
}

/** 작업 목표: 이 자리가 끝나면 손에 남는 것. 짧은 이름으로 */
export function outcomeOf(steps: GuideStep[], jobs: PrintJob[], printFinishes: boolean | null, /** 집에서 뽑으면 맡기는 것이 아니다 */ where?: SessionOptions["printWhere"]): Outcome[] {
  const out: Outcome[] = [];
  const has = (test: (s: GuideStep) => boolean) => steps.some(test);
  // 리눅스 컴퓨터: 회로가 아니라 컴퓨터가 남는다
  if (has((s) => !!s.role)) {
    const role = (r: GuideStep["role"]) => has((s) => s.role === r);
    if (has((s) => s.kind === "tryout")) return [{ icon: "device", text: "완성품" }];
    return [role("verify") || role("setup") ? { icon: "code", text: "설정한 컴퓨터" } : role("login") || role("power") ? { icon: "power", text: "켜지는 컴퓨터" } : { icon: "device", text: "조립한 컴퓨터" }];
  }
  const wired = has((s) => s.kind === "solder" || s.kind === "wire" || (s.kind === "place" && s.origin !== "housing"));
  const powered = has((s) => baseId(s.id) === "check:power-on");
  const flashed = has((s) => s.kind === "flash");
  const works = has((s) => baseId(s.id) === "check:together" || s.id.startsWith("test:"));
  if (works) out.push({ icon: "code", text: "동작하는 회로" });
  else if (flashed) out.push({ icon: "code", text: "코드 올린 회로" });
  else if (powered) out.push({ icon: "power", text: "켜지는 회로" });
  else if (wired) out.push({ icon: "circuit", text: "배선한 회로" });
  const housed = has((s) => s.kind === "close" || (s.kind === "housing" && s.origin === "housing"));
  if (has((s) => s.kind === "print_start") && !housed) out.push({ icon: "print", text: printFinishes ? `출력물 ${pieceCount(jobs)}조각` : where === "home" ? "출력 시작" : "출력 맡김" });
  else if (has((s) => s.kind === "print_collect") && !housed) out.push({ icon: "print", text: `출력물 ${pieceCount(jobs)}조각` });
  if (has((s) => s.kind === "tryout")) { if (housed) return [{ icon: "device", text: "완성품" }]; out.push({ icon: "device", text: "써 본 시제품" }); }
  else if (housed) out.push({ icon: "housing", text: "조립한 하우징" });
  if (!out.length) out.push({ icon: "device", text: steps[steps.length - 1]?.title ?? "준비" });
  return out;
}
