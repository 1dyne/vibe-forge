import type { AssemblyGuide, BuildBlueprint, CircuitComponent, CircuitNet, LocalProject } from "../project-types";
import { guideToKit } from "../bench/from-guide";
import type { BenchKit } from "../bench/types";
import { classify, normalize } from "./classify";

// 첫 설계도: 만들고 싶은 것을 한 줄 적으면 "무엇을 알아채고(센서) → 어떻게 알려 주는지(반응)"를 골라
// 회로와 조립 순서를 그 자리에서 조합한다. AI를 부르지 않아 비용이 없고 로그인도 필요 없다.
// 대장간이 프로젝트에 저장하는 것과 같은 형식이라 같은 3D 작업대·회로도·핀 검사를 그대로 쓴다.
// 여기서 하지 않는 것: 물건에 맞춘 모양·크기, 코드, 부품 가격. 그건 대장간 안에서 AI와 같이 정한다.
// 모든 조합은 tests/quick-design.test.ts가 회로 검사(evaluateRules)에 돌려 막히는 것이 없는지 본다.

export const SENSES = {
  soil: { label: "흙이 마른 것", when: "흙이 마르면", words: ["화분", "식물", "흙", "물 줄", "물 주", "물주", "텃밭", "꽃", "선인장", "다육"] },
  weight: { label: "무게", when: "무게가 달라지면", words: ["사료", "밥", "재고", "무게", "얼마나 남", "남았는지", "쌀", "휴지", "물 마시", "물을 마시", "물마시", "텀블러", "컵", "물병"] },
  door: { label: "열고 닫는 것", when: "문이 열리면", words: ["문", "현관", "창문", "서랍", "냉장고", "우편함", "뚜껑", "택배", "우편", "잠갔", "잠궜", "약통", "약 먹", "약을", "상자", "금고", "열리", "열렸"] },
  near: { label: "가까이 온 것", when: "누가 가까이 오면", words: ["다가오", "가까이", "지나가", "앞에", "거리", "주차", "고양이", "강아지", "들어오", "손님", "도둑", "부딪", "인사", "로봇"] },
  press: { label: "누르거나 앉은 것", when: "눌리면", words: ["앉", "의자", "허리", "자세", "방석", "침대", "누우", "눕", "밟", "베개", "올려놓", "올려두", "폰을", "스트레칭"] },
  air: { label: "온도와 습도", when: "덥거나 습해지면", words: ["온도", "습도", "더워", "더우", "추워", "추우", "건조", "습하", "습해", "곰팡이", "가습", "날씨", "빨래"] },
  move: { label: "움직이거나 기울어진 것", when: "움직이면", words: ["흔들", "기울", "넘어지", "움직이", "들면", "자전거", "춤", "뒤집", "던지", "손목", "걸음", "운동", "동작"] },
  dark: { label: "어두워진 것", when: "어두워지면", words: ["어두", "밤에", "밤마다", "무드등", "수면등", "해가", "햇빛", "조명"] },
  button: { label: "버튼을 누른 것", when: "버튼을 누르면", words: ["버튼", "누르면", "스위치", "불 끄", "불 켜", "타이머", "공부", "집중", "시간", "게임", "점수", "세는", "세기", "호출"] }
} as const;
export const ACTS = {
  light: { label: "불빛", does: "불이 켜지는", works: "불이 켜져요", words: ["불빛", "빛나", "켜지", "반짝", "led", "조명", "무드등", "수면등"] },
  sound: { label: "소리", does: "소리로 알려 주는", works: "소리가 나요", words: ["소리", "울리", "삑", "알람", "경보", "벨", "시끄"] },
  screen: { label: "작은 화면", does: "화면에 보여 주는", works: "화면에 보여 줘요", words: ["화면", "표정", "숫자", "얼마나", "몇", "기록", "글자", "보여", "재고", "온도", "습도", "타이머", "점수"] },
  motion: { label: "움직임", does: "몸을 움직이는", works: "움직여요", words: ["움직여", "움직이는", "춤", "로봇", "돌아가", "흔들어", "손 흔", "팔", "불 끄", "불 켜", "열어 주", "열어주", "밀어", "자동으로"] }
} as const;
export type SenseId = keyof typeof SENSES;
export type ActId = keyof typeof ACTS;
export type QuickDesign = { sense: SenseId; act: ActId; title: string; blueprint: BuildBlueprint; guide: AssemblyGuide; kit: BenchKit; shopping: string[]; notes: string[] };
/** ask: 무엇을 알아챌지 글만으로는 모르겠을 때. 넘겨짚지 않고 사람에게 고르게 한다 */
export type QuickAnswer = { kind: "design"; sense: SenseId; act: ActId; beyond: string | null } | { kind: "ask"; act: ActId; beyond: string | null } | { kind: "software" } | { kind: "unsafe" };

// 이 조합으로는 그리지 못하는 것. 되는 척하지 않고 화면에 그렇다고 적는다
const BEYOND: Array<{ label: string; words: string[] }> = [
  { label: "휴대폰 알림", words: ["폰으로", "휴대폰", "핸드폰", "카톡", "문자로", "앱으로"] },
  { label: "말하고 듣기", words: ["말하는", "대화하", "말을 걸", "음성", "목소리", "통역"] },
  { label: "멀리 있는 것끼리 통신", words: ["무전기", "통신", "멀리"] },
  { label: "카메라로 알아보기", words: ["카메라", "사진", "얼굴", "알아보"] },
  { label: "날거나 굴러가기", words: ["드론", "날아", "자동차", "따라다니", "바퀴"] },
  { label: "몸에 차는 작은 크기", words: ["손목", "시계", "워치", "웨어러블", "목걸이", "반지"] }
];

const best = <K extends string>(table: Record<K, { words: readonly string[] }>, text: string): K | null => {
  let hit: K | null = null, top = 0;
  for (const id of Object.keys(table) as K[]) {
    // 긴 말이 맞을수록 뜻이 분명하다("물 마시" > "문")
    const n = table[id].words.reduce((s, w) => s + (text.includes(w) ? w.length : 0), 0);
    if (n > top) { top = n; hit = id; }
  }
  return hit;
};

export function readIdea(idea: string): QuickAnswer {
  const { kind, safety } = classify(idea);
  if (!safety.ok) return { kind: "unsafe" };
  // '방문', '질문', '때문'의 '문'은 여닫는 문이 아니다
  const text = normalize(idea).replace(/질문|때문|방문자|전문|주문|문제|문자|문서|문장|문구/g, " ");
  const sense = best(SENSES, text), act = best(ACTS, text) ?? "light";
  const beyond = BEYOND.find((b) => b.words.some((w) => text.includes(w)))?.label ?? null;
  if (sense) return { kind: "design", sense, act, beyond };
  return kind === "software" ? { kind: "software" } : { kind: "ask", act, beyond };
}

type GuidePart = AssemblyGuide["parts"][number];
type Wire = AssemblyGuide["steps"][number]["wires"][number];
type Block = { components: CircuitComponent[]; parts: GuidePart[]; buy: string[]; power?: string[]; ground: string[]; signals: Array<{ name: string; members: string[] }>; title: string; action: string; check: string; note?: string };

const pinRow = (names: string[], x: number, y: number, step = 2.54) => names.map((name, i) => ({ name, x: x + i * step, y }));
const comp = (ref: string, type: CircuitComponent["type"], valueOrModel: string, reason: string, catalogId?: string): CircuitComponent => ({ ref, type, valueOrModel, reason, ...(catalogId ? { catalogId } : {}) });

// 센서는 브레드보드 가운데(가로 58~108mm), 반응 부품은 오른쪽(110~160mm)에 놓는다.
const SENSE_BLOCK: Record<SenseId, Block> = {
  soil: {
    components: [comp("S1", "sensor", "흙 습도 센서", "흙이 말랐는지 재요")],
    parts: [{ ref: "S1", label: "흙 습도 센서", x: 62, y: 6, width: 24, height: 16, color: "#2e786b", pins: pinRow(["VCC", "GND", "AOUT"], 7, 14) }],
    buy: ["흙 습도 센서"], power: ["S1.VCC"], ground: ["S1.GND"], signals: [{ name: "흙 습도", members: ["U1.A0", "S1.AOUT"] }],
    title: "흙 습도 센서 잇기", action: "**흙 습도 센서**의 선 세 가닥을 전원, GND, A0에 이어요.", check: "센서 끝이 흙에 닿고, 전자부품 쪽은 젖지 않는다"
  },
  weight: {
    components: [comp("S1", "sensor", "5kg 로드셀", "올려놓은 것의 무게를 재요", "loadcell-bar-5kg"), comp("S2", "sensor", "HX711", "아주 작은 무게 신호를 키워 숫자로 바꿔요", "hx711-module")],
    parts: [{ ref: "S2", label: "HX711", x: 64, y: 4, width: 34, height: 20, catalogId: "hx711-module" }, { ref: "S1", label: "로드셀", x: 58, y: 40, width: 80, height: 12.7, catalogId: "loadcell-bar-5kg", pins: pinRow(["RED", "BLK", "WHT", "GRN"], 2, 6, 2.6) }],
    buy: ["5kg 로드셀(무게 센서)", "HX711 모듈"], power: ["S2.VCC"], ground: ["S2.GND"],
    signals: [{ name: "로드셀 빨강", members: ["S2.E+", "S1.RED"] }, { name: "로드셀 검정", members: ["S2.E-", "S1.BLK"] }, { name: "로드셀 흰색", members: ["S2.A-", "S1.WHT"] }, { name: "로드셀 초록", members: ["S2.A+", "S1.GRN"] }, { name: "무게 데이터", members: ["U1.4", "S2.DT"] }, { name: "무게 클럭", members: ["U1.5", "S2.SCK"] }],
    title: "무게 센서 잇기", action: "**로드셀**의 네 색 선을 **HX711**에 잇고, HX711을 보드에 이어요.", check: "로드셀을 살짝 누르면 휘는 쪽이 비어 있다"
  },
  door: {
    components: [comp("S1", "sensor", "자석 문 센서", "자석이 떨어지면 열린 것으로 알아채요")],
    parts: [{ ref: "S1", label: "자석 문 센서", x: 64, y: 8, width: 28, height: 10, color: "#e9e6de", pins: pinRow(["1", "2"], 11, 8, 5.08) }],
    buy: ["자석 문 센서(자석과 한 쌍)"], ground: ["S1.2"], signals: [{ name: "문", members: ["U1.2", "S1.1"] }],
    title: "문 센서 잇기", action: "**자석 문 센서**의 선 두 가닥을 2번 핀과 GND에 이어요. 자석은 문에 붙여요.", check: "문을 닫았을 때 자석과 센서가 마주 본다"
  },
  near: {
    components: [comp("S1", "sensor", "HC-SR04", "앞에 있는 것까지의 거리를 재요", "hc-sr04")],
    parts: [{ ref: "S1", label: "거리 센서", x: 60, y: 4, width: 45, height: 20, catalogId: "hc-sr04", pins: pinRow(["VCC", "Trig", "Echo", "GND"], 18.7, 18) }],
    buy: ["HC-SR04 거리 센서"], power: ["S1.VCC"], ground: ["S1.GND"], signals: [{ name: "거리 재기 시작", members: ["U1.4", "S1.Trig"] }, { name: "거리 답", members: ["U1.5", "S1.Echo"] }],
    title: "거리 센서 잇기", action: "**거리 센서**의 다리 네 개를 전원, 4번, 5번, GND에 이어요.", check: "동그란 두 눈이 재고 싶은 쪽을 본다"
  },
  press: {
    components: [comp("S1", "sensor", "FSR 402", "눌리는 힘을 재요", "fsr-402"), comp("R1", "passive", "저항 10kΩ", "센서 값을 읽을 수 있는 전압으로 바꿔요", "resistor")],
    parts: [{ ref: "S1", label: "압력 센서", x: 64, y: 5, width: 18.3, height: 18.3, catalogId: "fsr-402", pins: pinRow(["1", "2"], 7.9, 17) }, { ref: "R1", label: "저항 10kΩ", x: 88, y: 26, width: 15.6, height: 3, catalogId: "resistor" }],
    buy: ["FSR 402 압력 센서", "저항 10kΩ"], power: ["S1.1"], ground: ["R1.2"], signals: [{ name: "누르는 힘", members: ["U1.A0", "S1.2", "R1.1"] }],
    title: "압력 센서 잇기", action: "**압력 센서** 한쪽은 전원에, 다른 쪽은 A0와 **저항**에 이어요.", check: "저항의 나머지 다리가 GND에 있다"
  },
  air: {
    components: [comp("S1", "sensor", "AHT20", "온도와 습도를 재요", "aht20-module")],
    parts: [{ ref: "S1", label: "온습도 센서", x: 66, y: 6, width: 20, height: 16, catalogId: "aht20-module", pins: pinRow(["VIN", "GND", "SCL", "SDA"], 6, 14) }],
    buy: ["AHT20 온습도 센서 모듈"], power: ["S1.VIN"], ground: ["S1.GND"], signals: [{ name: "SDA", members: ["U1.A4", "S1.SDA"] }, { name: "SCL", members: ["U1.A5", "S1.SCL"] }],
    title: "온습도 센서 잇기", action: "**온습도 센서**의 다리 네 개를 전원, GND, A4, A5에 이어요.", check: "센서가 보드의 열이 닿지 않게 떨어져 있다"
  },
  move: {
    components: [comp("S1", "sensor", "MPU-6050", "기울기와 움직임을 재요", "mpu6050-gy521")],
    parts: [{ ref: "S1", label: "움직임 센서", x: 66, y: 6, width: 21, height: 16, catalogId: "mpu6050-gy521", pins: pinRow(["VCC", "GND", "SCL", "SDA"], 3, 14) }],
    buy: ["MPU-6050 움직임 센서(GY-521)"], power: ["S1.VCC"], ground: ["S1.GND"], signals: [{ name: "SDA", members: ["U1.A4", "S1.SDA"] }, { name: "SCL", members: ["U1.A5", "S1.SCL"] }],
    title: "움직임 센서 잇기", action: "**움직임 센서**의 다리 네 개를 전원, GND, A4, A5에 이어요.", check: "센서가 물건에 단단히 붙어 같이 움직인다"
  },
  dark: {
    components: [comp("S1", "sensor", "조도 센서(CdS)", "주변이 어두워진 것을 알아채요"), comp("R1", "passive", "저항 10kΩ", "센서 값을 읽을 수 있는 전압으로 바꿔요", "resistor")],
    parts: [{ ref: "S1", label: "조도 센서", x: 68, y: 8, width: 12, height: 9, color: "#c8793e", pins: pinRow(["1", "2"], 3.4, 7, 5.08) }, { ref: "R1", label: "저항 10kΩ", x: 88, y: 26, width: 15.6, height: 3, catalogId: "resistor" }],
    buy: ["조도 센서(CdS)", "저항 10kΩ"], power: ["S1.1"], ground: ["R1.2"], signals: [{ name: "밝기", members: ["U1.A0", "S1.2", "R1.1"] }],
    title: "조도 센서 잇기", action: "**조도 센서** 한쪽은 전원에, 다른 쪽은 A0와 **저항**에 이어요.", check: "저항의 나머지 다리가 GND에 있다"
  },
  button: {
    components: [comp("S1", "input", "버튼", "누르면 알아채요", "tact-switch-12mm")],
    parts: [{ ref: "S1", label: "버튼", x: 66, y: 8, width: 17.8, height: 12, catalogId: "tact-switch-12mm" }],
    buy: ["12mm 버튼"], ground: ["S1.2.l"], signals: [{ name: "버튼", members: ["U1.2", "S1.1.l"] }],
    title: "버튼 달기", action: "**버튼**을 꽂고 한쪽은 2번 핀, 다른 쪽은 GND에 이어요.", check: "버튼이 딸깍 눌린다"
  }
};

const ACT_BLOCK: Record<ActId, Block> = {
  light: {
    components: [comp("R2", "passive", "저항 220Ω", "불빛에 흐르는 전류를 줄여요", "resistor"), comp("D1", "indicator", "LED", "불빛으로 알려요", "led-5mm")],
    parts: [{ ref: "R2", label: "저항 220Ω", x: 112, y: 10, width: 15.6, height: 3, catalogId: "resistor" }, { ref: "D1", label: "LED", x: 136, y: 4, width: 10, height: 12, catalogId: "led-5mm" }],
    buy: ["LED 1개", "저항 220Ω"], ground: ["D1.C"], signals: [{ name: "불빛", members: ["U1.3", "R2.1"] }, { name: "불빛(저항 뒤)", members: ["R2.2", "D1.A"] }],
    title: "불빛 달기", action: "3번 핀에서 **저항**, 저항에서 **LED**의 긴 다리로 이어요.", check: "LED의 긴 다리가 저항 쪽이다"
  },
  sound: {
    components: [comp("BZ1", "audio", "능동 부저", "소리로 알려요", "active-buzzer")],
    parts: [{ ref: "BZ1", label: "부저", x: 124, y: 4, width: 17, height: 20, catalogId: "active-buzzer" }],
    buy: ["능동 부저(5V)"], ground: ["BZ1.1"], signals: [{ name: "소리", members: ["U1.8", "BZ1.2"] }],
    title: "부저 달기", action: "**부저**의 + 다리를 8번 핀에, 다른 다리를 GND에 이어요.", check: "부저의 +가 8번 핀 쪽이다", note: "부저마다 쓰는 전류가 달라요. 보드 핀에 바로 이어도 되는지 살 때 확인해요."
  },
  screen: {
    components: [comp("DS1", "display", "OLED 0.96인치", "글자와 그림으로 보여 줘요", "ssd1306-oled-128x64")],
    parts: [{ ref: "DS1", label: "작은 화면", x: 114, y: 4, width: 39, height: 30, catalogId: "ssd1306-oled-128x64" }],
    buy: ["0.96인치 OLED 화면"], power: ["DS1.VIN"], ground: ["DS1.GND"], signals: [{ name: "SDA", members: ["U1.A4", "DS1.DATA"] }, { name: "SCL", members: ["U1.A5", "DS1.CLK"] }],
    title: "화면 달기", action: "**화면**의 전원, GND, 데이터, 클럭을 보드의 전원, GND, A4, A5에 이어요.", check: "화면의 핀 이름을 하나씩 맞춰 봤다"
  },
  motion: {
    components: [comp("M1", "actuator", "SG90 서보모터", "팔처럼 움직여요", "sg90-servo")],
    parts: [{ ref: "M1", label: "서보모터", x: 112, y: 3, width: 45, height: 31.6, catalogId: "sg90-servo" }],
    buy: ["SG90 서보모터", "모터용 5V 전원"], ground: ["M1.GND"], signals: [{ name: "움직임", members: ["U1.9", "M1.PWM"] }],
    title: "모터 달기", action: "**서보모터**의 신호선은 9번 핀에 이어요. 빨간 선은 보드가 아니라 **모터용 5V 전원**에 따로 이어요.", check: "모터 전원의 −와 보드 GND가 이어져 있다", note: "모터는 순간적으로 전기를 많이 써서 5V 전원을 따로 써요. 3D 그림에는 그 전원이 아직 없어요."
  }
};

const SIGNAL = ["#2e7bd6", "#e0a43a", "#3fa37a", "#9b59b6", "#16a2b8", "#c0712f"];
/** 이 조합에서 두 블록이 같은 I2C 줄을 쓰면 한 줄로 합친다 */
function mergeNets(nets: CircuitNet[]): CircuitNet[] {
  const by = new Map<string, CircuitNet>();
  for (const n of nets) { const had = by.get(n.name); if (had) had.members = [...new Set([...had.members, ...n.members])]; else by.set(n.name, { ...n, members: [...n.members] }); }
  return [...by.values()];
}

export function quickDesign(sense: SenseId, act: ActId): QuickDesign {
  const s = SENSE_BLOCK[sense], a = ACT_BLOCK[act];
  const nets = mergeNets([
    { name: "5V", kind: "power", members: ["U1.5V", ...(s.power ?? []), ...(a.power ?? [])] },
    { name: "GND", kind: "ground", members: ["U1.GND.2", ...s.ground, ...a.ground] },
    ...(act === "motion" ? [{ name: "모터 5V", kind: "power" as const, members: ["PS1.+", "M1.V+"] }, { name: "GND", kind: "ground" as const, members: ["PS1.-"] }] : []),
    ...[...s.signals, ...a.signals].map((n) => ({ ...n, kind: "signal" as const }))
  ]).filter((n) => n.members.length > 1);
  const line = `${SENSES[sense].when} ${ACTS[act].does} 물건`;
  const blueprint: BuildBlueprint = {
    title: line, board: "Arduino Nano", supplyVoltage: 5,
    components: [comp("U1", "controller", "Arduino Nano", "센서를 읽고 무엇을 할지 정하는 두뇌예요", "arduino-nano"), ...s.components, ...a.components, ...(act === "motion" ? [comp("PS1", "power", "모터용 5V 전원", "모터에 따로 전기를 줘요")] : [])],
    nets, enclosure: { widthMm: 0, depthMm: 0, heightMm: 0, wallMm: 0 },
    firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] }, assumptions: [], humanChecks: []
  };
  const hues = new Map(nets.filter((n) => n.kind === "signal").map((n, i) => [n.name, SIGNAL[i % SIGNAL.length]]));
  const wiresOf = (block: Block): Wire[] => [
    ...(block.power ?? []).map((to) => ({ from: "U1.5V", to, color: "#d8322a", label: "5V" })),
    ...block.ground.map((to) => ({ from: "U1.GND.2", to, color: "#1c1c1e", label: "GND" })),
    ...block.signals.flatMap((n) => n.members.slice(1).map((to) => ({ from: n.members[0], to, color: hues.get(n.name) ?? SIGNAL[0], label: n.name })))
  ];
  const step = (b: Block) => ({ title: b.title, action: b.action, place: b.parts.map((p) => p.ref), wires: wiresOf(b), check: b.check, cards: [] });
  const guide: AssemblyGuide = {
    stage: "브레드보드에서 먼저 켜 보기",
    base: { name: "브레드보드", kind: "breadboard", width: 165, height: 55 },
    parts: [{ ref: "U1", label: "Arduino Nano", x: 6, y: 18, width: 45, height: 18, catalogId: "arduino-nano" }, ...s.parts, ...a.parts],
    steps: [
      { title: "두뇌 꽂기", action: "**Arduino Nano**를 브레드보드에 꽂아요. 납땜은 하지 않아요.", place: ["U1"], wires: [], check: "보드가 흔들리지 않게 끝까지 들어갔다", cards: [] },
      step(s), step(a),
      { title: "켜 보기", action: `코드를 올리고 USB를 꽂아요. 이제 **${SENSES[sense].when} ${ACTS[act].works}**! 코드는 대장간에서 같이 만들어요.`, place: [], wires: [], check: "생각한 대로 움직인다", cards: [], ops: [{ op: "check", how: "power_on", targets: ["U1", ...s.parts, ...a.parts].map((p) => (typeof p === "string" ? p : p.ref)), expected: ACTS[act].works }] }
    ],
    updatedAt: "2026-12-23T00:00:00.000Z"
  };
  const kit = guideToKit({ id: `quick-${sense}-${act}`, name: line, assembly: guide, build: { blueprint } } as unknown as LocalProject)!;
  return { sense, act, title: line, blueprint, guide, kit, shopping: ["Arduino Nano(두뇌)", ...s.buy, ...a.buy, "브레드보드와 점퍼선"], notes: [s.note, a.note].filter((x): x is string => !!x) };
}
