// Resolved view of a WiringInput that every rule reads. Pure: built once per check() call.

import type { Net, NetKind, Part, Pin, PinRole, Volts, WiringInput } from "./types.js";

export type Endpoint = {
  /** As written in the net, e.g. "U1.G5". */
  raw: string;
  ref: string;
  pinName: string;
  part: Part | undefined;
  pin: Pin | undefined;
  /** "REF.PIN" using the pin's canonical name when resolved. */
  key: string;
};

export type ResolvedNet = {
  net: Net;
  name: string;
  kind: NetKind;
  ends: Endpoint[];
  /** Known rail voltage (explicit, from a power-out pin, or from the supply), else null. */
  voltage: Volts | null;
  /** Every distinct voltage claimed by power-out pins on this net. */
  claimedVoltages: Array<{ volts: Volts; by: string }>;
};

export const has = (pin: Pin | undefined, role: PinRole): boolean => !!pin && pin.roles.includes(role);
export const hasAny = (pin: Pin | undefined, roles: PinRole[]): boolean => !!pin && pin.roles.some((r) => roles.includes(r));

export const POWER_ROLES: PinRole[] = ["power-in", "power-out"];
export const BRIDGE_ROLES: PinRole[] = ["bridge-exc+", "bridge-exc-", "bridge-sig+", "bridge-sig-"];

export function findPin(part: Part | undefined, name: string): Pin | undefined {
  if (!part) return undefined;
  const exact = part.pins.find((p) => p.name === name || p.aliases?.includes(name));
  if (exact) return exact;
  const lower = name.toLowerCase();
  return part.pins.find((p) => p.name.toLowerCase() === lower || p.aliases?.some((a) => a.toLowerCase() === lower));
}

export function splitMember(member: string): { ref: string; pinName: string } {
  const dot = member.indexOf(".");
  if (dot < 0) return { ref: member, pinName: "" };
  return { ref: member.slice(0, dot), pinName: member.slice(dot + 1) };
}

export const isInductiveKind = (part: Part) => part.kind === "motor" || part.kind === "relay" || part.kind === "solenoid";
export const isInductive = (part: Part) => part.inductive ?? isInductiveKind(part);
export const needsSeriesResistor = (part: Part) => part.needsSeriesResistor ?? part.kind === "led";

export class Model {
  readonly input: WiringInput;
  readonly parts: Part[];
  readonly byRef = new Map<string, Part>();
  readonly nets: ResolvedNet[];
  /** key "REF.PIN" → nets the pin is on */
  readonly netsOfPin = new Map<string, ResolvedNet[]>();

  constructor(input: WiringInput) {
    this.input = input;
    this.parts = Array.isArray(input.parts) ? input.parts : [];
    for (const part of this.parts) if (!this.byRef.has(part.ref)) this.byRef.set(part.ref, part);
    const rawNets = Array.isArray(input.nets) ? input.nets : [];
    this.nets = rawNets.map((net) => this.resolveNet(net));
    for (const rn of this.nets) for (const end of rn.ends) {
      const list = this.netsOfPin.get(end.key) ?? [];
      if (!list.includes(rn)) list.push(rn);
      this.netsOfPin.set(end.key, list);
    }
    // Voltages from the supply entry point.
    const feeds = input.supply?.feeds;
    const sv = input.supply?.voltage;
    if (feeds && sv != null) {
      for (const rn of this.nets) {
        if (rn.voltage != null) continue;
        if (rn.name === feeds || rn.ends.some((e) => e.raw === feeds || e.key === feeds)) rn.voltage = sv;
      }
    }
  }

  private resolveNet(net: Net): ResolvedNet {
    const members = Array.isArray(net.members) ? net.members : [];
    const ends: Endpoint[] = members.map((raw) => {
      const { ref, pinName } = splitMember(raw);
      const part = this.byRef.get(ref);
      const pin = findPin(part, pinName);
      return { raw, ref, pinName, part, pin, key: `${ref}.${pin?.name ?? pinName}` };
    });
    const claimed: Array<{ volts: Volts; by: string }> = [];
    for (const e of ends) if (has(e.pin, "power-out") && e.pin!.voltage != null) claimed.push({ volts: e.pin!.voltage, by: e.key });
    const distinct = [...new Set(claimed.map((c) => c.volts))];
    const voltage = net.voltage ?? (distinct.length === 1 ? distinct[0]! : null);
    return { net, name: net.name, kind: net.kind ?? inferKind(ends), ends, voltage, claimedVoltages: claimed };
  }

  part(ref: string) { return this.byRef.get(ref); }
  netsOf(ref: string, pin: Pin): ResolvedNet[] { return this.netsOfPin.get(`${ref}.${pin.name}`) ?? []; }
  isConnected(ref: string, pin: Pin) { return this.netsOf(ref, pin).length > 0; }

  /** Nets that feed a part's power-in pins. */
  powerNetsOf(part: Part): ResolvedNet[] {
    return uniq(part.pins.filter((p) => has(p, "power-in")).flatMap((p) => this.netsOf(part.ref, p)));
  }
  groundNetsOf(part: Part): ResolvedNet[] {
    return uniq(part.pins.filter((p) => has(p, "ground")).flatMap((p) => this.netsOf(part.ref, p)));
  }
  /** The supply voltage a part receives (highest known voltage on its power-in nets), or null. */
  supplyVoltsOf(part: Part): Volts | null {
    const vs = this.powerNetsOf(part).map((n) => n.voltage).filter((v): v is number => v != null);
    return vs.length ? Math.max(...vs) : null;
  }
  /** The voltage a part's outputs swing to, or null when unknown. */
  logicVoltsOf(part: Part): Volts | null {
    if (part.logicVolts != null) return part.logicVolts;
    if (part.logicSupplyPin) {
      const pin = findPin(part, part.logicSupplyPin);
      const vs = pin ? this.netsOf(part.ref, pin).map((n) => n.voltage).filter((v): v is number => v != null) : [];
      return vs.length ? Math.max(...vs) : null;
    }
    if (part.logicFollowsSupply) return this.supplyVoltsOf(part);
    return null;
  }
  boards(): Part[] { return this.parts.filter((p) => p.kind === "board"); }
}

function inferKind(ends: Endpoint[]): NetKind {
  const ground = ends.some((e) => has(e.pin, "ground"));
  const power = ends.some((e) => hasAny(e.pin, POWER_ROLES));
  if (ground && !power) return "ground";
  if (power) return "power";
  return "signal";
}

export function uniq<T>(xs: T[]): T[] { return [...new Set(xs)]; }

export const fmtV = (v: number) => `${Number(v.toFixed(2))} V`;
export const fmtMa = (v: number) => `${Number(v.toFixed(1))} mA`;
export const fmtOhm = (v: number) => (v >= 1000 ? `${Number((v / 1000).toFixed(2))} kΩ` : `${Number(v.toFixed(0))} Ω`);
