// Derived facts several rules share: firmware per pin, what a board pin is asked to do, who drives a net,
// LED series paths, pull-up resistors.

import { Model, findPin, has, hasAny, splitMember, uniq, type Endpoint, type ResolvedNet } from "./model.js";
import type { FirmwarePin, FirmwareUse, Part, Pin, PinRole, Volts, WiringInput } from "./types.js";

/** What a board pin is asked to do, by firmware or by the module pin it is wired to. */
export type Need =
  | "output" | "input" | "adc" | "pwm" | "dac"
  | "i2c-sda" | "i2c-scl" | "uart-tx" | "uart-rx" | "spi-sck" | "spi-mosi" | "spi-miso" | "spi-cs";

export type BoardPinUse = {
  board: Part;
  pin: Pin;
  key: string;
  nets: ResolvedNet[];
  firmware: FirmwareUse[];
  needs: Set<Need>;
  /** Where each need came from, for evidence. */
  because: Map<Need, string[]>;
};

const FW_NEEDS: Record<FirmwareUse, Need[]> = {
  "digital-out": ["output"], "digital-in": ["input"], adc: ["adc"], pwm: ["pwm", "output"], dac: ["dac", "output"],
  "i2c-sda": ["i2c-sda", "output"], "i2c-scl": ["i2c-scl", "output"], "uart-tx": ["uart-tx", "output"], "uart-rx": ["uart-rx", "input"],
  "spi-sck": ["spi-sck", "output"], "spi-mosi": ["spi-mosi", "output"], "spi-miso": ["spi-miso", "input"], "spi-cs": ["spi-cs", "output"],
  onewire: ["output"], "ground-low": ["output"], "power-high": ["output"], other: [],
};

/** A module pin's role → what the board pin on the other end must do. */
const MODULE_NEEDS: Partial<Record<PinRole, Need[]>> = {
  "analog-out": ["adc"], "pwm-in": ["pwm", "output"], "digital-in": ["output"], "digital-out": ["input"],
  "i2c-sda": ["i2c-sda", "output"], "i2c-scl": ["i2c-scl", "output"],
  "uart-rx": ["uart-tx", "output"], "uart-tx": ["uart-rx", "input"],
  "spi-sck": ["spi-sck", "output"], "spi-mosi": ["spi-mosi", "output"], "spi-miso": ["spi-miso", "input"], "spi-cs": ["spi-cs", "output"],
};

const FW_DRIVES: FirmwareUse[] = ["digital-out", "pwm", "dac", "uart-tx", "spi-sck", "spi-mosi", "spi-cs", "ground-low", "power-high"];
/** Module pin roles that actively drive a line (push-pull). */
export const DRIVING_ROLES: PinRole[] = ["digital-out", "uart-tx", "analog-out", "spi-miso", "power-out"];
/** Module pin roles that receive a logic signal. */
export const RECEIVING_ROLES: PinRole[] = ["digital-in", "uart-rx", "pwm-in", "spi-sck", "spi-mosi", "spi-cs", "i2c-sda", "i2c-scl"];

export type LedPath = {
  led: Part;
  anodeNet: ResolvedNet | null;
  cathodeNet: ResolvedNet | null;
  resistor: Part | null;
  /** Net on the far side of the resistor (or the LED's own net when there is no resistor). */
  topNet: ResolvedNet | null;
  bottomNet: ResolvedNet | null;
  /** Board GPIO that sources or sinks this LED, if any. */
  gpio: { board: Part; pin: Pin; key: string; sinks: boolean } | null;
};

export class Analysis extends Model {
  readonly firmwareByKey = new Map<string, FirmwarePin[]>();
  readonly unresolvedFirmware: FirmwarePin[] = [];
  readonly boardUses: BoardPinUse[] = [];

  constructor(input: WiringInput) {
    super(input);
    for (const fw of Array.isArray(input.firmware) ? input.firmware : []) {
      const { ref, pinName } = splitMember(fw.pin);
      const pin = findPin(this.part(ref), pinName);
      if (!pin) { this.unresolvedFirmware.push(fw); continue; }
      const key = `${ref}.${pin.name}`;
      this.firmwareByKey.set(key, [...(this.firmwareByKey.get(key) ?? []), fw]);
    }
    for (const board of this.boards()) for (const pin of board.pins) {
      const key = `${board.ref}.${pin.name}`;
      const nets = this.netsOf(board.ref, pin);
      const firmware = (this.firmwareByKey.get(key) ?? []).map((f) => f.use);
      if (!nets.length && !firmware.length) continue;
      const needs = new Set<Need>();
      const because = new Map<Need, string[]>();
      const add = (n: Need, why: string) => { needs.add(n); because.set(n, uniq([...(because.get(n) ?? []), why])); };
      for (const use of firmware) for (const n of FW_NEEDS[use]) add(n, `firmware ${use}`);
      for (const net of nets) {
        if (net.kind !== "signal") continue;
        for (const end of net.ends) {
          if (end.ref === board.ref || !end.pin) continue;
          for (const role of end.pin.roles) for (const n of MODULE_NEEDS[role] ?? []) add(n, `${end.key} (${role})`);
        }
      }
      this.boardUses.push({ board, pin, key, nets, firmware, needs, because });
    }
  }

  firmwareOf(key: string): FirmwareUse[] { return (this.firmwareByKey.get(key) ?? []).map((f) => f.use); }

  /** Does this endpoint push a level onto its net? true / false / null (unknown). */
  drives(end: Endpoint): boolean | null {
    if (!end.part || !end.pin) return null;
    if (end.part.kind === "board") {
      const fw = this.firmwareOf(end.key);
      if (fw.some((u) => FW_DRIVES.includes(u))) return true;
      if (fw.length) return false;
      const use = this.boardUses.find((u) => u.key === end.key);
      if (use?.needs.has("output")) return true;
      if (use?.needs.has("input") || use?.needs.has("adc")) return false;
      return null;
    }
    return hasAny(end.pin, DRIVING_ROLES);
  }

  /** Resistors with exactly two connected pins: [part, netA, netB]. */
  resistorLinks(): Array<{ r: Part; a: ResolvedNet; b: ResolvedNet }> {
    const out: Array<{ r: Part; a: ResolvedNet; b: ResolvedNet }> = [];
    for (const r of this.parts.filter((p) => p.kind === "resistor")) {
      const nets = r.pins.slice(0, 2).map((p) => this.netsOf(r.ref, p)[0]);
      if (nets[0] && nets[1] && nets[0] !== nets[1]) out.push({ r, a: nets[0], b: nets[1] });
    }
    return out;
  }

  /** Pull-up resistors from `net` to a power net. */
  pullUpsOn(net: ResolvedNet): Array<{ r: Part; to: ResolvedNet }> {
    return this.resistorLinks()
      .map(({ r, a, b }) => (a === net && b.kind === "power" ? { r, to: b } : b === net && a.kind === "power" ? { r, to: a } : null))
      .filter((x): x is { r: Part; to: ResolvedNet } => x !== null);
  }

  /** A board GPIO pin on the net (not a power or ground pin), if any. */
  gpioOn(net: ResolvedNet | null | undefined): Endpoint | undefined {
    return net?.ends.find((e) => e.part?.kind === "board" && e.pin && !hasAny(e.pin, ["power-in", "power-out", "ground"]));
  }

  ledPaths(): LedPath[] {
    const links = this.resistorLinks();
    const out: LedPath[] = [];
    for (const led of this.parts.filter((p) => p.kind === "led" || p.needsSeriesResistor)) {
      const anode = led.pins.find((p) => has(p, "anode")) ?? led.pins[0];
      const cathode = led.pins.find((p) => has(p, "cathode")) ?? led.pins.find((p) => p !== anode);
      const anodeNet = anode ? this.netsOf(led.ref, anode)[0] ?? null : null;
      const cathodeNet = cathode ? this.netsOf(led.ref, cathode)[0] ?? null : null;
      const onA = links.find((l) => l.a === anodeNet || l.b === anodeNet);
      const onK = links.find((l) => l.a === cathodeNet || l.b === cathodeNet);
      const other = (l: { a: ResolvedNet; b: ResolvedNet }, n: ResolvedNet | null) => (l.a === n ? l.b : l.a);
      const resistorLink = onA ?? onK ?? null;
      const topNet = onA ? other(onA, anodeNet) : anodeNet;
      const bottomNet = !onA && onK ? other(onK, cathodeNet) : cathodeNet;
      let gpio: LedPath["gpio"] = null;
      const top = this.gpioOn(topNet), bottom = this.gpioOn(bottomNet);
      if (top?.part && top.pin) gpio = { board: top.part, pin: top.pin, key: top.key, sinks: false };
      else if (bottom?.part && bottom.pin) gpio = { board: bottom.part, pin: bottom.pin, key: bottom.key, sinks: true };
      out.push({ led, anodeNet, cathodeNet, resistor: resistorLink?.r ?? null, topNet, bottomNet, gpio });
    }
    return out;
  }

  /** Voltage at the top of an LED path: rail voltage, or the board's logic level for a GPIO. */
  sourceVolts(net: ResolvedNet | null, gpio: LedPath["gpio"]): Volts | null {
    if (gpio && !gpio.sinks) return this.logicVoltsOf(gpio.board);
    return net?.voltage ?? null;
  }

  /** Current a part draws: typical, else max; null when unknown. */
  currentOf(part: Part): { ma: number; which: "typical" | "max" } | null {
    if (part.current?.typicalMa != null) return { ma: part.current.typicalMa, which: "typical" };
    if (part.current?.maxMa != null) return { ma: part.current.maxMa, which: "max" };
    return null;
  }

  /** Parts that take their supply from `net` (power-in pin on it), excluding the part that provides it. */
  loadsOn(net: ResolvedNet): Part[] {
    return uniq(net.ends.filter((e) => e.part && has(e.pin, "power-in") && !has(e.pin, "power-out")).map((e) => e.part!));
  }
}
