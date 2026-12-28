import { demoBandProject } from "../apps/web/lib/build-guide/demo";
import type { LocalProject } from "../apps/web/lib/project-types";

// 지어낸 것: 보드가 열한 개인 자세 측정 세트. 수신기 하나, 같은 포드 일곱, 정강이 포드 둘, 리모컨 하나. 조립하는 중이다.
const at = "2026-01-02T00:00:00.000Z";
const comp = (ref: string, type: string, valueOrModel: string, catalogId: string) => ({ ref, type, valueOrModel, reason: "r", connection: "solder", catalogId });
const many = (n: number) => Array.from({ length: n }, (_, i) => ({ id: String(i + 1), label: `${i + 1}번`, settings: {} }));
const unit = (id: string, name: string, board: string, refs: string[], count = 1) => ({ id, name, role: "r", board, boardRef: refs[0], platform: "arduino", upload: { method: "usb_ide" }, count, instances: count > 1 ? many(count) : [], refs, firmware: { behavior: "b", pinAssignments: [], loopSteps: [] } });
const imu = (n: number) => [
  { name: `P${n}V`, kind: "power", members: [`U${n}.3V3`, `S${n}.VCC`] }, { name: `P${n}G`, kind: "ground", members: [`U${n}.GND`, `S${n}.GND`] },
  { name: `P${n}D`, kind: "signal", members: [`U${n}.D4`, `S${n}.SDA`] }, { name: `P${n}C`, kind: "signal", members: [`U${n}.D5`, `S${n}.SCL`] }
];
export const podBlueprint = {
  title: "자세 측정 세트", board: "XIAO", supplyVoltage: 5, behavior: "b", enclosure: { widthMm: 50, depthMm: 40, heightMm: 20, wallMm: 2 }, firmware: { behavior: "b", pinAssignments: [], loopSteps: [] },
  components: [comp("U1", "board", "Seeed Studio XIAO ESP32S3", "xiao-esp32s3-sense"), comp("U2", "board", "Seeed Studio XIAO ESP32C3", "xiao-esp32c3"), comp("S2", "sensor", "MPU-6050 (GY-521)", "mpu6050-gy521"), comp("U3", "board", "Seeed Studio XIAO ESP32C3", "xiao-esp32c3"), comp("S3", "sensor", "MPU-6050 (GY-521)", "mpu6050-gy521"), comp("U4", "board", "Raspberry Pi Pico", "raspberry-pi-pico")],
  nets: [...imu(2), ...imu(3)],
  units: [unit("receiver", "수신기", "XIAO ESP32S3", ["U1"]), unit("pod", "포드", "XIAO ESP32C3", ["U2", "S2"], 7), unit("shin", "정강이 포드", "XIAO ESP32C3", ["U3", "S3"], 2), unit("remote", "리모컨", "Raspberry Pi Pico", ["U4"])],
  links: [{ id: "a", from: "pod", to: "receiver", kind: "espnow", carries: "각도" }, { id: "b", from: "shin", to: "receiver", kind: "espnow", carries: "각도" }]
};
export const notes = { summary: "포드의 값을 모아요.", version: "0.1.0", baud: 115200, onBoot: ["초록 불이 켜져요"], normal: ["초록 불이 1초에 한 번 깜빡여요"], serialLines: [{ pattern: "radio=ok", meaning: "무선이 켜졌어요", kind: "normal" }, { pattern: "[ERR]", meaning: "센서를 못 찾았어요.", kind: "fault", next: "센서의 선을 봐요." }], faults: [] };
export const podProject = (over: Record<string, unknown> = {}): LocalProject => ({
  ...demoBandProject(), id: "p", name: "자세 측정 세트", idea: "i", oneLiner: "o", stage: "workshop", designRevision: 1, tasks: [], messages: [],
  build: { status: "ready", checks: [], artifacts: [], createdAt: at, blueprint: structuredClone(podBlueprint) },
  buildPlan: { track: "hardware", summary: "포드 아홉 대", board: { choice: "xiao", model: "XIAO", why: "작아요", alternatives: "" }, connection: { method: "solder", why: "바로 납땜해요" }, modules: [], structure: [], stages: [], prerequisites: [], cost: { totalKRW: 0, budgetKRW: null, verdict: "unknown", options: [], marginNote: "" }, setupItems: [], fabrication: { needs3DPrint: true, plan: "" }, risks: [], updatedAt: at },
  scope: undefined,
  codeSpace: { files: 4, bytes: 900, updatedAt: at, pages: 1, firmware: { main: null, version: null }, pins: [], review: [], units: Object.fromEntries(["receiver", "pod", "shin", "remote"].map((id) => [id, { version: "0.1.0", main: `units/${id}/${id}.ino`, starter: false }])) },
  firmware: { flashes: [], units: { receiver: { notes }, pod: { notes } } },
  createdAt: at, updatedAt: at, ...over
} as unknown as LocalProject);
