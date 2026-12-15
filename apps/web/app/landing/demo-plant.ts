import type { AssemblyGuide, BuildBlueprint, LocalProject } from "../../lib/project-types";
import { guideToKit } from "../../lib/bench/from-guide";

// 랜딩 예시("화분 흙이 마르면 불빛으로 알려 주는 것")의 회로와 조립 순서.
// 대장간이 프로젝트에 저장하는 것과 같은 형식이라, 회로도와 3D 조립 그림을 대장간과 같은 그리개로 그린다.
// 소개용 예시이고, 실제 프로젝트에서는 달그락이 부품·핀·순서를 그 물건에 맞게 정한다.

export const PLANT_BLUEPRINT: BuildBlueprint = {
  title: "화분 물 주기 알리미",
  board: "Arduino Nano",
  supplyVoltage: 5,
  components: [
    { ref: "U1", type: "controller", valueOrModel: "Arduino Nano", reason: "처음 만들 때 다루기 쉽고 USB로 바로 전원을 받아요", catalogId: "arduino-nano" },
    { ref: "S1", type: "sensor", valueOrModel: "흙 습도 센서", reason: "흙이 말랐는지 재요" },
    { ref: "R1", type: "passive", valueOrModel: "저항 220Ω", reason: "불빛에 흐르는 전류를 줄여요", catalogId: "resistor" },
    { ref: "D1", type: "indicator", valueOrModel: "LED", reason: "물 줄 때를 불빛으로 알려요", catalogId: "led-5mm" },
    { ref: "SW1", type: "input", valueOrModel: "버튼", reason: "알림을 끄거나 바로 재 봐요", catalogId: "tact-switch-12mm" },
  ],
  nets: [
    { name: "5V", kind: "power", members: ["U1.5V", "S1.VCC"] },
    { name: "GND", kind: "ground", members: ["U1.GND.2", "S1.GND", "D1.C", "SW1.2.l"] },
    { name: "흙 습도", kind: "signal", members: ["U1.A0", "S1.AOUT"] },
    { name: "불빛", kind: "signal", members: ["U1.3", "R1.1"] },
    { name: "불빛(저항 뒤)", kind: "signal", members: ["R1.2", "D1.A"] },
    { name: "버튼", kind: "signal", members: ["U1.2", "SW1.1.l"] },
  ],
  enclosure: { widthMm: 60, depthMm: 40, heightMm: 24, wallMm: 2 },
  firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] },
  assumptions: [],
  humanChecks: [],
};

const GUIDE: AssemblyGuide = {
  stage: "브레드보드에서 먼저 켜 보기",
  base: { name: "브레드보드", kind: "breadboard", width: 84, height: 56 },
  parts: [
    { ref: "U1", label: "Arduino Nano", x: 5, y: 19, width: 45, height: 18, catalogId: "arduino-nano" },
    { ref: "S1", label: "흙 습도 센서", x: 58, y: 4, width: 22, height: 14, color: "#2e786b", pins: [{ name: "VCC", x: 4, y: 12 }, { name: "GND", x: 11, y: 12 }, { name: "AOUT", x: 18, y: 12 }] },
    { ref: "R1", label: "저항 220Ω", x: 8, y: 46, width: 15.6, height: 3, catalogId: "resistor" },
    { ref: "D1", label: "LED", x: 32, y: 42, width: 10, height: 12, catalogId: "led-5mm" },
    { ref: "SW1", label: "버튼", x: 60, y: 34, width: 17.7, height: 12, catalogId: "tact-switch-12mm" },
  ],
  steps: [
    { title: "보드 꽂기", action: "**Arduino Nano**를 브레드보드 가운데에 꽂아요.", place: ["U1"], wires: [], check: "보드가 흔들리지 않게 끝까지 들어갔다", cards: [] },
    { title: "흙 습도 센서 잇기", action: "**흙 습도 센서**의 선 세 가닥을 5V, GND, A0에 이어요.", place: ["S1"], wires: [{ from: "U1.5V", to: "S1.VCC", color: "#d8322a", label: "5V" }, { from: "U1.GND.2", to: "S1.GND", color: "#1c1c1e", label: "GND" }, { from: "U1.A0", to: "S1.AOUT", color: "#2e7bd6", label: "흙 습도" }], check: "빨간 선은 5V, 검은 선은 GND에 있다", cards: [] },
    { title: "불빛 달기", action: "**저항**과 **LED**를 꽂고 3번 핀에서 저항, 저항에서 LED 긴 다리로 이어요.", place: ["R1", "D1"], wires: [{ from: "U1.3", to: "R1.1", color: "#e0a43a", label: "불빛" }, { from: "R1.2", to: "D1.A", color: "#e0a43a" }, { from: "D1.C", to: "U1.GND.2", color: "#1c1c1e", label: "GND" }], check: "LED의 긴 다리가 저항 쪽이다", cards: [] },
    { title: "버튼 달기", action: "**버튼**을 꽂고 한쪽은 2번 핀, 다른 쪽은 GND에 이어요.", place: ["SW1"], wires: [{ from: "U1.2", to: "SW1.1.l", color: "#3fa37a", label: "버튼" }, { from: "SW1.2.l", to: "U1.GND.2", color: "#1c1c1e", label: "GND" }], check: "버튼이 딸깍 눌린다", cards: [] },
    { title: "켜 보기", action: "USB를 꽂고 센서를 마른 흙에 꽂아 **불빛이 깜빡이는지** 봐요.", place: [], wires: [], check: "마른 흙에서는 깜빡이고, 물을 주면 꺼진다", cards: [], ops: [{ op: "check", how: "power_on", targets: ["D1"], expected: "마른 흙에서 LED가 깜빡인다" }] },
  ],
  updatedAt: "2026-12-15T00:00:00.000Z",
};

export const plantKit = () => guideToKit({ id: "landing-plant", name: "화분 물 주기 알리미", assembly: GUIDE, build: { blueprint: PLANT_BLUEPRINT } } as unknown as LocalProject);
