import { josa } from "../josa";
import type { BodyDesign } from "../body/types";
import type { GuideStep } from "./types";

// 대장이 직접 만든 몸체 모양에서 조립 단계를 낸다. 대장이 적은 차례(steps)가 있으면 그것을 그대로 쓰고,
// 없으면 조각·부품 자리·움직임에서 알 수 있는 것만 적는다. 모르는 것(붙이는 방법)은 지어내지 않고 무엇이 비었는지 남긴다.

type Draft = Pick<GuideStep, "id" | "kind" | "title" | "action" | "doneLook" | "mistake" | "minutes" | "origin"> & Partial<GuideStep>;
const names = (list: string[]) => list.map((n, i) => (i < list.length - 1 ? josa(n, "과와") : n)).join(" ");
const toolsIn = (text: string) => [[/나사/, "드라이버"], [/양면테이프/, "양면테이프"], [/접착제|본드/, "접착제"], [/니퍼|자르|잘라/, "니퍼"], [/인두|인서트|납땜/, "인두"]].flatMap(([re, tool]) => ((re as RegExp).test(text) ? [tool as string] : []));

export function shapeSteps(d: BodyDesign, refName: (ref: string) => string | undefined): { steps: Draft[]; notes: string[] } {
  const pieceName = (id: string) => d.pieces.find((p) => p.id === id)?.name ?? id, partName = (ref: string) => refName(ref) ?? d.parts.find((p) => p.ref === ref)?.name ?? ref;
  const make = (id: string, title: string, action: string, pieces: string[], parts: string[], check: string | undefined, more: Partial<Draft> = {}): Draft => ({
    id: `body:${id}`, kind: "housing", origin: "housing", title, action, doneLook: check?.trim() || "힘주지 않아도 제자리에 있어요.", mistake: "", minutes: 4, tools: [...new Set(toolsIn(action))],
    parts: [...pieces.map((p) => ({ ref: p, name: pieceName(p) })), ...parts.map((p) => ({ ref: p, name: partName(p) }))], shape: { pieces, parts }, ...more
  });
  /** 핀은 뽑지 않고 자른다. 이름에 지름이 이미 있으면 두 번 말하지 않는다 */
  const pinCut = (pin: NonNullable<BodyDesign["moves"][number]["pin"]>) => { const what = pin.what ?? "핀"; return `${josa(what.includes(`${pin.diameterMm}mm`) ? what : `지름 ${pin.diameterMm}mm ${what}`, "을를")} ${pin.lengthMm}mm 길이로 잘라요.`; };
  const pins = d.moves.filter((m) => m.pin).map((m) => pinCut(m.pin!)), notes: string[] = [];
  const pressed = d.parts.filter((p) => p.pressed), press = (p: (typeof pressed)[number]) => make(`press:${p.ref}`, `${partName(p.ref)} 눌러 보기`, `${josa(pieceName(p.pressed!.by), "을를")} 닫아 ${josa(partName(p.ref), "이가")} 눌리는지 봐요.`, [...new Set([...(p.in ? [p.in] : []), p.pressed!.by])], [p.ref], "닫을 때 딸깍하고, 열면 다시 풀려요.", { mistake: "안 눌리면 누르는 곳에 테이프를 한 겹 붙여 다시 봐요.", kind: "check", check: { how: "behavior", meter: null, probes: [], expect: "닫을 때 딸깍해요.", ifNot: "부품이 바닥까지 들어갔는지 봐요. 그래도 안 눌리면 누르는 곳에 테이프를 한 겹 붙여요.", guards: [] } });
  if (d.steps.length) {
    const steps = d.steps.map((s, i) => make(String(i + 1), s.title, /[.!?]$/.test(s.action) ? s.action : `${s.action}.`, s.pieces, s.parts ?? [], s.check, i === d.steps.length - 1 && d.steps.length > 1 ? { kind: "close" } : {}));
    // 핀의 크기는 끼우는 단계에 적는다: 조각을 뽑아도 핀은 따로 자른다
    const at = steps.find((s) => /핀|경첩/.test(`${s.title} ${s.action}`)); if (pins.length && at) { at.lines = [...pins, at.action]; at.action = at.lines[0]; at.tools = [...new Set([...(at.tools ?? []), "니퍼", "자"])]; }
    // 닫으면 손이 안 닿는 누름은 마지막에 닫기 전에 한 번 본다
    for (const p of pressed) if (!d.steps.some((s) => s.parts?.includes(p.ref) && s.pieces.includes(p.pressed!.by))) steps.splice(Math.max(0, steps.length - 1), 0, press(p));
    return { steps, notes };
  }
  const steps: Draft[] = [], homes = d.pieces.filter((p) => d.parts.some((x) => x.in === p.id)), loose = d.parts.filter((p) => !p.in || !d.pieces.some((x) => x.id === p.in));
  steps.push(make("try", "조각 맞춰 보기", "조각을 화면의 모습대로 그냥 맞대 봐요.", d.pieces.map((p) => p.id), [], "힘주지 않아도 맞아요.", { mistake: "안 맞으면 힘주지 마요. 거친 끝부터 다듬어요." }));
  for (const p of homes) { const list = d.parts.filter((x) => x.in === p.id).map((x) => x.ref); steps.push(make(`in:${p.id}`, `${p.name}에 부품 넣기`, `${josa(names(list.map(partName)), "을를")} ${p.name}의 제자리에 넣어요.`, [p.id], list, "창과 구멍으로 부품이 보여요.")); }
  if (loose.length) steps.push(make("in", "부품 넣기", `${josa(names(loose.map((p) => partName(p.ref))), "을를")} 화면에 보이는 자리에 넣어요.`, d.pieces.map((p) => p.id), loose.map((p) => p.ref), "부품이 서로 눌리지 않아요."));
  d.moves.forEach((m, i) => { const list = m.pin ? [pinCut(m.pin), `핀을 구멍에 끼워 ${josa(names(m.pieces.map(pieceName)), "을를")} 달아요.`, "끝까지 천천히 움직여 봐요."] : [`${josa(names(m.pieces.map(pieceName)), "을를")} 끝까지 천천히 움직여 봐요.`]; steps.push(make(`move:${i + 1}`, `${m.name} 움직여 보기`, list[0], [...new Set(d.pieces.map((p) => p.id))], [], "걸리지 않고 끝까지 움직여요.", { ...(list.length > 1 ? { lines: list, tools: ["니퍼", "자"] } : {}), mistake: "걸리면 힘주지 마요. 닿는 곳을 살짝 갈아요." })); });
  for (const p of pressed) steps.push(press(p));
  if (d.pieces.length > 1) steps.push(make("close", "몸체 닫기", "선이 끼지 않게 보면서 조각을 맞대어 닫아요.", d.pieces.map((p) => p.id), [], "틈이 없고, 흔들어도 소리가 안 나요.", { kind: "close" }));
  notes.push("직접 만든 몸체에 조립 차례가 없어 알 수 있는 단계만 적었어요. set_body_shapes의 steps로 넣는 차례와 붙이는 방법(나사·테이프·걸쇠)을 적으면 그대로 나와요.");
  return { steps, notes };
}
