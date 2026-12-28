import { baseId } from "./devices";
import { pieceCount } from "./print-estimate";
import type { BuildSession, GuideStep, Outcome, PrintJob, SessionTrack } from "./types";

// 단계를 '자리'(하루, 한 번 앉는 자리)로 나눈다.
//
// 사람은 손으로 한 번에 하나만 한다. 프린터는 그동안 혼자 돈다. 그래서 자리마다 손 줄(hands)과
// 기계 줄(print·wait)을 따로 두고, 출력이 끝나야 할 수 있는 단계(needs: print)는 출력 시간에 맞춘다.
// 자리를 끊는 까닭: 시간이 찼다 / 출력이 오늘 안 끝난다 / 출력물이 와야 한다 / 접착제가 굳어야 한다.
// 위험한 단계와 그 확인 사이에서는 끊지 않는다.

export type SessionOptions = {
  /** 한 자리에 쓸 수 있는 시간(분). 없으면 메이커스페이스 240, 집 120 */
  sessionMinutes?: number;
  /** 출력을 어디서 하는지 */
  printWhere: "makerspace" | "home" | "service" | "none";
};

const MAKERSPACE_MINUTES = 240, HOME_MINUTES = 120;

type Draft = { steps: GuideStep[]; clock: number; hands: number; printStartAt: number | null; printWaited: number; breakReason?: string };

export function deriveSessions(steps: GuideStep[], jobs: PrintJob[], options: SessionOptions): BuildSession[] {
  const drafts: Draft[] = [];
  const fresh = (): Draft => ({ steps: [], clock: 0, hands: 0, printStartAt: null, printWaited: 0 });
  let cur = fresh();
  const printMinutes = jobs.length && jobs.every((j) => j.minutes != null) ? jobs.reduce((sum, j) => sum + j.minutes!, 0) : null;
  let printSession = -1;          // 출력을 건 자리의 번호
  let arrivalBroken = false;      // 출력물이 와야 해서 이미 한 번 끊었는지
  const anyMakerspace = steps.some((s) => s.where === "makerspace") || options.printWhere === "makerspace";
  const capacity = options.sessionMinutes ?? (anyMakerspace ? MAKERSPACE_MINUTES : HOME_MINUTES);
  const close = (reason: string) => { if (!cur.steps.length) return; cur.breakReason = reason; drafts.push(cur); cur = fresh(); };
  const restNeedingPrint = (from: number) => steps.slice(from).filter((s) => s.needs === "print").reduce((sum, s) => sum + s.minutes, 0);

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
    const rest = steps.slice(i).filter((x) => x.track === "hands").reduce((sum, x) => sum + x.minutes, 0);
    const tail = rest <= Math.max(15, capacity * 0.2);
    if (cur.steps.length && !guarded && !tail && !locked.has(i) && cur.clock + s.minutes > capacity) close("시간이 찼어요");
    cur.steps.push(s);
    cur.clock += s.minutes;
    cur.hands += s.minutes;
    if (s.kind === "print_start") { cur.printStartAt = cur.clock; printSession = drafts.length; }
    // 접착제가 굳어야 다음 일을 할 수 있다
    if (s.kind === "wait" && s.id.includes(":dry:") && i < steps.length - 1) close("접착제가 굳어야 해요");
  });
  if (cur.steps.length) drafts.push(cur);

  return drafts.map((d, index) => {
    const where = d.steps.some((s) => s.where === "makerspace") ? "makerspace" as const : "home" as const;
    const hands = d.steps.filter((s) => s.track === "hands");
    const tracks: SessionTrack[] = [{ id: "hands", label: "손", minutes: hands.reduce((sum, s) => sum + s.minutes, 0), stepIds: hands.map((s) => s.id) }];
    const printStart = d.steps.find((s) => s.kind === "print_start");
    let printFinishes: boolean | null = null;
    if (printStart) {
      printFinishes = printMinutes != null && d.printStartAt! + printMinutes <= d.clock;
      tracks.push({ id: "print", label: "출력", minutes: printMinutes, stepIds: [printStart.id], startsAfter: d.steps[d.steps.indexOf(printStart) - 1]?.id ?? null, finishesHere: printFinishes });
    }
    const waits = d.steps.filter((s) => s.kind === "wait");
    if (waits.length) tracks.push({ id: "wait", label: "대기", minutes: waits.every((s) => s.waitMinutes != null) ? waits.reduce((sum, s) => sum + (s.waitMinutes ?? 0), 0) : null, stepIds: waits.map((s) => s.id) });
    return {
      id: `s${index + 1}`, index: index + 1, title: `${index + 1}일차`, where, minutes: Math.round(d.clock),
      outcome: outcomeOf(d.steps, jobs, printFinishes, options.printWhere), tracks, stepIds: d.steps.map((s) => s.id),
      tools: [...new Set(d.steps.flatMap((s) => s.tools))], ...(d.printWaited > 0 ? { idleMinutes: Math.round(d.printWaited) } : {}), ...(d.breakReason && index < drafts.length - 1 ? { breakReason: d.breakReason } : {})
    };
  });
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
