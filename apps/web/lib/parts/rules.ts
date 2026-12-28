import type { CircuitComponent, CircuitNet } from "../project-types";
import { cardUnknowns, findCard, type CardPin, type PartCard } from "./catalog";

// Electrical rules judged by code from part cards, never by the model.
// blocked findings stop circuit approval and the assembly steps.
export type Severity = "info" | "warning" | "blocked";
export type RuleFinding = { ruleId: string; severity: Severity; affectedRefs: string[]; message: string; evidence: string };

type Endpoint = { ref: string; pin: string; component: CircuitComponent | undefined; card: PartCard | null; cardPin: CardPin | null };

export function resolvePin(card: PartCard | null, pin: string): CardPin | null {
  if (!card || !card.pins.length) return null;
  const exact = card.pins.find((p) => p.name === pin);
  if (exact) return exact;
  const upper = pin.toUpperCase();
  const candidates = [upper, upper.replace(/^D(?=\d)/, ""), upper === "3V3" || upper === "3.3V" ? "3.3V" : "", upper === "3.3V" ? "3V3" : "", upper === "VCC" ? "VIN" : ""].filter(Boolean);
  for (const name of candidates) { const hit = card.pins.find((p) => p.name.toUpperCase() === name); if (hit) return hit; }
  // 카드에 적어 둔 다른 이름 (예: 라즈베리파이 GPIO17 = GP17 = BCM17 = PIN11)
  const alias = card.pins.find((p) => p.aliases?.some((a) => a.toUpperCase() === upper));
  if (alias) return alias;
  if (upper === "GND") return card.pins.find((p) => p.roles.includes("ground")) ?? null;
  return null;
}

function netVoltage(net: CircuitNet, ends: Endpoint[], supply: number): number | null {
  if (net.kind !== "power") return null;
  // 전압은 전원을 내는 쪽(보드의 전원 핀)이 정한다. 부품의 "3V3" 입력 핀 이름만 보고 3.3V라고 믿으면 5V에 잘못 이은 것을 놓친다.
  const boards = ends.filter((e) => e.card?.type === "board");
  if (boards.some((e) => e.cardPin?.roles.includes("power_3v3"))) return 3.3;
  if (boards.some((e) => e.cardPin?.roles.includes("power_5v"))) return 5;
  const named0 = /3V3|3\.3V/i.test(net.name) ? 3.3 : Number(net.name.match(/(\d+(?:\.\d+)?)\s*V/i)?.[1] ?? NaN);
  if (Number.isFinite(named0)) return named0;
  if (ends.some((e) => e.cardPin?.roles.includes("power_3v3"))) return 3.3;
  if (ends.some((e) => e.cardPin?.roles.includes("power_5v"))) return 5;
  const named = /3V3|3\.3V/i.test(net.name) ? 3.3 : Number(net.name.match(/(\d+(?:\.\d+)?)\s*V/i)?.[1] ?? NaN);
  return Number.isFinite(named) ? named : supply;
}

/** 보드에 이미 들어 있을 수 있는 기능. board: 보드 카드의 글에서 찾는 말, part: 따로 넣은 부품의 글에서 찾는 말 */
export const BUILT_IN: Array<{ key: string; label: string; board: RegExp; part: RegExp }> = [
  { key: "camera", label: "카메라", board: /카메라|camera|ov2640|ov5640|ov3660/i, part: /카메라|camera|ov2640|ov5640|ov3660/i },
  { key: "imu", label: "움직임 센서(IMU)", board: /내장 imu|imu.{0,24}내장|lsm6ds3/i, part: /\bimu\b|mpu-?6050|mpu-?9250|lsm6ds|bno0\d\d|icm-?20948|가속도 센서|자이로/i },
  { key: "mic", label: "마이크", board: /마이크/i, part: /마이크|microphone|\bmic\b|inmp441|sph0645|max9814/i },
  { key: "charger", label: "전지 충전 회로", board: /충전 회로 내장/i, part: /tp4056|충전 모듈|충전 보드|충전기 모듈|리튬 충전/i },
  { key: "sd", label: "microSD 자리", board: /microsd/i, part: /microsd 모듈|sd 카드 모듈|sd카드 모듈|micro ?sd.{0,6}(모듈|리더|어댑터)/i }
];
/** 이 보드 카드에 들어 있는 기능(위 표의 key) */
export function builtInOf(card: PartCard | null): string[] {
  if (!card || card.type !== "board") return [];
  const text = [card.model, card.boardCompatibility ?? "", ...(card.interface ?? [])].join(" · ");
  return BUILT_IN.filter((f) => f.board.test(text)).map((f) => f.key);
}

/** 보드에 이미 들어 있는 기능을 따로 또 넣은 부품(ref → 사람에게 할 말). 살 것에서 뺀다(lib/sourcing.ts) */
export function builtInDuplicates(components: CircuitComponent[]): Map<string, { message: string; evidence: string }> {
  const out = new Map<string, { message: string; evidence: string }>();
  const boards = components.filter((c) => findCard(c.catalogId)?.type === "board" || c.type === "controller");
  const boardRefs = new Set(boards.map((b) => b.ref));
  for (const board of boards) {
    const has = builtInOf(findCard(board.catalogId));
    if (!has.length) continue;
    for (const component of components) {
      if (boardRefs.has(component.ref) || out.has(component.ref)) continue;
      const text = `${component.type} ${component.valueOrModel} ${findCard(component.catalogId)?.model ?? ""}`;
      // 보드의 것 말고 하나를 더 쓰겠다고 까닭에 적었으면 그대로 둔다(카메라 두 대, 팔에 붙이는 둘째 센서)
      if (/두 번째|둘째|추가로|하나 더|보드 것 말고|외장|별도/.test(component.reason)) continue;
      const hit = BUILT_IN.find((f) => has.includes(f.key) && f.part.test(text));
      if (hit) out.set(component.ref, { message: `${board.valueOrModel} 보드에 ${hit.label}가 이미 들어 있어요. ${component.valueOrModel}는 따로 사지 않아도 돼요.`, evidence: `board=${board.ref} builtIn=${hit.key}` });
    }
  }
  return out;
}

export function evaluateRules(components: CircuitComponent[], nets: CircuitNet[], supplyVoltage: number): RuleFinding[] {
  const findings: RuleFinding[] = [];
  const add = (ruleId: string, severity: Severity, affectedRefs: string[], message: string, evidence: string) => findings.push({ ruleId, severity, affectedRefs, message, evidence });
  const byRef = new Map(components.map((c) => [c.ref, c]));
  const cardOf = (ref: string) => findCard(byRef.get(ref)?.catalogId);
  const endpoints = (net: CircuitNet): Endpoint[] => net.members.map((member) => {
    const [ref, ...rest] = member.split(".");
    const pin = rest.join(".");
    const card = cardOf(ref);
    return { ref, pin, component: byRef.get(ref), card, cardPin: resolvePin(card, pin) };
  });
  const boards = components.filter((c) => findCard(c.catalogId)?.type === "board" || c.type === "controller");
  // 보드가 여럿이면(모터 보드 + 리눅스 컴퓨터) 보드마다 따로 본다. 첫 보드 하나만 보면 둘째 보드를 부품처럼 다뤄 엉뚱한 참고가 나온다.
  const boardRefs = new Set(boards.map((b) => b.ref));
  const primary = boards[0];

  // 보드에 이미 들어 있는 기능을 따로 또 넣었다(카메라가 달린 보드에 카메라 모듈). 살 것에서 빼고, 왜 그런지 말한다.
  for (const [ref, hit] of builtInDuplicates(components)) add("BUILTIN_DUPLICATE", "warning", [ref], hit.message, hit.evidence);

  // Card coverage.
  for (const component of components) {
    const card = findCard(component.catalogId);
    if (!component.catalogId) add("CARD_MISSING", "warning", [component.ref], `${component.ref}(${component.valueOrModel})는 부품 카드에 없어요. 사양을 확인하지 않은 부품이라 전압·전류 검사를 못 해요.`, "catalogId 없음");
    else if (!card) add("CARD_MISSING", "warning", [component.ref], `${component.ref}의 부품 카드 ${component.catalogId}를 찾을 수 없어요.`, `catalogId=${component.catalogId}`);
    else {
      const unknown = cardUnknowns(card);
      if (unknown.length) add("CARD_UNKNOWN_SPEC", "info", [component.ref], `${component.ref}(${card.model})의 ${unknown.join("·")}은 카드에서 확인 필요예요. 구매 전 공식 문서로 확인하세요.`, card.sourceUrls[0] ?? "출처 없음");
    }
  }

  const resolved = nets.map((net) => ({ net, ends: endpoints(net) }));

  // Pins must exist on the card.
  for (const { net, ends } of resolved) for (const end of ends) {
    if (!end.component) continue;
    if (end.cardPin?.reserved) add("PIN_RESERVED", "warning", [end.ref], `${end.ref}.${end.cardPin.name}은 다른 용도로 정해진 핀이에요. ${end.cardPin.reserved}`, `${net.name} · ${end.card?.sourceUrls[0] ?? ""}`);
    if (end.card?.pins.length && !end.cardPin && end.card.board?.platform === "linux" && /^\d+$/.test(end.pin)) add("PIN_UNKNOWN", "blocked", [end.ref], `${end.ref}.${end.pin}은 숫자만 적혀 있어 GPIO 번호인지 보드의 물리 핀 번호인지 알 수 없어요. GPIO${end.pin} 또는 PIN${end.pin}처럼 적어 주세요. 둘은 서로 다른 핀이에요.`, `${net.name} · ${end.card.model}`);
    else if (end.card?.pins.length && !end.cardPin) add("PIN_UNKNOWN", "blocked", [end.ref], `${end.ref}.${end.pin}은 ${end.card.model}에 없는 핀이에요.`, `${net.name} · 카드 핀: ${end.card.pins.map((p) => p.name).slice(0, 12).join(", ")}…`);
  }

  // GND: every part with a ground pin needs it on a ground net.
  const groundMembers = new Set(resolved.filter((r) => r.net.kind === "ground").flatMap((r) => r.ends.map((e) => e.ref)));
  if (!resolved.some((r) => r.net.kind === "ground")) add("GND_MISSING", "blocked", components.map((c) => c.ref), "공통 GND net이 없어요. 모든 부품의 GND를 보드 GND에 이어야 해요.", "ground net 0개");
  else for (const component of components) {
    const card = findCard(component.catalogId);
    if (card?.pins.some((p) => p.roles.includes("ground")) && !groundMembers.has(component.ref) && component.connection !== "socket" && component.connection !== "builtin") {
      add("GND_MISSING", "blocked", [component.ref], `${component.ref}(${card.model})의 GND가 연결되지 않았어요.`, "ground net에 없음");
    }
  }

  // Supply voltage against the part's allowed range.
  for (const { net, ends } of resolved) {
    const volts = netVoltage(net, ends, supplyVoltage);
    if (volts == null) continue;
    for (const end of ends) {
      const card = end.card;
      if (!card || card.type === "board" || !end.cardPin?.roles.some((r) => r === "power_in" || r === "power_3v3")) continue;
      // 전원 핀이 여럿인 부품(모터 드라이버의 모터 전원·로직 전원)은 핀마다 적힌 범위를 먼저 본다
      const own = end.cardPin.minV != null || end.cardPin.maxV != null;
      const max = own ? end.cardPin.maxV ?? null : card.voltageMax, min = own ? end.cardPin.minV ?? null : card.voltageMin;
      const where = own ? `${end.ref}.${end.cardPin.name}` : end.ref;
      if (max != null && volts > max) add("SUPPLY_OVER", "blocked", [end.ref], `${where}(${card.model})에 ${volts}V가 들어가요. 허용 최대 ${max}V를 넘어요.`, `${net.name} ${volts}V · ${card.sourceUrls[0] ?? ""}`);
      else if (min != null && volts < min) add("SUPPLY_UNDER", "warning", [end.ref], `${where}(${card.model})에 ${volts}V가 들어가요. 최소 ${min}V보다 낮아 제대로 동작하지 않을 수 있어요.`, `${net.name} ${volts}V`);
    }
    // 보드의 신호 핀이 그 보드 로직 전압보다 높은 전원 줄에 닿으면 칩이 망가진다 (예: 라즈베리파이 GPIO에 5V)
    for (const end of ends) {
      const card = end.card;
      if (card?.type !== "board" || !end.cardPin || card.logicVoltage == null || card.board?.ioTolerates5V !== false) continue;
      if (end.cardPin.roles.some((r) => r === "ground" || r === "power_5v" || r === "power_3v3" || r === "power_in")) continue;
      if (volts > card.logicVoltage) add("GPIO_OVERVOLTAGE", "blocked", [end.ref], `${end.ref}.${end.cardPin.name}은 ${card.logicVoltage}V 신호 핀인데 ${volts}V 전원 줄(${net.name})에 이어졌어요. ${card.model}의 핀은 ${card.logicVoltage}V보다 높은 전압을 견디지 못해요. 레벨 시프터나 분압 저항을 거쳐야 해요.`, `${net.name} ${volts}V · ${card.sourceUrls[0] ?? ""}`);
    }
  }

  // Logic levels between a board and part signal pins. 그 신호 줄에 닿은 보드와 견준다. 줄에 보드가 없으면(레벨 시프터 뒤 등) 첫 보드와 견준다.
  // 보드끼리 이은 줄은 장치 사이 검사(lib/units.ts)가 본다.
  for (const { net, ends } of resolved.filter((r) => r.net.kind === "signal")) {
    const onNet = boards.filter((b) => ends.some((e) => e.ref === b.ref));
    for (const board of onNet.length ? onNet : primary ? [primary] : []) {
      const boardCard = findCard(board.catalogId);
      if (boardCard?.logicVoltage == null) continue;
      for (const end of ends) {
        if (boardRefs.has(end.ref) || !end.card?.logicVoltage) continue;
        if (end.card.logicVoltage > boardCard.logicVoltage && boardCard.board?.ioTolerates5V === false) add("LOGIC_LEVEL", "blocked", [end.ref, board.ref], `${end.ref}의 ${end.card.logicVoltage}V 신호가 ${boardCard.logicVoltage}V 보드(${boardCard.model}) 핀으로 들어가요. 레벨 시프터나 분압 저항이 필요해요.`, net.name);
        else if (end.card.logicVoltage < boardCard.logicVoltage) add("LOGIC_LEVEL", "warning", [end.ref, board.ref], `${boardCard.logicVoltage}V 보드 신호가 ${end.card.logicVoltage}V 부품 ${end.ref}로 가요. 부품이 견디는지 확인하세요.`, net.name);
      }
    }
  }

  // Board pins: duplicates and roles.
  for (const board of boards) {
    const boardCard = findCard(board.catalogId);
    const used = new Map<string, string[]>();
    for (const { net, ends } of resolved.filter((r) => r.net.kind === "signal")) {
      const boardEnds = ends.filter((e) => e.ref === board.ref);
      for (const be of boardEnds) {
        const key = be.cardPin?.name ?? be.pin;
        used.set(key, [...(used.get(key) ?? []), net.name]);
        // 다른 보드의 핀은 '부품이 요구하는 기능'으로 세지 않는다 (Pi의 UART 핀이 MCU 핀에 PWM을 요구하지 않는다)
        const others = ends.filter((e) => e.ref !== board.ref && !boardRefs.has(e.ref));
        const needs = [...others.flatMap((e) => e.cardPin?.roles ?? []), ...(others.some((e) => e.card?.interface.some((i) => /아날로그/.test(i))) ? ["analog" as const] : [])];
        const has = be.cardPin?.roles ?? [];
        if (!be.cardPin) continue;
        const noAnalogAtAll = !boardCard?.pins.some((p) => p.roles.includes("analog"));
        if (needs.includes("analog") && !has.includes("analog")) add("PIN_ROLE", "blocked", [board.ref], noAnalogAtAll ? `${board.ref}.${key}에는 아날로그 입력 기능이 없어요. ${boardCard?.model ?? "이 보드"}에는 아날로그 입력 핀이 하나도 없어서, 아날로그 값을 읽으려면 ADC 모듈을 거쳐야 해요.` : `${board.ref}.${key}에는 아날로그 입력 기능이 없어요. 아날로그 핀으로 옮기세요.`, net.name);
        if (needs.includes("pwm") && !has.includes("pwm")) {
          if (boardCard?.board?.platform === "linux") add("PIN_ROLE", "info", [board.ref], `${board.ref}.${key}은 공식 핀 표에 PWM으로 적힌 핀이 아니에요. 코드(gpiozero)가 소프트웨어로 PWM을 만들 수는 있어요. 떨림이 적어야 하면 PWM 표시가 있는 핀으로 옮기세요.`, net.name);
          else add("PIN_ROLE", "warning", [board.ref], `${board.ref}.${key}은 PWM 표시가 없는 핀이에요. PWM이 필요한 부품이면 PWM 핀으로 옮기세요.`, net.name);
        }
        for (const bus of ["i2c_sda", "i2c_scl"] as const) if (needs.includes(bus) && !has.includes(bus)) add("PIN_ROLE", boardCard?.id.startsWith("esp32") || boardCard?.id.startsWith("xiao") ? "info" : "warning", [board.ref], `${board.ref}.${key}은 기본 ${bus === "i2c_sda" ? "SDA" : "SCL"} 핀이 아니에요.${boardCard?.id.startsWith("esp32") || boardCard?.id.startsWith("xiao") ? " ESP32는 코드에서 핀을 지정하면 돼요." : " 기본 I2C 핀으로 옮기세요."}`, net.name);
        if (has.some((r) => r === "ground" || r === "power_5v" || r === "power_3v3" || r === "power_in")) add("PIN_ROLE", "blocked", [board.ref], `${board.ref}.${key}은 전원 핀인데 신호선에 연결됐어요.`, net.name);
      }
    }
    for (const [pin, netsUsing] of used) if (netsUsing.length > 1) add("PIN_DUPLICATE", "blocked", [board.ref], `${board.ref}.${pin}이 여러 신호(${netsUsing.join(", ")})에 함께 쓰였어요.`, netsUsing.join(" · "));
  }

  // Motors straight off the board's power pin.
  for (const { net, ends } of resolved.filter((r) => r.net.kind === "power")) {
    const fromBoard = ends.some((e) => boardRefs.has(e.ref) && e.card?.type === "board" && e.cardPin?.roles.some((r) => r === "power_5v" || r === "power_3v3"));
    // 핀에 자기 전압 범위가 적힌 것(엔코더 전원 같은 보조 전원)은 모터 전원이 아니다
    for (const end of ends) if (fromBoard && end.card?.isMotor && end.cardPin?.minV == null && end.cardPin?.maxV == null) add("MOTOR_ON_BOARD_POWER", "warning", [end.ref], `${end.ref}(${end.card.model})가 보드의 전원 핀에서 직접 전원을 받아요. 움직일 때 전압이 떨어져 보드가 리셋될 수 있어요. 별도 5V 전원을 쓰고 GND만 공통으로 연결하세요.`, net.name);
  }

  // Current on a board rail.
  for (const board of boards) {
    const boardCard = findCard(board.catalogId);
    if (!boardCard?.board) continue;
    for (const { net, ends } of resolved.filter((r) => r.net.kind === "power")) {
      const rail = ends.find((e) => e.ref === board.ref && e.cardPin?.roles.some((r) => r === "power_3v3" || r === "power_5v"));
      if (!rail) continue;
      const is3v3 = rail.cardPin!.roles.includes("power_3v3");
      const limit = is3v3 ? boardCard.board.rail3v3MaxMa : boardCard.board.rail5vMaxMa;
      const loads = ends.filter((e) => e.ref !== board.ref && e.card && !boardRefs.has(e.ref));
      const known = loads.filter((e) => e.card!.typicalCurrentMa != null);
      const total = known.reduce((sum, e) => sum + e.card!.typicalCurrentMa!, 0);
      if (limit != null && total > limit) add("CURRENT_BUDGET", "blocked", loads.map((e) => e.ref), `${board.ref} ${is3v3 ? "3.3V" : "5V"} 핀 부하 합계 ${total}mA가 허용 ${limit}mA를 넘어요.`, net.name);
      else if (loads.length && known.length < loads.length) add("CURRENT_BUDGET", "info", loads.map((e) => e.ref), `${net.name}의 전류 합계는 일부 부품(${loads.filter((e) => e.card!.typicalCurrentMa == null).map((e) => e.ref).join(", ")})의 전류를 몰라 계산할 수 없어요.${limit != null ? ` 허용 ${limit}mA.` : ""}`, net.name);
    }
  }

  // I2C address conflicts on the same bus.
  for (const { net, ends } of resolved.filter((r) => r.ends.some((e) => e.cardPin?.roles.includes("i2c_sda")))) {
    const devices = ends.filter((e) => e.card && e.card.type !== "board" && e.card.i2cAddresses.length);
    for (let i = 0; i < devices.length; i++) for (let j = i + 1; j < devices.length; j++) {
      const a = devices[i].card!.i2cAddresses, b = devices[j].card!.i2cAddresses;
      if (a.length === 1 && b.length === 1 && a[0] === b[0]) add("I2C_ADDRESS", "blocked", [devices[i].ref, devices[j].ref], `${devices[i].ref}와 ${devices[j].ref}의 I2C 주소(${a[0]})가 같아요.`, net.name);
      else if (a.some((x) => b.includes(x))) add("I2C_ADDRESS", "warning", [devices[i].ref, devices[j].ref], `${devices[i].ref}와 ${devices[j].ref}의 I2C 주소가 겹칠 수 있어요(${a.filter((x) => b.includes(x)).join(", ")}). 한쪽 주소를 바꾸세요.`, net.name);
    }
  }

  // LEDs need a series resistor.
  for (const component of components) {
    const card = findCard(component.catalogId);
    if (!card?.needsSeriesResistor) continue;
    const touching = resolved.filter((r) => r.ends.some((e) => e.ref === component.ref));
    const withResistor = touching.some((r) => r.ends.some((e) => findCard(byRef.get(e.ref)?.catalogId)?.id === "resistor" || /저항|resistor|ohm|Ω/i.test(byRef.get(e.ref)?.valueOrModel ?? "")));
    if (!withResistor) add("LED_RESISTOR", "blocked", [component.ref], `${component.ref}(LED)에 직렬 저항이 없어요. 저항 없이 연결하면 LED나 보드 핀이 손상될 수 있어요.`, touching.map((r) => r.net.name).join(" · ") || "연결 없음");
  }

  return findings;
}

/** 이 핀이 보드 뒷면의 전지 납땜 자리인가. 앞면 그림에는 없는 자리다 */
export function backPadOf(card: PartCard | null | undefined, pin: string): "plus" | "minus" | null {
  if (!card?.backPads) return null;
  const name = resolvePin(card, pin)?.name;
  return name === "BAT" ? "plus" : name === "BAT-" ? "minus" : null;
}
