import { kindOfPart, servoDriverPin, type ModelKind } from "../bench/part-models";
import { findCard } from "../parts/catalog";
import { resolvePin } from "../parts/rules";
import type { CircuitComponent, CircuitNet, LocalProject } from "../project-types";

// 선을 잇는 단계의 말과 '커넥터째 꽂는 것'. 글(steps.ts)·빵판 자리(breadboard.ts)·그림(wire-stage.ts)이 같은 답을 쓴다.
//
//  - 핀의 이름은 핀에서 읽는다. 선의 색으로 핀을 부르지 않는다: 'VCC'(3.3V)와 'V+'(5V)를 둘 다 "빨간 선"이라 부르면 두 전원이 이어진다.
//  - 서보는 드라이버의 3핀 자리에 플러그째 꽂고, 어댑터는 전원 잭에 플러그째 꽂는다. 선을 한 가닥씩 빵판으로 나누지 않는다.

type P = Pick<LocalProject, "build">;
const refOf = (m: string) => m.split(".")[0], pinOf = (m: string) => m.slice(refOf(m).length + 1);
const partsOf = (project: P): CircuitComponent[] => project.build?.blueprint.components ?? [];
const netsOf = (project: P): CircuitNet[] => project.build?.blueprint.nets ?? [];

export function partKind(project: P, ref: string): ModelKind {
  const c = partsOf(project).find((x) => x.ref === ref), card = findCard(c?.catalogId);
  return kindOfPart(`${c?.valueOrModel ?? ""} ${card?.model ?? ""}`, card?.type === "board" ? "board" : c?.type ?? "");
}

export type ServoPlug = { servo: string; driver: string; channel: number; /** 회로 기록의 핀: 신호·전원·접지 */ pins: { sig: string; plus?: string; gnd?: string }; to: { sig: string; plus?: string; gnd?: string } };
/** 서보 드라이버의 번호 자리에 꽂는 서보. 전원·접지까지 드라이버의 것과 같은 갈래일 때만이다(다르면 플러그째 꽂을 수 없다) */
export function servoPlugs(project: P): Map<string, ServoPlug> {
  const out = new Map<string, ServoPlug>(), nets = netsOf(project), drivers = partsOf(project).filter((c) => partKind(project, c.ref) === "driver");
  if (!drivers.length) return out;
  for (const s of partsOf(project).filter((c) => partKind(project, c.ref) === "servo")) for (const d of drivers) {
    const net = nets.find((n) => n.kind === "signal" && n.members.some((m) => refOf(m) === s.ref) && n.members.some((m) => refOf(m) === d.ref && /^CH\d+$/.test(servoDriverPin(pinOf(m)))));
    if (!net) continue;
    const mine = (kind: CircuitNet["kind"]) => nets.filter((n) => n.kind === kind).flatMap((n) => n.members.filter((m) => refOf(m) === s.ref).map((m) => ({ m, n })))[0];
    const plus = mine("power"), gnd = mine("ground");
    const same = (x: ReturnType<typeof mine>, pin: string) => x?.n.members.find((m) => refOf(m) === d.ref && servoDriverPin(pinOf(m)) === pin);
    if ((plus && nets.some((n) => n.members.some((m) => refOf(m) === d.ref && servoDriverPin(pinOf(m)) === "V+")) && !same(plus, "V+")) || (gnd && !same(gnd, "GND"))) continue;
    const sig = net.members.find((m) => refOf(m) === s.ref)!, to = net.members.find((m) => refOf(m) === d.ref && /^CH\d+$/.test(servoDriverPin(pinOf(m))))!;
    out.set(s.ref, { servo: s.ref, driver: d.ref, channel: Number(/\d+$/.exec(servoDriverPin(pinOf(to)))![0]), pins: { sig, ...(plus ? { plus: plus.m } : {}), ...(gnd ? { gnd: gnd.m } : {}) }, to: { sig: to, plus: same(plus, "V+"), gnd: same(gnd, "GND") } });
  }
  return out;
}

/** 둥근 플러그로 잭에 꽂는 어댑터. 잭이 없으면 null */
export function jackPlug(project: P): { jack: string; adapter: string } | null {
  const of = (k: ModelKind) => partsOf(project).find((c) => partKind(project, c.ref) === k)?.ref, jack = of("jack"), adapter = of("adapter");
  return jack && adapter && netsOf(project).some((n) => n.members.some((m) => refOf(m) === jack) && n.members.some((m) => refOf(m) === adapter)) ? { jack, adapter } : null;
}

/** 전원 갈래의 전압: 갈래 이름 → 닿은 핀의 이름. 모르면 null */
export function voltsOf(net: Pick<CircuitNet, "name" | "members">): string | null {
  const read = (t: string) => (/3\.?v?3/i.test(t) ? "3.3V" : /(^|[^\d.])5v|v5(?!\d)|vbus|usb/i.test(t) ? "5V" : /(^|[^\d.])(6|9|12|24)v/i.test(t) ? `${/(6|9|12|24)v/i.exec(t)![1]}V` : null);
  return read(net.name) ?? net.members.map((m) => read(pinOf(m))).find(Boolean) ?? null;
}

/** 실물에 인쇄된 핀 이름. 4핀 화면은 카드의 DATA·CLK·VIN이 아니라 SDA·SCL·VCC라고 적혀 있다 */
export function printedPin(project: P, ref: string, pin: string): string {
  const c = partsOf(project).find((x) => x.ref === ref), kind = partKind(project, ref);
  if (kind === "driver") { const p = servoDriverPin(pin); return /^CH\d+$/.test(p) ? `${p.slice(2)}번` : p; }
  if (kind === "display" && /4 ?핀|4-?pin|i2c/i.test(c?.valueOrModel ?? "")) { const p = ({ DATA: "SDA", CLK: "SCL", VIN: "VCC" } as Record<string, string>)[pin.toUpperCase()]; if (p) return p; }
  const own = /^(D|G|GPIO|IO|A)\d+$/i.test(pin) ? pin : resolvePin(findCard(c?.catalogId), pin)?.name ?? pin;
  return own.replace(/^(GND|VCC|VIN|3V3|5V)\.\d+$/i, "$1");
}

/** 보드의 USB 단자. 카드(펌웨어 안내와 같은 표)에 적힌 것만 말하고, 모르면 "USB"다 */
export function usbName(catalogId: string | null | undefined, model = ""): string {
  const card = findCard(catalogId);
  if (/micro ?usb|마이크로 ?usb/i.test(model) || (card && MICRO.has(card.id))) return "마이크로 USB";
  return /usb-?c|xiao|m5stack|m5stick|c3-?super ?mini/i.test(`${model} ${card?.id ?? ""} ${card?.model ?? ""} ${(card?.warnings ?? []).join(" ")} ${(card?.interface ?? []).join(" ")}`) ? "USB-C" : "USB";
}
const MICRO = new Set(["esp32-devkit-v1", "raspberry-pi-pico"]);

/** 보드를 USB 단자가 위로 오게 놓고 볼 때 이 핀이 어디쯤인가: "왼쪽 줄 위에서 1번째". 자리를 모르면 null */
export function pinPlace(catalogId: string | null | undefined, pin: string): string | null {
  const card = findCard(catalogId), p = resolvePin(card, pin);
  if (!card || p?.xMm == null || p.yMm == null) return null;
  const pins = card.pins.filter((x) => x.xMm != null && x.yMm != null), xs = pins.map((x) => x.xMm!), lo = Math.min(...xs), hi = Math.max(...xs);
  if (hi - lo < 8 || pins.some((x) => Math.min(Math.abs(x.xMm! - lo), Math.abs(x.xMm! - hi)) > 1)) return null;
  const down = usbAtBottom(card.id), low = Math.abs(p.xMm - lo) <= 1, col = pins.filter((x) => (Math.abs(x.xMm! - lo) <= 1) === low).sort((a, b) => (down ? b.yMm! - a.yMm! : a.yMm! - b.yMm!));
  return `${low !== down ? "왼쪽" : "오른쪽"} 줄 위에서 ${col.findIndex((x) => x.name === p.name) + 1}번째`;
}
/** 카드의 그림에서 USB 단자가 아래(큰 y)에 있는 보드. USB를 위로 돌려 놓으면 좌우가 바뀐다 */
export const usbAtBottom = (cardId: string) => /devkit/i.test(cardId);
