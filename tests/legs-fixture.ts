import { demoBandProject } from "../apps/web/lib/build-guide/demo";
import type { LocalProject } from "../apps/web/lib/project-types";

// 지어낸 걷는 로봇: 다리마다 붙는 기울기 센서 네 대, 배선은 같고 코드만 다른 꼬리 두 대, 하나뿐인 조종기와 받는 보드.
const nums = (count: number) => (count > 1 ? Array.from({ length: count }, (_, i) => ({ id: String(i + 1), label: `${i + 1}번`, settings: { UNIT_ID: String(i + 1) } })) : []);
const unit = (id: string, name: string, n: number, refs: string[], count = 1, role = "각도 재기") => ({ id, name, role, board: "XIAO ESP32C3", boardRef: `U${n}`, platform: "arduino", count, instances: nums(count), refs, firmware: { behavior: `${name}의 값을 보내요`, pinAssignments: [], loopSteps: [] }, upload: { method: "usb_web", note: "" } });
export const LEG_PARTS = ["왼쪽 앞다리 센서", "오른쪽 앞다리 센서", "왼쪽 뒷다리 센서", "오른쪽 뒷다리 센서"];

export function legsProject(o: { concept?: string[] | null; tail?: number; extras?: boolean } = {}): LocalProject {
  const p = demoBandProject(), b = p.build!.blueprint, base = b.components.filter((c) => c.ref !== "DRV1");
  const nets = Object.entries({ "3V3": ["U1.3V3", "IMU1.VCC"], GND: ["U1.GND", "IMU1.GND", "IMU1.AD0", "BT1.GND"], SDA: ["U1.D4", "IMU1.SDA"], SCL: ["U1.D5", "IMU1.SCL"], BAT: ["U1.BAT+", "BT1.VBAT"] }).map(([name, members]) => ({ name, members, kind: name === "GND" ? "ground" : /3V3|BAT/.test(name) ? "power" : "signal" }));
  const twin = (x: string, n: number) => x.replace(/^(U|IMU|BT)1/, `$1${n}`), tail = o.tail ?? 2;
  b.components = [...base]; b.nets = structuredClone(nets) as typeof b.nets;
  const units = [unit("leg", "다리 센서", 1, ["U1", "IMU1", "BT1"], 4)];
  if (tail) { b.components.push(...base.map((c) => ({ ...c, ref: twin(c.ref, 2) }))); b.nets.push(...nets.map((n) => ({ ...n, name: `TAIL_${n.name}`, members: n.members.map((m) => twin(m, 2)) })) as typeof b.nets); units.push(unit("tail", "꼬리 센서", 2, ["U2", "IMU2", "BT2"], tail)); }
  if (o.extras !== false) {
    b.components.push({ ...base[0], ref: "U3" }, { ...base[0], ref: "BTN3", type: "input", valueOrModel: "누름 버튼", catalogId: undefined } as never, { ...base[0], ref: "U4" });
    b.nets.push({ name: "BTN", kind: "signal", members: ["U3.D1", "BTN3.1"] }, { name: "BTN_GND", kind: "ground", members: ["U3.GND", "BTN3.2"] });
    units.push(unit("pad", "조종기", 3, ["U3", "BTN3"], 1, "버튼을 보내요"), unit("base", "수신기", 4, ["U4"], 1, "값을 모아요"));
    b.links = [{ id: "air", from: "leg", to: "base", kind: "espnow", signals: [], note: "" }];
  }
  (b as { units?: unknown }).units = units;
  p.buildPlan = { connection: { method: "solder", why: "바로 납땜" }, modules: [] } as unknown as LocalProject["buildPlan"];
  if (o.concept !== null) p.concepts = [{ id: "c1", title: "걷는 로봇", note: "", kind: "3d", by: "id", createdAt: "2026-12-01T00:00:00.000Z", parts: ["몸통", ...(o.concept ?? LEG_PARTS), ...(tail ? ["꼬리 위 센서", "꼬리 끝 센서"] : [])].map((name) => ({ name, primitive: "box" as const, size: [10, 10, 10] as [number, number, number], position: [0, 0, 0] as [number, number, number] })) }];
  p.housing = undefined; p.productForm = undefined;
  return p;
}
