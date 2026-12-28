// 리눅스 컴퓨터 조립 장면의 모양: 보드(단자 자리 포함), 케이스 바닥·뚜껑, 팬, 메모리 카드, 전원 어댑터, 카드 리더기.
//
// 단순한 상자·원기둥으로 실제 크기(mm)를 맞춘다. 계산만 한다(three 없음). 그리는 것은 app/build-guide/computer-scene.tsx.
//
// 자리의 근거
//  - 라즈베리 파이 5: 보드 85×56mm(부품 카드 raspberry-pi-5의 치수), 고정 구멍 58×49mm 간격·모서리에서 3.5mm,
//    USB-C 전원 단자 중심은 긴 변의 모서리에서 11.2mm (공식 기구 도면). 그 밖의 단자(HDMI·USB·랜·FAN·카드 자리)는
//    도면과 실물 사진을 보고 잡은 어림이다: 어느 변의 어디쯤인지를 보이는 데 쓰고, 구멍을 뚫는 치수로 쓰지 않는다.
//  - 메모리 카드: microSD 15×11×1mm (규격).
//  - 케이스·어댑터·리더기: 상품마다 달라 어림이다. 케이스는 완성품 형태에 적힌 크기가 있으면 그것을 쓴다.
//
// 좌표: x = 긴 변, y = 짧은 변, z = 위. 부품마다 왼쪽 아래 밑면이 (0,0,0)이다.

export type Vec = [number, number, number];
export type Prim = { id: string; at: Vec; size: Vec; color: string; shape?: "box" | "cyl"; opacity?: number; /** 누운 원기둥의 축. 없으면 위아래 */ axis?: "x" | "y"; /** 축의 + 쪽 끝 지름의 비율 (팔뚝처럼 가늘어지는 것) */ taper?: number };
/** 휘는 선: 점들을 지나는 줄. fresh면 이번 단계에서 자라나며 그려진다 */
export type Rope = { id: string; pts: Vec[]; color: string; r: number; fresh?: boolean; dim?: boolean };
export type FeatureId = "usbc" | "hdmi" | "usb" | "eth" | "gpio" | "fan" | "sd" | "soc";
export type Feature = { id: FeatureId; label: string; at: Vec; size: Vec };

export const BOARD_T = 1.4;
export const PI5 = { width: 85, depth: 56, thickness: BOARD_T, holes: [[3.5, 3.5], [61.5, 3.5], [3.5, 52.5], [61.5, 52.5]] as Array<[number, number]> };

/** 보드의 단자 자리(보드 좌표, 중심과 크기). sd만 밑면에 있다 */
export const PI5_FEATURES: Record<FeatureId, Feature> = {
  usbc: { id: "usbc", label: "전원 단자 (USB-C)", at: [11.2, 3.2, BOARD_T + 1.6], size: [9, 7.4, 3.2] },
  hdmi: { id: "hdmi", label: "화면 단자", at: [32.7, 3, BOARD_T + 1.5], size: [20, 6.5, 3] },
  usb: { id: "usb", label: "USB 단자", at: [77, 38, BOARD_T + 8], size: [17.5, 32, 16] },
  eth: { id: "eth", label: "랜 단자", at: [75.5, 10.2, BOARD_T + 6.75], size: [21, 16, 13.5] },
  gpio: { id: "gpio", label: "40핀 헤더", at: [32.5, 52.5, BOARD_T + 4.25], size: [51, 5, 8.5] },
  fan: { id: "fan", label: "FAN 단자", at: [66.5, 53, BOARD_T + 1.6], size: [6, 3.6, 3.2] },
  sd: { id: "sd", label: "카드 자리 (보드 밑면)", at: [6, 28, -0.9], size: [12, 12, 1.8] },
  soc: { id: "soc", label: "칩", at: [29, 30, BOARD_T + 1.2], size: [15, 15, 2.4] }
};

const GREEN = "#1f7a4d", METAL = "#c9ced3", DARK = "#2a2c30", GOLD = "#d9b24a", WHITE = "#f4f4f1";

/** 보드: 초록 기판 위에 단자들 */
export function boardPrims(): Prim[] {
  const f = PI5_FEATURES;
  const of = (id: FeatureId, color: string): Prim => ({ id, at: f[id].at, size: f[id].size, color });
  return [
    { id: "pcb", at: [PI5.width / 2, PI5.depth / 2, BOARD_T / 2], size: [PI5.width, PI5.depth, BOARD_T], color: GREEN },
    of("usbc", METAL), { id: "hdmi-a", at: [26, 3, BOARD_T + 1.5], size: [7, 6.5, 3], color: METAL }, { id: "hdmi-b", at: [39.5, 3, BOARD_T + 1.5], size: [7, 6.5, 3], color: METAL },
    { id: "usb-a", at: [77, 29.1, BOARD_T + 8], size: [17.5, 14.5, 16], color: METAL }, { id: "usb-b", at: [77, 47, BOARD_T + 8], size: [17.5, 14.5, 16], color: METAL },
    of("eth", METAL), of("gpio", DARK), of("fan", WHITE), of("soc", "#aeb4ba"), of("sd", METAL),
    { id: "radio", at: [12, 44, BOARD_T + 1], size: [12, 10, 2], color: METAL }, { id: "chip2", at: [58, 26, BOARD_T + 0.8], size: [9, 9, 1.6], color: DARK },
    ...PI5.holes.map(([x, y], i): Prim => ({ id: `hole-${i}`, at: [x, y, BOARD_T + 0.05], size: [5.4, 5.4, 0.2], color: GOLD, shape: "cyl" }))
  ];
}

export const CARD = { width: 15, depth: 11, thickness: 1 };
/** 메모리 카드: 긴 쪽이 보드 안으로 들어간다. 금색 접점은 한쪽 면의 안쪽 끝 */
/** 메모리 카드: 금색 접점이 위(+z), 상표가 아래. 꽂을 때는 접점이 보드를 본다(상표가 보드 바깥을 본다. raspberrypi.com 시작 안내) */
export function cardPrims(): Prim[] {
  return [{ id: "card", at: [7.5, 5.5, 0.5], size: [15, 11, 1], color: "#30343a" }, { id: "card-pads", at: [3, 5.5, 1.02], size: [5, 9, 0.1], color: GOLD }, { id: "card-mark", at: [7.5, 5.5, -0.02], size: [7, 7, 0.1], color: "#c8423a" }];
}

export type CaseSize = { width: number; depth: number; height: number };
export const DEFAULT_CASE: CaseSize = { width: 95, depth: 64, height: 31 };
const WALL = 2, BASE_H = 9;
/** 케이스 바닥 틀: 낮은 벽. 보드는 안쪽에 얹힌다 */
export function caseBasePrims(c: CaseSize): Prim[] {
  const col = "#3a3d44";
  return [
    { id: "floor", at: [c.width / 2, c.depth / 2, WALL / 2], size: [c.width, c.depth, WALL], color: col },
    { id: "wall-front", at: [c.width / 2, WALL / 2, WALL + 1], size: [c.width, WALL, 2], color: col }, { id: "wall-back", at: [c.width / 2, c.depth - WALL / 2, BASE_H / 2], size: [c.width, WALL, BASE_H], color: col },
    // 카드 쪽 벽은 카드 홈만큼 낮다
    { id: "wall-left-a", at: [WALL / 2, c.depth / 4 - 3, BASE_H / 2], size: [WALL, c.depth / 2 - 10, BASE_H], color: col }, { id: "wall-left-b", at: [WALL / 2, (c.depth * 3) / 4 + 3, BASE_H / 2], size: [WALL, c.depth / 2 - 10, BASE_H], color: col },
    { id: "wall-right", at: [c.width - WALL / 2, c.depth / 2, WALL + 1], size: [WALL, c.depth, 2], color: col },
    ...[[9, 8], [67, 8], [9, c.depth - 8], [67, c.depth - 8]].map(([x, y], i): Prim => ({ id: `post-${i}`, at: [x, y, WALL + 1.5], size: [5, 5, 3], color: "#4a4e56", shape: "cyl" }))
  ];
}
/** 보드가 케이스 바닥 틀 안에 얹히는 자리(케이스 좌표) */
export const boardSeat = (c: CaseSize): Vec => [(c.width - PI5.width) / 2 + 0.5, (c.depth - PI5.depth) / 2, WALL + 3];
export const FAN = { size: 30, height: 7 };
/** 케이스 뚜껑: 윗판과 벽, 윗면의 바람 구멍, 안쪽의 팬. fan이 false면 팬을 그리지 않는다 */
export function caseLidPrims(c: CaseSize, fan: boolean): Prim[] {
  const h = c.height - BASE_H, col = "#e9e7e2", top = h - WALL / 2;
  const prims: Prim[] = [
    { id: "lid-top", at: [c.width / 2, c.depth / 2, top], size: [c.width, c.depth, WALL], color: col },
    { id: "lid-front", at: [c.width / 2, WALL / 2, h / 2], size: [c.width, WALL, h], color: col, opacity: 0.55 }, { id: "lid-back", at: [c.width / 2, c.depth - WALL / 2, h / 2], size: [c.width, WALL, h], color: col, opacity: 0.55 },
    { id: "lid-left", at: [WALL / 2, c.depth / 2, h / 2], size: [WALL, c.depth, h], color: col, opacity: 0.55 },
    // 바람 구멍
    ...[-9, -3, 3, 9].map((d, i): Prim => ({ id: `vent-${i}`, at: [c.width / 2 - 6, c.depth / 2 + d, h + 0.05], size: [26, 2.4, 0.2], color: "#55585e" }))
  ];
  if (fan) prims.push({ id: "fan-frame", at: [c.width / 2 - 6, c.depth / 2, h - WALL - FAN.height / 2], size: [FAN.size, FAN.size, FAN.height], color: "#2c2e33" }, { id: "fan-hub", at: [c.width / 2 - 6, c.depth / 2, h - WALL - FAN.height - 0.3], size: [22, 22, 0.6], color: "#8e949b", shape: "cyl" });
  return prims;
}
/** 팬 틀: 바닥과 뚜껑 사이에 끼는 조각. 옆벽과 팬이 달려 있고, 위는 열려 있어 팬이 보인다 */
export function caseFramePrims(c: CaseSize): Prim[] {
  const bar = c.height - BASE_H - WALL - 1;
  return [...caseLidPrims(c, true).filter((p) => p.id !== "lid-top" && !p.id.startsWith("vent-")).map((p) => ({ ...p, color: p.id.startsWith("lid-") ? FRAME : p.color })),
    // 팬을 붙잡는 가로대 둘
    ...[-17, 17].map((d, i): Prim => ({ id: `frame-bar-${i}`, at: [c.width / 2 - 6 + d, c.depth / 2, bar], size: [4, c.depth, 2], color: FRAME }))];
}
/** 뚜껑 판: 팬 틀 위에 덮는 얇은 판. 밑면이 z=0이다 */
export const caseTopPrims = (c: CaseSize): Prim[] => [{ id: "lid-top", at: [c.width / 2, c.depth / 2, WALL / 2], size: [c.width, c.depth, WALL], color: "#f4f2ee" }, ...[-9, -3, 3, 9].map((d, i): Prim => ({ id: `vent-${i}`, at: [c.width / 2 - 6, c.depth / 2 + d, WALL + 0.05], size: [26, 2.4, 0.2], color: "#55585e" }))];
const FRAME = "#c9cdd2";
/** 뚜껑을 닫은 케이스: 속이 비치지 않는 상자에 단자 구멍만 보인다. 보드의 단자 자리에 맞춰 구멍을 그린다 */
export function closedCasePrims(c: CaseSize, fan: boolean): Prim[] {
  const f = PI5_FEATURES, b = boardSeat(c), h = c.height - BASE_H;
  const lid = caseLidPrims(c, fan).filter((p) => !p.id.startsWith("fan-")).map((p) => ({ ...p, at: [p.at[0], p.at[1], p.at[2] + BASE_H] as Vec, opacity: 1 }));
  const front = (id: string, x: number, w: number, z: number, t: number): Prim[] => [{ id: `${id}-rim`, at: [x, -0.05, z], size: [w + 2, 0.5, t + 2], color: METAL }, { id, at: [x, -0.35, z], size: [w, 0.5, t], color: DARK }];
  const side = (id: string, y: number, d: number, z: number, t: number): Prim[] => [{ id: `${id}-rim`, at: [c.width + 0.05, y, z], size: [0.5, d + 1.6, t + 1.6], color: METAL }, { id, at: [c.width + 0.35, y, z], size: [0.5, d - 1, t - 1], color: DARK }];
  const y = (v: number) => b[1] + v, z = (v: number) => b[2] + v;
  return [
    ...caseBasePrims(c), ...lid,
    { id: "lid-right", at: [c.width - WALL / 2, c.depth / 2, BASE_H + h / 2 - 2], size: [WALL, c.depth, h + 4], color: "#e9e7e2" },
    { id: "lid-front-low", at: [c.width / 2, WALL / 2, BASE_H - 2.5], size: [c.width, WALL, 5], color: "#e9e7e2" },
    ...front("port-usbc", b[0] + f.usbc.at[0], 9, z(f.usbc.at[2]), 3.4), ...front("port-hdmi-a", b[0] + 26, 7, z(2.9), 3), ...front("port-hdmi-b", b[0] + 39.5, 7, z(2.9), 3),
    ...side("port-eth", y(f.eth.at[1]), 16, z(f.eth.at[2]), 13), ...side("port-usb-a", y(29.1), 14.5, z(f.usb.at[2]), 15), ...side("port-usb-b", y(47), 14.5, z(f.usb.at[2]), 15)
  ];
}
/** 랜선의 끝(투명한 네모 커넥터). x의 - 쪽 끝이 단자로 들어간다 */
export function lanPlugPrims(): Prim[] {
  return [{ id: "lan-tip", at: [6, 0, 0], size: [14, 11.6, 8], color: "#dfe7ec" }, { id: "lan-boot", at: [17, 0, 0], size: [9, 9, 7], color: LAN_BLUE }];
}
/** 공유기: 납작한 상자와 안테나 둘, 앞쪽의 랜 구멍들 */
export function routerPrims(): Prim[] {
  return [{ id: "router", at: [30, 20, 8], size: [60, 40, 16], color: "#50555e" }, ...[14, 26, 38].map((x, i): Prim => ({ id: `router-port-${i}`, at: [x, -0.2, 8], size: [9, 0.6, 8], color: DARK })), ...[8, 52].map((x, i): Prim => ({ id: `router-ant-${i}`, at: [x, 37, 32], size: [4, 4, 34], color: "#3b3f46", shape: "cyl" }))];
}
const LAN_BLUE = "#2f6fb5";
/** 감아 놓은 랜선 */
const coil = (at: Vec, r: number, turns: number): Vec[] => Array.from({ length: turns * 12 + 1 }, (_, i) => { const a = (i / 12) * Math.PI * 2, k = r - (i / (turns * 12)) * 5; return [at[0] + Math.cos(a) * k, at[1] + Math.sin(a) * k * 0.8, at[2] + 2 + (i / (turns * 12)) * 5]; });

/** 전원 어댑터: 콘센트에 꽂는 몸통. 선과 USB-C 끝은 장면이 따로 그린다 */
export function adapterPrims(): Prim[] {
  return [{ id: "psu", at: [22, 20, 14], size: [44, 40, 28], color: WHITE }, { id: "psu-pin-a", at: [-4, 13, 14], size: [8, 3.6, 3.6], color: METAL }, { id: "psu-pin-b", at: [-4, 27, 14], size: [8, 3.6, 3.6], color: METAL }];
}
export const PLUG = { size: [12, 8.4, 5] as Vec };
export function plugPrims(): Prim[] {
  return [{ id: "plug-body", at: [6, 9, 2.5], size: [12, 10, 5], color: WHITE }, { id: "plug-tip", at: [6, 2, 2.5], size: [8.3, 4.5, 2.6], color: METAL }];
}
/** 카드 리더기: USB에 꽂는 막대. 한쪽 끝에 카드 구멍 */
export function readerPrims(): Prim[] {
  return [{ id: "reader", at: [24, 9, 4.5], size: [48, 18, 9], color: "#d8dadd" }, { id: "reader-usb", at: [-5, 9, 4.5], size: [12, 12, 4.5], color: METAL }, { id: "reader-slot", at: [47.6, 9, 4.5], size: [1, 12, 1.6], color: DARK }];
}

// ── 장면 ────────────────────────────────────────────────────────────────

export type ComputerView = "layout" | "card" | "seat" | "fan" | "lid" | "power";
/** 도형 장면이 보이는 것. 컴퓨터 조립 말고 빵판·케이블·코드·써 보기도 같은 도형 장면으로 그린다(build-guide/wire-stage.ts) */
export type StageView = ComputerView | "place" | "wire" | "plug" | "flash" | "probe" | "check" | "body" | "worn" | "tryout" | "print";
export type StageItem = { id: string; prims: Prim[]; /** 놓인 자리 */ at: Vec; /** 움직여 들어오는 것: 여기서 시작해 at으로 온다 */ from?: Vec; /** 흐리게 */ dim?: boolean; /** 작은 구멍들(빵판) */ dots?: Vec[] };
export type Stage = {
  view: StageView;
  ropes?: Rope[];
  /** 놓인 것이 모두 화면에 들어오게 거리를 맞춘다 */
  /** 이름표를 그림 양옆(또는 한쪽)으로 빼고 선으로 잇는다 */
  sideLabels?: boolean | "L" | "R";
  fit?: boolean;
  /** 완성품 형태의 좌표(앞이 +y인 거울 좌표)로 지은 장면. 그릴 때 한 번 뒤집어야 실물·뽑은 조각과 좌우가 같다 */
  form?: true;
  /** 화면에 꼭 담을 점들. 있으면 놓인 것 전부 대신 이 점들에 맞춰 가까이 본다(둘레는 잘려도 된다) */
  near?: Vec[];
  items: StageItem[];
  /** 빛나게 짚는 자리 (세계 좌표, 중심과 크기) */
  marks: Array<{ at: Vec; size: Vec }>;
  arrows: Array<{ from: Vec; to: Vec }>;
  labels: Array<{ at: Vec; text: string; /** tick: 줄 번호처럼 바탕 없는 작은 글자. pin: 핀·자리에 적힌 글자(자리를 옮기지 않고 늘 보인다) */ tone: "part" | "do" | "tick" | "pin"; /** pin: 이번에 찾을 글자 */ hot?: true; /** pin: 물건에 적힌 글자가 아니라 방향 이름이라, 짚는 곳을 덮으면 비켜난다 */ loose?: true }>;
  /** 카메라: 볼 곳, 그 둘레의 반지름, 보는 방향(카메라가 놓이는 쪽) */
  look: { center: Vec; radius: number; dir: Vec };
  /** 한 줄씩 넘기는 단계: 줄마다 다른 그림. null이면 이 장면 그대로 */
  lines?: Array<Stage | null>;
};
export type StageInput = {
  view: ComputerView;
  /** 이 단계 전에 끝난 일 */
  seated: boolean; closed: boolean; cardIn: boolean;
  /** 케이스 상자에 방열판과 고무 발이 함께 든다 */ kit?: boolean;
  hasCase: boolean; hasFan: boolean; hasReader: boolean; /** 랜선으로 잇는다 */ hasLan?: boolean;
  caseSize?: CaseSize;
  /** 이름표에 쓸 이름 */
  names: { board: string; case?: string; card?: string; adapter?: string; reader?: string; fan?: string; lan?: string };
};

const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
/** 방열판: 날이 선 은색 판 */
const heatsinkPrims = (): Prim[] => [{ id: "plate", at: [8.5, 6, 0.6], size: [17, 12, 1.2], color: METAL }, ...Array.from({ length: 6 }, (_, i): Prim => ({ id: `fin-${i}`, at: [1.5 + i * 2.8, 6, 2.6], size: [1, 12, 2.8], color: "#dfe3e6" }))];
/** 뒤집기: 긴 변을 축으로 돌려 밑면이 위로 오게 한다 (부품의 깊이 d, 높이 h 기준) */
export const flipPrims = (prims: Prim[], d: number, h: number): Prim[] => prims.map((p) => ({ ...p, at: [p.at[0], d - p.at[1], h - p.at[2]] as Vec }));
const flipPoint = (p: Vec, d: number, h: number): Vec => [p[0], d - p[1], h - p[2]];

/** 한 단계의 장면을 짓는다. 단계마다 놓이는 것·짚는 자리·보는 방향이 다르다 */
export function computerStage(input: StageInput): Stage {
  const c = input.caseSize ?? DEFAULT_CASE;
  const n = input.names;
  const f = PI5_FEATURES;
  const lidH = c.height - BASE_H;
  const seat = boardSeat(c);
  if (input.view === "layout") {
    // 세 줄로 놓는다(좁은 휴대폰 화면에도 다 들어오게): 뒷줄 케이스 바닥·뚜껑, 가운데 보드·어댑터, 앞줄 카드·리더기
    const items: StageItem[] = []; const labels: Stage["labels"] = [];
    const put = (id: string, prims: Prim[], at: Vec, w: number, d: number, h: number, text: string) => { items.push({ id, prims, at }); labels.push({ at: [at[0] + w / 2, at[1] - 9, 0], text, tone: "part" }); };
    // 손톱만 한 카드와 리더기는 알아볼 수 있게 키워 놓는다. 이름표는 물건 앞에 두어 물건을 덮지 않는다
    const grow = (prims: Prim[], k: number): Prim[] => prims.map((p) => ({ ...p, at: p.at.map((v) => v * k) as Vec, size: p.size.map((v) => v * k) as Vec }));
    const gap = 28, backY = PI5.depth + gap;
    put("board", boardPrims(), [0, 0, 0], PI5.width, PI5.depth, 18, n.board);
    if (input.hasCase) {
      put("case-base", caseBasePrims(c), [0, backY, 0], c.width, c.depth, 10, `${n.case ?? "케이스"} 바닥`);
      // 세 조각 케이스는 팬 틀과 뚜껑을 따로 놓는다
      if (input.kit && input.hasFan) {
        put("case-frame", caseFramePrims(c), [c.width + gap, backY, 0], c.width, c.depth, lidH, "팬 틀 (팬이 달린 조각)");
        put("case-top", caseTopPrims(c), [(c.width + gap) / 2, backY + c.depth + gap, 0], c.width, c.depth, 2, `${n.case ?? "케이스"} 뚜껑`);
      }
      // 뚜껑은 뒤집어 놓아 안쪽의 팬이 보이게 한다
      else put("case-lid", flipPrims(caseLidPrims(c, input.hasFan), c.depth, lidH), [c.width + gap, backY, 0], c.width, c.depth, lidH, input.hasFan ? `${n.case ?? "케이스"} 뚜껑 (안쪽에 팬)` : `${n.case ?? "케이스"} 뚜껑`);
    }
    put("card", grow(cardPrims(), 1.9), [14, -gap - CARD.depth * 1.9, 0], CARD.width * 1.9, CARD.depth * 1.9, 2, n.card ?? "microSD 카드");
    if (input.hasReader) put("reader", grow(readerPrims(), 1.2), [84, -gap - 22, 0], 58, 22, 9, n.reader ?? "카드 리더");
    if (input.kit) {
      // 케이스 상자의 작은 것들: 방열판(12×17×4mm)과 고무 발 네 개. 알아볼 수 있게 키워 놓는다
      items.push({ id: "heatsink", prims: grow(heatsinkPrims(), 1.5), at: [PI5.width + 14, 30, 0] }, { id: "feet", at: [PI5.width + 14, 4, 0], prims: [0, 1, 2, 3].map((i): Prim => ({ id: `foot-${i}`, at: [4 + (i % 2) * 12, 4 + Math.floor(i / 2) * 12, 1.5], size: [8, 8, 3], color: "#d8dadd", shape: "cyl" })) });
      labels.push({ at: [PI5.width + 24, -6, 0], text: "방열판·고무 발", tone: "part" });
    }
    put("adapter", adapterPrims(), [PI5.width + gap + 30, 8, 0], 44, 40, 28, n.adapter ?? "전원 어댑터");
    const ropes: Rope[] = [];
    if (input.hasLan) {
      // 랜선: 감아 놓은 선과 양 끝의 커넥터
      const mid: Vec = [PI5.width + gap + 84, -gap - 8, 0], tail: Vec = [mid[0] - 40, mid[1] - 12, 5];
      const pts = coil(mid, 22, 2);
      ropes.push({ id: "lan-cable", pts: [[tail[0] + 16, tail[1], 5], [mid[0] - 14, mid[1] - 18, 4], ...pts], color: LAN_BLUE, r: 1.8 });
      items.push({ id: "lan-plug", prims: lanPlugPrims(), at: tail });
      labels.push({ at: [mid[0], mid[1] - 27, 0], text: n.lan ?? "랜선", tone: "part" });
    }
    const w = input.hasCase ? c.width * 2 + gap : PI5.width + gap + 74, y0 = -gap - 40, y1 = input.hasCase ? backY + c.depth + (input.kit && input.hasFan ? gap + c.depth : 0) : PI5.depth;
    const whole: Stage = { view: "layout", fit: true, items, ...(ropes.length ? { ropes } : {}), marks: [], arrows: [], labels, look: { center: [w / 2, (y0 + y1) / 2, 6], radius: Math.hypot(w, y1 - y0) / 2 + 6, dir: [0, -0.55, 1] } };
    if (!input.kit || !input.hasCase || !input.hasFan) return whole;
    // 케이스를 떼는 줄: 끼워진 차례 그대로 위로 벌어진다. 방열판 줄: 작은 것들만 가까이
    const frameZ = BASE_H + 26, topZ = c.height - WALL + 58, side = -16;
    const apart: Stage = { view: "layout", fit: true, sideLabels: "R", items: [{ id: "case-base", prims: caseBasePrims(c), at: [0, 0, 0] }, { id: "case-frame", prims: caseFramePrims(c), at: [0, 0, frameZ], from: [0, 0, BASE_H] }, { id: "case-top", prims: caseTopPrims(c), at: [0, 0, topZ], from: [0, 0, c.height - WALL] }], marks: [],
      arrows: [{ from: [side, 0, c.height], to: [side, 0, topZ] }], labels: [{ at: [c.width, 4, topZ + 1], text: "① 뚜껑", tone: "do" }, { at: [c.width, 4, frameZ + lidH / 2], text: "② 팬 틀 (팬이 달린 조각)", tone: "do" }, { at: [c.width, 4, 3], text: "바닥", tone: "part" }], look: { center: [c.width / 2, c.depth / 2, topZ / 2], radius: 90, dir: [0.25, -1, 0.35] } };
    const small: Stage = { ...whole, labels: labels.filter((l) => l.text !== "방열판·고무 발").concat([{ at: [PI5.width + 26, 40, 5], text: "방열판", tone: "do" }, { at: [PI5.width + 24, 8, 3], text: "고무 발", tone: "do" }]).filter((l) => l.tone === "do" || l.text === n.board), marks: [], near: [[PI5.width - 34, -16, 0], [PI5.width + 52, 60, 8]] };
    return { ...whole, lines: [whole, apart, small] };
  }
  if (input.view === "card") {
    if (input.seated && input.hasCase) {
      // 케이스에 얹힌 보드의 밑면으로, 케이스 옆 홈을 지나 들어간다. 카드 쪽 끝에서 낮게 본다
      const b = seat;
      const slot = add(b, f.sd.at);
      const cardAt: Vec = [-1.5, slot[1] - CARD.depth / 2, slot[2] - 0.5];
      return {
        view: "card", items: [{ id: "case-base", prims: caseBasePrims(c), at: [0, 0, 0], dim: true }, { id: "board", prims: boardPrims(), at: b }, { id: "card", prims: cardPrims(), at: cardAt, from: [cardAt[0] - 24, cardAt[1], cardAt[2]] }],
        marks: [{ at: slot, size: add(f.sd.size, [1, 1, 1]) }], arrows: [{ from: [-24, slot[1] - 13, slot[2]], to: [-4, slot[1] - 13, slot[2]] }],
        // 이름표는 카드와 자리를 가리지 않게 위와 아래로 뺀다
        labels: [{ at: [slot[0] - 4, slot[1], slot[2] + 20], text: f.sd.label, tone: "do" }, { at: [-14, slot[1] - 20, slot[2] - 9], text: "금색 면이 위(보드 쪽)", tone: "do" }, { at: [slot[0] + 13, slot[1] - 8, slot[2] + 3], text: n.board, tone: "part" }],
        look: { center: [-4, slot[1] - 1, slot[2] + 2], radius: 30, dir: [-0.8, -0.75, 0.62] }
      };
    }
    // 보드를 뒤집어 밑면의 카드 자리를 본다
    const h = 18;
    const slot = flipPoint(f.sd.at, PI5.depth, h);
    const cardAt: Vec = [-2.5, slot[1] - CARD.depth / 2, slot[2] + 0.4];
    return {
      view: "card", items: [{ id: "board", prims: flipPrims(boardPrims(), PI5.depth, h), at: [0, 0, 0] }, { id: "card", prims: flipPrims(cardPrims(), CARD.depth, CARD.thickness), at: cardAt, from: [cardAt[0] - 30, cardAt[1], cardAt[2]] }],
      marks: [{ at: slot, size: add(f.sd.size, [1, 1, 1]) }], arrows: [{ from: [-28, slot[1], slot[2] + 8], to: [-4, slot[1], slot[2] + 8] }],
      labels: [{ at: [slot[0] + 4, slot[1], slot[2] + 16], text: f.sd.label, tone: "do" }, { at: [-22, slot[1] - 12, slot[2] + 10], text: "금색 면이 아래(보드 쪽)", tone: "do" }, { at: [60, 40, h + 10], text: `${n.board} (뒤집은 모습)`, tone: "part" }],
      look: { center: [14, slot[1], h - 4], radius: 46, dir: [-0.5, -0.8, 0.9] }
    };
  }
  if (input.view === "seat") {
    const up: Vec = [0, 0, 34];
    // 방열판 줄: 보드의 칩에 붙인다. 그 뒤로는 보드에 붙은 채 얹는다
    if (input.kit) {
      const { kit: _k, ...bare } = input, whole = computerStage(bare), hs = add(f.soc.at, [-8.5, -6, f.soc.size[2] / 2]), on = (at: Vec, from: Vec): StageItem => ({ id: "heatsink", prims: heatsinkPrims(), at: add(at, hs), from: add(from, hs) });
      const stick: Stage = { view: "seat", items: [{ id: "board", prims: boardPrims(), at: [0, 0, 0] }, on([0, 0, 0], [0, 0, 26])], marks: [{ at: f.soc.at, size: add(f.soc.size, [2, 2, 2]) }], arrows: [{ from: add(f.soc.at, [0, 0, 34]), to: add(f.soc.at, [0, 0, 12]) }], labels: [{ at: add(f.soc.at, [8, 0, 8]), text: "방열판", tone: "do" }, { at: add(f.soc.at, [-f.soc.size[0] / 2 - 0.5, -f.soc.size[1] / 2 - 0.5, 0]), text: "가장 큰 은색 칩", tone: "do" }, { at: [60, -8, 2], text: n.board, tone: "part" }], look: { center: [PI5.width / 2, PI5.depth / 2, 6], radius: 58, dir: [0.1, -0.8, 1] } };
      const laid = { ...whole, items: [...whole.items, on(seat, add(seat, up))] };
      return { ...laid, lines: [stick, laid, { ...laid, items: laid.items.map(({ from: _f, ...it }) => it), arrows: [] }] };
    }
    return {
      view: "seat", items: [{ id: "case-base", prims: caseBasePrims(c), at: [0, 0, 0] }, { id: "board", prims: boardPrims(), at: seat, from: add(seat, up) }],
      // 구멍에 맞출 단자를 모두 짚는다: 앞쪽의 전원·화면 단자와 옆쪽의 USB·랜 단자
      marks: boardPrims().filter((p) => ["usbc", "hdmi-a", "hdmi-b", "usb-a", "usb-b", "eth"].includes(p.id)).map((p) => ({ at: add(seat, p.at), size: add(p.size, [1.5, 1.5, 1.5]) })),
      arrows: [{ from: [c.width / 2, c.depth / 2, 46], to: [c.width / 2, c.depth / 2, 22] }],
      labels: [{ at: add(seat, [f.usb.at[0], 30, 18]), text: "USB·랜 단자가 이쪽 끝으로", tone: "do" }, { at: add(seat, [f.usbc.at[0], -1, 3]), text: f.usbc.label, tone: "do" }, { at: add(seat, [33, -1, 3]), text: "화면 단자", tone: "do" }, { at: [8, c.depth, BASE_H], text: `${n.case ?? "케이스"} 바닥`, tone: "part" }],
      look: { center: [c.width / 2, c.depth / 2, 14], radius: 74, dir: [0.35, -1, 0.85] }
    };
  }
  if (input.view === "fan") {
    // 보드는 얹혀 있고, 뚜껑은 안쪽(팬)이 보이게 뒤집혀 뒤에 놓여 있다. 팬에서 나온 선의 흰 커넥터를 FAN 단자에 꽂는다
    const b = input.hasCase ? seat : ([0, 0, 0] as Vec);
    const fanAt = add(b, f.fan.at);
    const lidAt: Vec = [0, c.depth + 14, 0];
    const plugAt: Vec = [fanAt[0] - 3, fanAt[1] - 2, fanAt[2] + 1.8];
    // 빼 둔 덮개: 책상 위, 케이스 옆
    const capAt: Vec = input.hasCase ? [c.width + 12, c.depth + 4, 0] : add(fanAt, [16, 10, -fanAt[2]]);
    const reach = lidAt[1] + c.depth / 2 - (plugAt[1] + 4);
    const plug: Prim[] = [{ id: "fan-plug", at: [3, 2, 1.2], size: [6, 4, 2.4], color: WHITE }, { id: "fan-wire-a", at: [2.2, 4 + reach / 2, 2], size: [1, reach, 1], color: "#d94a3d" }, { id: "fan-wire-b", at: [3.8, 4 + reach / 2, 2], size: [1, reach, 1], color: "#2a2c30" },
      // 선은 팬의 옆면에서 나온다
      ...(input.hasCase ? [0, 1].map((i): Prim => { const x0 = 2.2 + i * 1.6, x1 = c.width / 2 - 6 + FAN.size / 2 - plugAt[0], y = 4 + reach - i * 1.6; return { id: `fan-lead-${i}`, at: [(x0 + x1) / 2, y, 2], size: [Math.abs(x0 - x1), 1, 1], color: i ? "#2a2c30" : "#d94a3d" }; }) : [])];
    const close: Stage = {
      view: "fan", items: [
        ...(input.hasCase ? [{ id: "case-base", prims: caseBasePrims(c), at: [0, 0, 0] as Vec }] : []), { id: "board", prims: boardPrims(), at: b },
        ...(input.hasCase ? [{ id: input.kit ? "case-frame" : "case-lid", prims: flipPrims(input.kit ? caseFramePrims(c) : caseLidPrims(c, true), c.depth, lidH), at: lidAt }] : [{ id: "fan-only", prims: [{ id: "fan-frame", at: [15, 15, 3.5] as Vec, size: [30, 30, 7] as Vec, color: "#2c2e33" }], at: add(b, [28, 70, 0]) }]),
        // 단자를 덮고 있던 작은 보호 덮개: 빼서 옆에 둔 모습
        { id: "fan-cap", prims: [{ id: "cap", at: [3, 2, 1.2], size: [6, 4, 2.4], color: "#2c2e33" }], at: capAt },
        { id: "fan-plug", prims: plug, at: plugAt, from: add(plugAt, [0, 0, 14]) }
      ],
      marks: [{ at: fanAt, size: add(f.fan.size, [2, 2, 2]) }], arrows: [{ from: add(fanAt, [0, -3, 26]), to: add(fanAt, [0, -3, 9]) }],
      labels: [{ at: add(fanAt, [0, -2, 0]), text: f.fan.label, tone: "do" }, { at: add(fanAt, [0, 4, 6]), text: "팬 선의 흰 커넥터", tone: "do" }, { at: add(capAt, [3, -6, 0]), text: "빼 둔 보호 덮개", tone: "part" }, ...(input.hasCase ? [{ at: [c.width / 2 - 20, lidAt[1] + c.depth, lidH] as Vec, text: input.kit ? "뒤집어 내려놓은 팬 틀" : "뒤집어 내려놓은 뚜껑", tone: "part" as const }, { at: [10, 0, BASE_H] as Vec, text: n.case ? "케이스 바닥" : n.board, tone: "part" as const }] : [])],
      // 단자 둘레와 선이 나온 팬까지 함께 본다: 너무 가까우면 무엇이 무엇인지 알 수 없다
      near: input.hasCase ? [[c.width / 2 - 26, fanAt[1] - 26, 0], [c.width + 20, fanAt[1] - 26, 0], [c.width / 2 - 26, lidAt[1] + c.depth * 0.78, lidH], [c.width + 20, lidAt[1] + c.depth * 0.78, 0]] : [add(fanAt, [-34, -30, -4]), add(fanAt, [30, 40, 20])],
      look: { center: [c.width / 2 + 4, c.depth * 0.95, 6], radius: 92, dir: [0.35, -1, 1.1] }
    };
    // 먼저 보드 전체에서 그 자리를 찾는다: 크게만 보이면 보드의 어디인지 알 수 없다
    const whole: Stage = {
      view: "fan", items: [...close.items.filter((it) => it.id === "case-base" || it.id === "board"), { id: "fan-cap-on", prims: [{ id: "cap", at: [0, 0, 0], size: [6.4, 4, 1.4], color: "#2c2e33" }], at: add(fanAt, [0, 0, 2.2]) }],
      marks: [{ at: fanAt, size: add(f.fan.size, [4, 4, 4]) }], arrows: [{ from: add(fanAt, [0, 0, 30]), to: add(fanAt, [0, 0, 9]) }],
      labels: [{ at: add(fanAt, [0, 6, 34]), text: f.fan.label, tone: "do" }, { at: add(b, [f.gpio.at[0], 74, 6]), text: "핀이 두 줄로 선 곳", tone: "part" }, { at: add(b, [f.usb.at[0] + 12, 24, 34]), text: "USB 단자", tone: "part" }],
      look: { center: add(b, [PI5.width / 2, PI5.depth / 2, 8]), radius: 66, dir: [0.15, -0.75, 1] }
    };
    // 다 꽂은 뒤: 팬 틀은 바닥 뒤에 내려놓은 채로 둔다
    const rest: Stage = { view: "fan", items: close.items.map(({ from: _f, ...it }) => it), marks: [], arrows: [], labels: close.labels.filter((l) => /내려놓은|바닥/.test(l.text)), look: { ...close.look, dir: [0.25, -1, 0.9] } };
    return { ...close, lines: [whole, close, ...(input.kit && input.hasCase ? [rest] : [])] };
  }
  if (input.view === "lid") {
    const lidAt: Vec = [0, 0, BASE_H], up: Vec = [0, 0, 36];
    if (input.kit && input.hasFan) {
      // 세 조각 케이스: 팬 틀을 먼저 끼우고, 그 위에 뚜껑을 덮는다
      const topAt: Vec = [0, 0, c.height - WALL], under: StageItem[] = [{ id: "case-base", prims: caseBasePrims(c), at: [0, 0, 0] }, { id: "board", prims: boardPrims(), at: seat }];
      const down = (z: number): Stage["arrows"] => [[6, 6], [c.width - 6, 6]].map(([x, y]) => ({ from: [x, y - 4, z + 26] as Vec, to: [x, y - 4, z + 6] as Vec }));
      const look: Stage["look"] = { center: [c.width / 2, c.depth / 2, 28], radius: 84, dir: [-0.45, -1, 0.85] };
      const order = (first: boolean): Stage["labels"] => [{ at: [c.width / 2, c.depth / 2, c.height + (first ? 26 : 32)], text: first ? "① 팬 틀 먼저" : "② 뚜껑", tone: "do" }, ...(first ? [] : [{ at: [c.width + 6, 0, BASE_H + 8] as Vec, text: "끼운 팬 틀", tone: "part" as const }]), { at: [4, -8, 0], text: `${n.case ?? "케이스"} 바닥`, tone: "part" }];
      const frame: Stage = { view: "lid", items: [...under, { id: "case-frame", prims: caseFramePrims(c), at: lidAt, from: add(lidAt, up) }], marks: [], arrows: down(c.height), labels: order(true), look };
      const top: Stage = { view: "lid", items: [...under, { id: "case-frame", prims: caseFramePrims(c), at: lidAt }, { id: "case-top", prims: caseTopPrims(c), at: topAt, from: add(topAt, up) }], marks: [], arrows: down(c.height), labels: order(false), look };
      return { ...frame, lines: [frame, top] };
    }
    const corners: Vec[] = [[6, 6, 0], [c.width - 6, 6, 0], [6, c.depth - 6, 0], [c.width - 6, c.depth - 6, 0]];
    return {
      view: "lid", items: [{ id: "case-base", prims: caseBasePrims(c), at: [0, 0, 0] }, { id: "board", prims: boardPrims(), at: seat }, { id: "case-lid", prims: caseLidPrims(c, input.hasFan), at: lidAt, from: add(lidAt, up) }],
      marks: [], arrows: corners.slice(0, 2).map((p) => ({ from: add(p, [0, -4, c.height + 26]), to: add(p, [0, -4, c.height + 6]) })),
      labels: [{ at: [c.width / 2, c.depth / 2, c.height + 22], text: `${n.case ?? "케이스"} 뚜껑`, tone: "part" }, { at: [c.width / 2 - 6, c.depth / 2 + 16, c.height + 8], text: "바람 구멍", tone: "do" }],
      look: { center: [c.width / 2, c.depth / 2, 24], radius: 80, dir: [-0.45, -1, 0.75] }
    };
  }
  // power: 닫힌 케이스(케이스가 없으면 보드)의 전원 단자에 어댑터 선을, 랜선 설계면 랜 단자에 랜선을 꽂는다
  const b = input.hasCase ? seat : ([0, 0, 0] as Vec);
  const port = add(b, f.usbc.at);
  const plugAt: Vec = [port[0] - 6, (input.hasCase ? 0 : port[1] - 4) - 13, port[2] - 2.5];
  const psuAt: Vec = [port[0] - 62, -78, 0];
  const plugEnd: Vec = [plugAt[0] + 6, plugAt[1] + 2, port[2]];
  const eth = add(b, f.eth.at), ethX = input.hasCase ? c.width : b[0] + f.eth.at[0] + f.eth.size[0] / 2;
  const lanAt: Vec = [ethX - 1, eth[1], eth[2]], routerAt: Vec = [ethX + 34, c.depth + 26, 0];
  const lan = !!input.hasLan;
  const ropes: Rope[] = [{ id: "usbc-cable", pts: [plugEnd, [plugEnd[0], plugEnd[1] - 16, 4], [psuAt[0] + 70, psuAt[1] + 26, 2], [psuAt[0] + 44, psuAt[1] + 20, 10]], color: "#d5d6d2", r: 1.6 }];
  if (lan) ropes.push({ id: "lan-cable", pts: [[lanAt[0] + 20, lanAt[1], lanAt[2]], [lanAt[0] + 38, lanAt[1] + 2, 6], [routerAt[0] + 30, routerAt[1] - 34, 3], [routerAt[0] + 26, routerAt[1] - 6, 8]], color: LAN_BLUE, r: 1.9 });
  return {
    view: "power", fit: true, ropes, items: [
      ...(input.hasCase ? [{ id: "case", prims: closedCasePrims(c, input.hasFan), at: [0, 0, 0] as Vec }] : [{ id: "board", prims: boardPrims(), at: b }]),
      { id: "plug", prims: plugPrims().map((p) => ({ ...p, at: [p.at[0], p.id === "plug-tip" ? 14 : 7, p.at[2]] as Vec })), at: plugAt, from: add(plugAt, [0, -14, 0]) }, { id: "adapter", prims: adapterPrims(), at: psuAt },
      ...(lan ? [{ id: "lan-plug", prims: lanPlugPrims(), at: lanAt, from: add(lanAt, [16, 0, 0]) }, { id: "router", prims: routerPrims(), at: routerAt }] : [])
    ],
    marks: [{ at: [port[0], input.hasCase ? 0 : port[1], port[2]], size: [12, input.hasCase ? 3 : 9, 7] }, ...(lan ? [{ at: [ethX, eth[1], eth[2]] as Vec, size: [3, 19, 16] as Vec }] : [])],
    arrows: [{ from: [port[0], plugAt[1] - 10, port[2] + 12], to: [port[0], plugAt[1] + 8, port[2] + 12] }, ...(lan ? [{ from: [ethX + 32, eth[1], eth[2] + 15] as Vec, to: [ethX + 10, eth[1], eth[2] + 15] as Vec }] : [])],
    labels: [
      { at: [port[0], -4, port[2] - 4], text: f.usbc.label, tone: "do" }, ...(lan ? [{ at: [ethX + 6, eth[1] - 4, eth[2] + 24] as Vec, text: f.eth.label, tone: "do" as const }, { at: [ethX + 44, eth[1] - 8, 0] as Vec, text: n.lan ?? "랜선", tone: "part" as const }, { at: add(routerAt, [30, 20, 30]), text: "공유기", tone: "part" as const }] : []),
      { at: add(psuAt, [22, 20, 38]), text: n.adapter ?? "전원 어댑터", tone: "part" }
    ],
    look: { center: [c.width / 2, c.depth / 2 - 20, 12], radius: 110, dir: [0.62, -1, 0.75] }
  };
}
