// 만들기 단계의 도형 장면에 쓰는 부품 모양: 보드, 빵판, 화면, 센서, 서보, 전원 잭, 콘덴서, 케이블, 밴드 …
//
// 상자·원기둥·휘는 선으로 알아볼 수 있을 만큼만 그린다. 계산만 한다(three 없음). 그리는 것은 app/build-guide/computer-scene.tsx.
// 크기의 근거: 부품 카드의 치수 → 완성품 형태(internals)에 적힌 치수 → 흔한 제품의 어림. 구멍을 뚫는 치수로 쓰지 않는다.
//
// 좌표: 부품마다 왼쪽 아래 밑면이 (0,0,0). 핀은 오른쪽 변(+x)에 나온다. 왼쪽으로 나와야 하면 mirror로 뒤집는다.

import type { Prim, Rope, Vec } from "./computer-models";

export type ModelKind = "board" | "stick" | "breadboard" | "display" | "distance" | "touch" | "sensor" | "servo" | "motor" | "vibration" | "jack" | "cap" | "diode" | "resistor" | "led" | "button" | "speaker" | "battery" | "module"
  | "adapter" | "usb" | "jumpers" | "grove" | "band" | "pad" | "tape" | "screws" | "washers" | "print" | "laptop" | "case" | "storage" | "service" | "driver" | "meter" | "screwdriver";

export type Model = { kind: ModelKind; prims: Prim[]; ropes: Rope[]; size: Vec; pins: Record<string, Vec>; ports: Record<string, { at: Vec; size: Vec }> };

const METAL = "#c9ced3", DARK = "#2a2c30", GOLD = "#d9b24a", WHITE = "#f4f4f1", GREEN = "#1f7a4d", BLUE = "#2f6fb5";
const box = (id: string, x: number, y: number, z: number, w: number, d: number, h: number, color: string, opacity?: number): Prim => ({ id, at: [x + w / 2, y + d / 2, z + h / 2], size: [w, d, h], color, ...(opacity != null ? { opacity } : {}) });
const cyl = (id: string, cx: number, cy: number, z: number, dia: number, h: number, color: string): Prim => ({ id, at: [cx, cy, z + h / 2], size: [dia, dia, h], color, shape: "cyl" });

const KINDS: Array<[RegExp, ModelKind]> = [
  [/출력 ?대행|프린트 ?대행|대행|서비스|배송/i, "service"],
  [/멀티미터|테스터기|multimeter/i, "meter"], [/(십자|일자|정밀)\s?(십자\s?)?드라이버|^드라이버$|screw ?driver/i, "screwdriver"],
  [/pca9685|서보 ?(드라이버|컨트롤러)|servo ?(driver|controller)/i, "driver"],
  [/브레드\s?보드|빵판|bread\s?board/i, "breadboard"],
  [/점퍼|jumper|전선 ?세트/i, "jumpers"],
  [/grove ?케이블|그로브 ?케이블|qwiic ?케이블|커넥터 ?케이블/i, "grove"],
  [/usb.*(케이블|cable)|데이터 ?케이블/i, "usb"],
  [/벨크로 ?패드|접착 ?벨크로|패드|찍찍이/i, "pad"], [/밴드|스트랩|strap|band/i, "band"],
  [/와셔|washer|무게추/i, "washers"], [/나사(?! ?단자)|볼트|screw/i, "screws"], [/테이프|tape/i, "tape"],
  [/m5stick|스틱c/i, "stick"],
  [/dc ?잭|dc ?jack|barrel|배럴/i, "jack"], [/어댑터|아답터|adapter|충전기/i, "adapter"],
  [/진동|vibrat|haptic|햅틱/i, "vibration"], [/servo|서보|\b[MS]G90S?\b/i, "servo"], [/motor|모터/i, "motor"],
  [/oled|lcd|tft|display|디스플레이|화면/i, "display"], [/vl53|\btof\b|거리|초음파|hc-?sr04/i, "distance"], [/ttp223|touch|터치/i, "touch"],
  [/diode|다이오드|\b1n\d{4}|쇼트키|schottky/i, "diode"], [/\d\s?[uµnp]f\b|콘덴서|커패시터|capacitor/i, "cap"], [/저항|resistor|\d\s?k?Ω/i, "resistor"],
  [/\bled\b|엘이디|neopixel|ws2812/i, "led"], [/버튼|button|스위치|switch/i, "button"], [/speaker|스피커|buzzer|부저/i, "speaker"],
  [/lipo|18650|배터리|전지|battery/i, "battery"], [/sensor|센서|\bimu\b|mpu/i, "sensor"]
];
export function kindOfPart(name: string, type = ""): ModelKind {
  if (/^(board|mcu|controller|보드)$/i.test(type)) return /m5stick/i.test(name) ? "stick" : "board";
  return KINDS.find(([re]) => re.test(name))?.[1] ?? KINDS.find(([re]) => re.test(type))?.[1] ?? "module";
}
export const KIND_NAME: Partial<Record<ModelKind, string>> = { breadboard: "브레드보드", display: "화면", distance: "거리 센서", touch: "터치 센서", sensor: "센서", servo: "서보", driver: "서보 드라이버", meter: "멀티미터", screwdriver: "십자드라이버", motor: "모터", vibration: "진동 모터", jack: "DC 전원 잭", cap: "콘덴서", diode: "다이오드", resistor: "저항", led: "LED", button: "버튼", speaker: "스피커", battery: "전지", adapter: "전원 어댑터", usb: "USB 데이터 케이블", jumpers: "점퍼선", grove: "연결 케이블", band: "벨크로 밴드", pad: "벨크로 패드", tape: "양면테이프", screws: "나사", washers: "와셔(무게추)", laptop: "노트북" };

/** 서보 드라이버(PCA9685)의 핀: 'V+'(서보 전원)와 'VCC'(칩 전원)는 다른 자리다. 서보 자리는 CH0~CH15 */
export function servoDriverPin(pin: string): string {
  const p = pin.trim();
  if (/^(v\+|vservo|servo_v|pwrin)(\.\d+)?$/i.test(p)) return "V+";
  const n = /^(?:led|pwm|ch|s|servo)?_?(\d{1,2})$/i.exec(p)?.[1];
  if (n != null && Number(n) < 16) return `CH${Number(n)}`;
  const base = p.toUpperCase().replace(/[._]\d+$/, "");
  return base === "VDD" ? "VCC" : base === "VSS" || base === "V-" || base === "-" ? "GND" : base;
}
/** 드라이버의 옆 단자: 위에서 아래로. 기판의 양옆에 같은 차례로 있다(Adafruit 815와 같은 모양의 모듈) */
export const DRIVER_SIDE = ["GND", "OE", "SCL", "SDA", "VCC", "V+"];
export const SIDE_VPLUS = "V+@옆";
export const driverAt = (n: number) => 7 + n * 2.54 + Math.floor(n / 4) * 3;

/** 오른쪽 변의 핀 머리: 위(+y)에서 아래로 차례대로 */
function header(w: number, d: number, z: number, names: string[], wide = false): { prims: Prim[]; pins: Record<string, Vec> } {
  const n = Math.max(1, names.length), pitch = wide ? 6 : Math.min(5, Math.max(2.54, (d - 4) / n)), len = n * pitch, y0 = d / 2 + len / 2 - pitch / 2;
  const pins: Record<string, Vec> = {}; const prims: Prim[] = [box("header", w - 3, d / 2 - len / 2, z, 2.6, len, 2.6, DARK)];
  names.forEach((name, i) => { const y = y0 - i * pitch; pins[name] = [w + 5, y, z + 1.3]; prims.push(box(`pin-${i}`, w - 0.6, y - 0.4, z + 0.9, 5.4, 0.8, 0.8, GOLD)); });
  return { prims, pins };
}

/** 부품 하나의 모양 */
export function partModel(kind: ModelKind, o: { pins?: string[]; size?: Vec; mcu?: Array<{ name: string; x: number; y: number }>; flip?: boolean; /** 핀마다 글자를 붙일 모듈: 글자가 들어갈 만큼 핀 사이를 띄운다 */ strip?: boolean; /** 나사·와셔: 그릴 수. 이름표의 수와 같게 그린다 */ count?: number } = {}): Model {
  const names = o.pins ?? [];
  const make = (size: Vec, prims: Prim[], extra: Partial<Model> = {}): Model => ({ kind, prims, ropes: [], size, pins: {}, ports: {}, ...extra });
  const module = (w: number, d0: number, color: string, more: Prim[]): Model => { const d = o.strip ? Math.max(d0, names.length * 6 + 3) : d0, h = header(w, d, 1.6, names, o.strip); return make([w, d, 5], [box("pcb", 0, 0, 0, w, d, 1.6, color), ...more, ...(names.length ? h.prims : [])], { pins: h.pins }); };
  switch (kind) {
    case "board": {
      const w = o.size?.[0] ?? 25.4, d = o.size?.[1] ?? 48;
      const pads = (o.mcu ?? []).map((p, i) => cyl(`pad-${i}`, p.x, p.y, 1.6, 1.7, 0.5, GOLD));
      const can = Math.min(13, w * 0.62);
      return make([w, d, 5], [box("pcb", 0, 0, 0, w, d, 1.6, "#23262b"), box("usb", w / 2 - 4.5, d - 6, 1.6, 9, 7.4, 3.2, METAL), box("can", w / 2 - can / 2, d * 0.2, 1.6, can, Math.min(15, d * 0.4), 2, "#aeb4ba"), box("btn-a", w / 2 - 6, 1, 1.6, 2.4, 2.4, 1, WHITE), box("btn-b", w / 2 + 3.6, 1, 1.6, 2.4, 2.4, 1, WHITE), ...pads],
        { pins: Object.fromEntries((o.mcu ?? []).map((p) => [p.name, [p.x, p.y, 2] as Vec])), ports: { usb: { at: [w / 2, d - 1.5, 3.2], size: [10, 9, 4.4] } } });
    }
    case "stick": {
      // 화면이 위, 단자(USB-C·Grove)가 오른쪽 끝. 앞의 큰 단추가 A, 옆의 작은 단추가 전원
      const w = 48, d = 24, h = 14;
      return make([w, d, h], [box("body", 0, 0, 0, w, d, h, "#f08a3c"), box("face", 2, 2, h, w - 4, d - 4, 0.4, "#25282d"), box("screen", 5, 4.5, h + 0.4, 25, 15, 0.3, "#0d2b3a"), box("digits", 11, 9, h + 0.7, 12, 6, 0.1, "#63d6ff"), box("button-a", 34, 6.5, h + 0.4, 7, 11, 1.2, "#d9dde1"), box("button-power", 12, -1, 5, 6, 1, 4, "#d9dde1"),
        box("usb", w - 0.4, 13, 4, 1.2, 9, 3.4, METAL), box("usb-in", w + 0.7, 14, 4.8, 0.2, 7, 1.8, DARK), box("grove", w - 0.4, 2, 3, 1.4, 9.6, 5.4, WHITE), box("grove-in", w + 0.9, 3, 4, 0.2, 7.6, 3.4, "#9aa1a8")],
        { ports: { usb: { at: [w, 17.5, 5.7], size: [4, 10, 5] }, plug: { at: [w, 6.8, 5.7], size: [4, 10.4, 6.4] }, a: { at: [37.5, 12, h + 1.4], size: [8, 12, 2.4] }, power: { at: [15, -0.5, 7], size: [7, 3, 5] }, screen: { at: [17.5, 12, h + 0.8], size: [26, 16, 1.4] } } });
    }
    case "breadboard": { const b = breadboardModel(17, false); return make(b.size, b.prims); }
    case "display": return module(35.4, 33.5, "#23407a", [box("glass", 1.5, 6, 1.6, 27, 22, 1.4, "#101418"), box("eye-a", 7, 13, 3, 5, 8, 0.1, "#7fe3ff"), box("eye-b", 18, 13, 3, 5, 8, 0.1, "#7fe3ff")]);
    case "distance": return module(18, 14, "#5b3f8f", [box("eye", 5, 5, 1.6, 4.4, 2.6, 1.2, "#15171a"), cyl("hole-a", 2.4, 2.4, 1.6, 2.4, 0.1, GOLD), cyl("hole-b", 2.4, 11.6, 1.6, 2.4, 0.1, GOLD)]);
    case "touch": return module(20, 15, "#b8322d", [cyl("pad", 8, 7.5, 1.6, 10, 0.2, "#e9e2d2"), cyl("pad-in", 8, 7.5, 1.8, 6, 0.1, "#b8322d")]);
    case "servo": {
      const colors: Record<string, string> = {}; const order = names.length ? names : ["GND", "V+", "SIG"];
      for (const n of order) colors[n] = /gnd|-|−/i.test(n) ? "#6b4128" : /v\+|vcc|\+|5v/i.test(n) ? "#d64545" : "#f0932b";
      const y0 = 6 + order.length * 1.6;
      const pins: Record<string, Vec> = {}; const ropes: Rope[] = [];
      order.forEach((n, i) => { const y = y0 - i * 3.2; pins[n] = [52, y, 2.2]; ropes.push({ id: `lead-${i}`, color: colors[n], r: 0.75, pts: [[23, 6 + (1 - i) * 0.9, 5], [32, 6 + (1 - i) * 1.2, 3.4], [44, y, 2.2]] }); });
      return make([49, 14, 32], [box("body", 0, 0, 0, 23, 12.2, 22.7, "#3d78c2"), box("ears", -5, 0, 15.5, 33, 12.2, 2.5, "#3d78c2"), cyl("gear", 6.2, 6.1, 22.7, 11.5, 4, "#3568a8"), cyl("shaft", 6.2, 6.1, 26.7, 4.6, 3.2, GOLD), box("horn", 2.8, 4, 29.4, 22, 4.2, 1.8, WHITE), cyl("ear-a", -2.6, 6.1, 18, 2.4, 0.1, DARK), cyl("ear-b", 25.6, 6.1, 18, 2.4, 0.1, DARK), box("plug", 44, y0 - (order.length - 1) * 3.2 - 1.6, 0.8, 7.4, order.length * 3.2, 2.8, DARK)], { pins, ropes });
    }
    case "driver": {
      // 가운데 위: 서보 전원 나사 단자(V+·GND). 아래: 서보 3핀 자리 16개(가장자리부터 GND·V+·PWM). 옆: 신호·칩 전원 여섯 핀
      const w = 62.5, d = 25.4, left = !!o.flip, prims: Prim[] = [box("pcb", 0, 0, 0, w, d, 1.6, "#1f4f8f"), box("chip", 27, 13.4, 1.6, 9, 4, 1, DARK), box("term", 25.5, 18.6, 1.6, 11, 7.4, 8.4, "#2f6fb5"), cyl("screw-p", 28.4, 22.2, 10, 3.8, 0.5, METAL), cyl("screw-m", 33.6, 22.2, 10, 3.8, 0.5, METAL)];
      for (let g = 0; g < 4; g++) for (const [k, color] of [[0, DARK], [1, "#c23b3b"], [2, "#e0b024"]] as const) prims.push(box(`base-${g}-${k}`, driverAt(g * 4) - 1.27, 1.4 + k * 2.54, 1.6, 4 * 2.54, 2.44, 2.4, color));
      const ports: Model["ports"] = {}, at: Record<string, Vec> = { "V+": [28.4, 25.4, 5], "GND@나사": [33.6, 25.4, 5] };
      for (let n = 0; n < 16; n++) { const x = driverAt(n); for (let k = 0; k < 3; k++) prims.push(box(`pin-${n}-${k}`, x - 0.32, 2.3 + k * 2.54, 4, 0.64, 0.64, 6, GOLD)); at[`CH${n}`] = [x, 7.7, 7]; ports[`ch${n}`] = { at: [x, 5.2, 7], size: [2.6, 8, 7] }; }
      for (const side of [0, 1]) { const x = side ? w - 2.8 : 0.4; prims.push(box(`side-${side}`, x, 4.8, 1.6, 2.4, 6 * 2.54, 2.4, DARK)); DRIVER_SIDE.forEach((_, i) => prims.push(box(`side-pin-${side}-${i}`, side ? w - 1 : -4, 18.4 - i * 2.54, 2.5, 5, 0.64, 0.64, GOLD))); }
      // 옆 핀 줄의 V+는 나사 단자의 V+와 다른 자리라 이름을 따로 둔다
      DRIVER_SIDE.forEach((n, i) => { at[n === "V+" ? SIDE_VPLUS : n] = [left ? -4 : w + 4, 18.7 - i * 2.54, 2.8]; });
      const pins = { ...at }; for (const n of names) { const p = at[servoDriverPin(n)]; if (p) pins[n] = p; }
      return make([w, d, 11], prims, { pins, ports: { ...ports, term: { at: [31, 22.3, 6], size: [12, 8, 9] } } });
    }
    case "meter": return make([38, 62, 12], [box("body", 0, 0, 0, 38, 62, 11, "#e3b22e"), box("face", 3, 3, 11, 32, 56, 0.4, "#2a2c30"), box("lcd", 6, 42, 11.4, 26, 13, 0.4, "#b9c7a6"), cyl("dial", 19, 25, 11.4, 19, 2, "#4a4d54"), box("dial-mark", 18.2, 25, 13.4, 1.6, 8.5, 0.3, WHITE), cyl("jack-a", 11, 8, 11.4, 5, 0.5, "#d64545"), cyl("jack-b", 27, 8, 11.4, 5, 0.5, "#0c0d0f")]);
    case "screwdriver": return make([58, 12, 12], [{ id: "grip", at: [13, 6, 6], size: [26, 11, 11], color: "#d64545", shape: "cyl", axis: "x" }, { id: "cap", at: [1.5, 6, 6], size: [3, 9, 9], color: DARK, shape: "cyl", axis: "x" }, { id: "shaft", at: [41, 6, 6], size: [32, 3, 3], color: METAL, shape: "cyl", axis: "x" }, { id: "tip", at: [57, 6, 6], size: [3, 2, 2], color: "#8e949b", shape: "cyl", axis: "x" }]);
    case "vibration": return make([24, 24, 8], [box("body", 0, 0, 0, 24, 24, 8, "#e4e6e8"), cyl("motor", 12, 12, 8, 13, 0.8, "#8e949b"), cyl("motor-in", 12, 12, 8.8, 5, 0.2, DARK), box("grove", 23.4, 7, 1.4, 1.4, 10, 5.4, WHITE), box("grove-in", 24.7, 8, 2.4, 0.2, 8, 3.4, "#9aa1a8")], { ports: { plug: { at: [24, 12, 4.1], size: [4, 11, 6.6] } } });
    case "motor": return make([30, 20, 20], [{ id: "can", at: [15, 10, 10], size: [24, 20, 20], color: "#aeb4ba", shape: "cyl", axis: "x" }, { id: "shaft", at: [30, 10, 10], size: [8, 2.4, 2.4], color: METAL, shape: "cyl", axis: "x" }], { pins: Object.fromEntries(names.map((n, i) => [n, [3, 6 + i * 4, 20] as Vec])) });
    case "jack": {
      const plus = names.find((n) => /\+|vcc|out\b|5v/i.test(n)) ?? "+", minus = names.find((n) => n !== plus) ?? "-";
      return make([34, 14, 12], [box("jack", 0, 1.5, 0, 14, 11, 11, "#1f2125"), { id: "mouth", at: [-0.1, 7, 6], size: [0.6, 7.4, 7.4], color: "#5a5f66", shape: "cyl", axis: "x" }, box("block", 14, 0, 0, 18, 14, 11, "#2f9e5b"), cyl("screw-p", 25, 10.5, 11, 5, 0.6, METAL), cyl("screw-m", 25, 3.5, 11, 5, 0.6, METAL), box("slot-p", 32, 8, 2.5, 0.3, 5, 5, DARK), box("slot-m", 32, 1, 2.5, 0.3, 5, 5, DARK), box("mark-p1", 17, 9.8, 11, 4, 1, 0.2, WHITE), box("mark-p2", 18.5, 8.3, 11, 1, 4, 0.2, WHITE), box("mark-m", 17, 3, 11, 4, 1, 0.2, WHITE)],
        { pins: { [plus]: [33, 10.5, 5], [minus]: [33, 3.5, 5] }, ports: { dc: { at: [0, 7, 6], size: [4, 11, 11] } } });
    }
    case "cap": return make([10, 10, 20], [cyl("can", 5, 5, 4, 10, 16, "#23345e"), box("stripe", 7.6, 2.6, 4.5, 2.6, 4.8, 15, "#dfe5ee"), cyl("top", 5, 5, 20, 9.4, 0.2, "#c4c9cd"), box("leg-p", 2.2, 4.7, 0, 0.7, 0.7, 4, METAL), box("leg-m", 7.2, 4.7, 0, 0.7, 0.7, 4, METAL)]);
    case "diode": return make([22, 4, 4], [{ id: "body", at: [11, 2, 2], size: [6, 3.2, 3.2], color: "#1c1e22", shape: "cyl", axis: "x" }, { id: "band", at: [13, 2, 2], size: [1.1, 3.4, 3.4], color: "#e6e9ec", shape: "cyl", axis: "x" }, box("wire", 0, 1.6, 1.6, 22, 0.8, 0.8, METAL)]);
    case "resistor": return make([22, 4, 4], [{ id: "body", at: [11, 2, 2], size: [6.5, 2.6, 2.6], color: "#d9c08e", shape: "cyl", axis: "x" }, ...["#8b4a2b", "#1c1e22", "#d64545"].map((c, i): Prim => ({ id: `ring-${i}`, at: [9.4 + i * 1.5, 2, 2], size: [0.6, 2.8, 2.8], color: c, shape: "cyl", axis: "x" })), box("wire", 0, 1.6, 1.6, 22, 0.8, 0.8, METAL)]);
    case "led": return make([6, 6, 12], [cyl("lens", 3, 3, 4, 5, 7, "#e2463b"), box("leg-a", 1.4, 2.7, 0, 0.6, 0.6, 4, METAL), box("leg-b", 4, 2.7, 0, 0.6, 0.6, 4, METAL)]);
    case "button": return names.length ? module(18, 14, "#23262b", [box("sw", 4, 4, 1.6, 6, 6, 3.4, METAL), cyl("cap", 7, 7, 5, 3.6, 1.4, DARK)]) : make([6, 6, 5], [box("sw", 0, 0, 0, 6, 6, 3.4, METAL), cyl("cap", 3, 3, 3.4, 3.6, 1.4, DARK)]);
    case "speaker": return module(26, 24, "#23262b", [cyl("cone", 11, 12, 1.6, 19, 4, "#3a3d44"), cyl("cone-in", 11, 12, 5.6, 8, 0.4, "#8e949b")]);
    case "battery": return make([50, 34, 6], [box("cell", 0, 0, 0, 50, 34, 6, "#b9bec4"), box("tab", 46, 6, 6, 4, 22, 0.3, "#e0b25c")], { pins: Object.fromEntries(names.map((n, i) => [n, [52, 22 - i * 8, 3] as Vec])) });
    case "adapter": return make([62, 40, 28], [box("psu", 8, 0, 0, 44, 40, 28, WHITE), box("psu-pin-a", 0, 10, 12, 8, 3.6, 3.6, METAL), box("psu-pin-b", 0, 26, 12, 8, 3.6, 3.6, METAL), box("mark", 20, 10, 28, 20, 20, 0.2, "#c4c9cd")]);
    case "usb": { const ring: Vec[] = Array.from({ length: 15 }, (_, i) => { const a = (i / 12) * Math.PI * 2; return [22 + 13 * Math.cos(a), 18 + 11 * Math.sin(a), 2 + i * 0.12]; }); return make([50, 34, 8], [box("plug-a", 40, 30, 0.6, 13, 9, 5, "#3a3d44"), box("tip-a", 53, 32, 1.8, 6, 5, 2.6, METAL), box("plug-b", 40, -4, 0.6, 15, 12, 6, "#3a3d44"), box("tip-b", 55, -3, 1.4, 9, 10, 4.4, METAL)], { ropes: [{ id: "cable", color: "#3a3d44", r: 1.6, pts: [[41, 34, 3], [34, 34, 3], ...ring, [34, 2, 3], [41, 2, 3]] }] }); }
    case "jumpers": return make([40, 22, 3], [], { ropes: ["#d64545", "#2a2c30", "#e0b024", "#2f9e5b", "#2f6fb5"].map((c, i): Rope => ({ id: `j${i}`, color: c, r: 0.9, pts: [[0, 2 + i * 4, 1], [13, 4 + i * 4, 2.5], [27, 0 + i * 4, 1], [40, 2 + i * 4, 1]] })) });
    case "grove": return make([44, 12, 6], [box("plug-a", -2, 1, 0, 8, 10, 5, WHITE), box("plug-b", 38, 1, 0, 8, 10, 5, WHITE)], { ropes: groveRopes([6, 6, 2.5], [38, 6, 2.5]) });
    case "band": return make([64, 34, 24], [box("strap", 8, 6, 0, 56, 22, 2, "#26282c"), box("loop", 10, 7, 2, 50, 20, 0.3, "#4a4d54")], { ropes: [0, 1, 2, 3].map((i): Rope => ({ id: `curl-${i}`, color: "#26282c", r: 2.6, pts: [[14, 8.5 + i * 5.5, 1.5], [2, 8.5 + i * 5.5, 6], [2, 8.5 + i * 5.5, 16], [12, 8.5 + i * 5.5, 22], [24, 8.5 + i * 5.5, 20]] })) });
    case "pad": return make([44, 24, 3], [box("pad-a", 0, 0, 0, 24, 24, 1.2, "#f0ead8"), box("hook-a", 0, 0, 1.2, 24, 24, 1.2, "#2a2c30"), box("pad-b", 29, 3, 0, 17, 17, 1.2, "#f0ead8"), box("hook-b", 29, 3, 1.2, 17, 17, 1.2, "#2a2c30")]);
    case "tape": return make([40, 40, 14], [cyl("roll", 20, 20, 0, 38, 14, "#e7e2d2"), cyl("foam", 20, 20, 14, 34, 0.2, "#c9c2ad"), cyl("core", 20, 20, 14.2, 22, 0.2, "#7b6a4c")]);
    case "screws": { const n = Math.min(24, Math.max(1, o.count ?? 6)), cols = Math.min(n, n > 12 ? 6 : n > 8 ? 5 : n > 4 ? Math.ceil(n / 2) : n); return make([cols * 11 - 1, Math.ceil(n / cols) * 11 - 2, 8], Array.from({ length: n }, (_, i) => i).flatMap((i) => { const x = 4 + (i % cols) * 11, y = 5 + Math.floor(i / cols) * 11; return [cyl(`head-${i}`, x, y, 6, 5.6, 2, METAL), cyl(`body-${i}`, x, y, 0, 2.8, 6, "#8e949b"), box(`slot-${i}`, x - 1.6, y - 0.3, 8, 3.2, 0.6, 0.1, DARK)]; })); }
    case "washers": return make([36, 24, 9], (o.count ? [[9, 9], [26, 9], [17, 19]].map(([x, y], i) => [x, y, Math.floor((Math.min(12, o.count!) + 2 - i) / 3)]).filter((q) => q[2]) : [[9, 9, 4], [26, 9, 2], [17, 19, 3]]).flatMap(([x, y, n], k) => Array.from({ length: n }, (_, i) => [cyl(`w${k}-${i}`, x, y, i * 1.8, 16, 1.5, i % 2 ? "#aeb4ba" : METAL)]).flat().concat(cyl(`h${k}`, x, y, n * 1.8 - 0.3, 8, 0.1, DARK))));
    case "laptop": return make([100, 74, 60], [box("base", 0, 0, 0, 100, 66, 4, "#b9bec4"), box("keys", 8, 26, 4, 84, 32, 0.4, "#3a3d44"), box("track", 36, 5, 4, 28, 16, 0.3, "#a4aab0"), box("lid", 0, 66, 4, 100, 3, 60, "#b9bec4"), box("screen", 4, 65.4, 9, 92, 0.8, 50, "#12324a"), box("bar", 24, 64.9, 30, 52, 0.6, 6, "#3a5a70"), box("bar-on", 24, 64.6, 30, 34, 0.6, 6, "#63d6a0")], { ports: { usb: { at: [0, 46, 2.4], size: [4, 11, 4.4] } } });
    case "print": return make([48, 34, 24], [box("shell-a", 0, 0, 0, 26, 20, 20, "#f0ece2"), box("shell-b", 30, 0, 0, 18, 16, 10, "#e5dfd0"), box("shell-c", 30, 20, 0, 6, 6, 18, "#e5dfd0"), box("shell-d", 40, 20, 0, 6, 6, 18, "#e5dfd0")]);
    default: return module(o.size ? Math.min(50, Math.max(14, o.size[0])) : 24, o.size ? Math.min(50, Math.max(12, o.size[1])) : 18, kind === "sensor" ? GREEN : BLUE, [box("chip", 6, 5, 1.6, 7, 7, 1.4, DARK)]);
  }
}

const PITCH = 2.54;
/** 빵판의 구멍 자리: 줄 1번이 뒤쪽(+y, USB 단자 쪽) 끝이다 */
export function breadGeom(rows: number, rails: boolean) {
  const w = rails ? 55 : 35, d = (rows - 1) * PITCH + 6.4, h = 9, x0 = (w - 11 * PITCH) / 2;
  const y = (row: number) => d - 3.2 - (row - 1) * PITCH;
  const railX = { "L-": 3, "L+": 5.6, "R+": w - 5.6, "R-": w - 3 } as Record<string, number>;
  return { w, d, h, x: (col: number) => x0 + col * PITCH, y, hole: (o: { row?: number; col?: number; rail?: string; n?: number }): Vec => (o.rail ? [railX[o.rail], y(4 + ((o.n ?? 0) * 2) % (rows - 6)), h] : [x0 + (o.col ?? 0) * PITCH, y(o.row ?? 1), h]) };
}
/** 빵판: 흰 몸통, 가운데 홈, 한 줄(다섯 구멍)마다 옅은 띠와 구멍 */
export function breadboardModel(rows: number, rails: boolean): { prims: Prim[]; size: Vec; dots: Vec[] } {
  const g = breadGeom(rows, rails), dots: Vec[] = [];
  const prims: Prim[] = [box("body", 0, 0, 0, g.w, g.d, g.h, WHITE), box("groove", g.x(5) - 0.6, 0, g.h, g.x(6) - g.x(5) + 1.2, g.d, 0.08, "#c9c3b6")];
  for (let r = 1; r <= rows; r++) {
    for (const c0 of [0, 7]) { prims.push(box(`row-${c0}-${r}`, g.x(c0) - 1, g.y(r) - 0.75, g.h, 4 * PITCH + 2, 1.5, 0.08, "#dfe3e6")); for (let c = c0; c < c0 + 5; c++) dots.push([g.x(c), g.y(r), g.h + 0.12]); }
  }
  if (rails) for (const [k, color] of [["L-", "#3a6fd0"], ["L+", "#d64545"], ["R+", "#d64545"], ["R-", "#3a6fd0"]] as const) { const x = g.hole({ rail: k, n: 0 })[0]; prims.push(box(`rail-${k}`, x - 1, 3, g.h, 2, g.d - 6, 0.08, color, 0.35)); for (let r = 2; r < rows; r++) dots.push([x, g.y(r), g.h + 0.12]); }
  return { prims, size: [g.w, g.d, g.h], dots };
}

/** 네 가닥이 나란한 케이블 하나(Grove·Qwiic) */
export function groveRopes(a: Vec, b: Vec, sag = 6): Rope[] {
  const colors = ["#e0b024", "#f4f4f1", "#d64545", "#2a2c30"];
  return colors.map((color, i): Rope => { const o = (i - 1.5) * 1.7; return { id: `core-${i}`, color, r: 0.8, pts: [[a[0], a[1] + o, a[2]], [a[0] + (b[0] - a[0]) * 0.3, a[1] + o + sag * 0.6, Math.max(1.4, a[2] - 1)], [a[0] + (b[0] - a[0]) * 0.7, b[1] + o + sag * 0.6, Math.max(1.4, b[2] - 1)], [b[0], b[1] + o, b[2]]] }; });
}

/** 좌우로 뒤집는다: 핀이 왼쪽 변으로 나온다 */
export function mirror(m: Model): Model {
  const w = m.size[0], fx = (p: Vec): Vec => [w - p[0], p[1], p[2]];
  return { ...m, prims: m.prims.map((p) => ({ ...p, at: fx(p.at) })), ropes: m.ropes.map((r) => ({ ...r, pts: r.pts.map(fx) })), pins: Object.fromEntries(Object.entries(m.pins).map(([k, v]) => [k, fx(v)])), ports: Object.fromEntries(Object.entries(m.ports).map(([k, v]) => [k, { ...v, at: fx(v.at) }])) };
}
