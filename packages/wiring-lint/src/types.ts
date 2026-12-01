// Public types. The result shape follows CONTRACT.md exactly; the input shape is this package's own.

// ───────────────────────── Result (CONTRACT.md) ─────────────────────────

export type Severity = "info" | "warning" | "blocked";

export type Finding = {
  /** Stable id, kebab-case, never reused for a different meaning. e.g. "logic-level-mismatch" */
  ruleId: string;
  severity: Severity;
  /** What the finding is about: part refs, "REF.PIN", net names */
  affected: string[];
  /** One or two plain sentences a beginner can act on. In the requested locale. */
  message: string;
  /** The numbers that triggered it */
  evidence: string;
  /** What to do about it, when there is a standard fix */
  fix?: string;
};

export type RuleInfo = {
  id: string;
  title: string;
  /** Where the threshold or rule comes from (URL or citation). */
  source: string | null;
  /** true when no source exists and the threshold is our own assumption */
  assumption: boolean;
};

export type CheckResult = {
  findings: Finding[];
  summary: { blocked: number; warning: number; info: number };
  /**
   * Rules that could not run because the input lacked the data.
   * `needs` (extension, optional): input field paths that would let the rule run, e.g.
   * "parts[U1].pins[G7].maxCurrentMa", "nets[3V3].voltage", "supply.maxCurrentMa".
   */
  skipped: Array<{ ruleId: string; why: string; needs?: string[] }>;
};

export type CheckOptions = { locale?: "ko" | "en"; disable?: string[] };

// ───────────────────────── Input ─────────────────────────

/** Volts. */
export type Volts = number;
/** Milliamps. */
export type MilliAmps = number;

export type PartKind =
  | "board"          // the dev board (ESP32 / Arduino / Pico class)
  | "sensor"
  | "display"
  | "module"         // any other breakout
  | "led"            // bare LED (needs a series resistor)
  | "resistor"
  | "capacitor"
  | "diode"          // e.g. a flyback diode
  | "button"
  | "switch"
  | "motor"          // DC motor, servo, stepper (inductive)
  | "relay"          // bare relay coil (inductive)
  | "solenoid"       // inductive
  | "motor-driver"   // H-bridge / driver module
  | "regulator"      // LDO / buck / boost module
  | "battery"
  | "charger"
  | "load-cell"      // 4-wire strain-gauge bridge
  | "load-cell-amp"  // HX711-class bridge amplifier
  | "buzzer"
  | "other";

/**
 * What a pin is or can do. A pin may have several roles.
 *
 * Power:   power-in (consumes supply), power-out (provides a rail; set `voltage`), ground.
 * Signal capability on a board: gpio, input-only, adc, adc2, pwm, dac, strapping, flash, usb.
 * Fixed function on a module: digital-in, digital-out, analog-out, pwm-in,
 *   i2c-sda, i2c-scl, uart-tx, uart-rx, spi-sck, spi-mosi, spi-miso, spi-cs.
 * Bridge (load cell / amplifier): bridge-exc+, bridge-exc-, bridge-sig+, bridge-sig-.
 * Other: passive (resistor/LED leg), anode, cathode, nc (no connect).
 * unknown: the caller does not know what the pin does. Rules that depend on pin roles then put
 *   themselves in `skipped` for it instead of passing.
 */
export type PinRole =
  | "power-in" | "power-out" | "ground"
  | "gpio" | "input-only" | "adc" | "adc2" | "pwm" | "dac" | "strapping" | "flash" | "usb"
  | "digital-in" | "digital-out" | "analog-out" | "pwm-in"
  | "i2c-sda" | "i2c-scl" | "uart-tx" | "uart-rx"
  | "spi-sck" | "spi-mosi" | "spi-miso" | "spi-cs"
  | "bridge-exc+" | "bridge-exc-" | "bridge-sig+" | "bridge-sig-"
  | "passive" | "anode" | "cathode" | "nc" | "unknown";

export type Pin = {
  name: string;
  roles: PinRole[];
  /** Other names the same pin answers to, e.g. ["GPIO5", "D5"]. */
  aliases?: string[];
  /** For power-out pins: the rail voltage this pin provides. */
  voltage?: Volts;
  /** For GPIO: the most current the pin may source/sink. For power-out: the most the rail may deliver. */
  maxCurrentMa?: MilliAmps;
  /** The part cannot work unless this pin is connected. */
  required?: boolean;
  /** Free text shown in evidence, e.g. why the pin is a strapping pin. */
  note?: string;
  /** Wired on the board itself (on-board LED, button), not brought out to a header. */
  internal?: boolean;
};

export type I2cFacts = {
  /** 7-bit addresses the part can answer on, "0x3C" style. */
  addresses: string[];
  /** true when the address can be changed (jumper / pin). Default: addresses.length > 1. */
  selectable?: boolean;
  /**
   * Pull-up resistors fitted on the module.
   * false = the module has none; an object = it has them; omitted = unknown.
   */
  pullUps?: false | { ohms?: number; toVolts?: Volts };
};

export type BoardFacts = {
  /** Chip family. Enables family rules (e.g. ADC2 + Wi-Fi on classic ESP32). */
  family?: "esp32" | "esp32-s3" | "esp32-s2" | "esp32-c3" | "rp2040" | "avr" | "other";
  /** true when peripherals (I2C, UART, SPI, PWM) can be routed to any GPIO (ESP32 GPIO matrix). */
  anyPinMux?: boolean;
  /** Total current all GPIOs together may source/sink. */
  totalGpioCurrentMa?: MilliAmps;
  /** A datasheet point for a GPIO driven LOW: output-low voltage `volts` while sinking `ma` (e.g. ESP32-S3: 0.495 V at 28 mA, typical, maximum drive). */
  gpioLowLevel?: { volts: Volts; ma: MilliAmps };
};

export type Part = {
  ref: string;
  /** Human name shown first in messages, e.g. "무게 센서 앰프". REF / REF.PIN are still shown next to it. */
  label?: string;
  kind: PartKind;
  model?: string;
  /** Allowed supply voltage at the part's power-in pins. */
  supplyRange?: { min?: Volts; max?: Volts };
  /** Signal level the part's outputs drive high (usually its I/O supply). */
  logicVolts?: Volts;
  /**
   * Signal level the part's outputs follow its supply (true for e.g. HX711: DOUT follows VCC).
   * When true and `logicVolts` is unset, the logic level is the voltage of the net on its power-in pin.
   */
  logicFollowsSupply?: boolean;
  /** Like logicFollowsSupply, but the logic level follows this one power-in pin (e.g. HX711 breakouts with a separate VDD pin). */
  logicSupplyPin?: string;
  /** true: inputs survive a 5 V signal while powered at a lower voltage. false: they do not. Omitted: unknown. */
  fiveVoltTolerant?: boolean;
  current?: { typicalMa?: MilliAmps; maxMa?: MilliAmps };
  i2c?: I2cFacts;
  board?: BoardFacts;
  /** Motors, relays, solenoids. Default true for kinds motor/relay/solenoid. */
  inductive?: boolean;
  /** The module already has a flyback diode / driver (e.g. relay module with transistor and diode). */
  flybackBuiltIn?: boolean;
  /** The part can be driven straight from a GPIO (e.g. a relay *module* with its own transistor). */
  hasDriver?: boolean;
  /** Bare LEDs and similar: must have a resistor in series. Default true for kind "led". */
  needsSeriesResistor?: boolean;
  /** LED electrical data, used to compute the series resistor. */
  led?: { forwardVolts?: Volts; currentMa?: MilliAmps; maxCurrentMa?: MilliAmps };
  /** Resistor value. */
  resistor?: { ohms: number; watts?: number };
  /** Regulator / converter modules: output limit. Output pin must have role power-out + voltage. */
  regulator?: { maxCurrentMa?: MilliAmps; dropoutVolts?: Volts };
  /** Bridge amplifier analog supply (HX711: AVDD = VBG·(R1+R2)/R2, set by the module's resistors). */
  bridgeAmp?: { analogSupplyVolts?: Volts; headroomVolts?: Volts; /** Chip-only supply current, without the load-cell excitation. */ chipCurrentMa?: MilliAmps };
  pins: Pin[];
  /** Free text: where values came from, what is unverified. Never read by rules. */
  notes?: string[];
};

export type NetKind = "power" | "ground" | "signal";

export type Net = {
  name: string;
  kind?: NetKind;
  /** Rail voltage, if known. Overrides what the checker infers from power-out pins. */
  voltage?: Volts;
  /** "REF.PIN" strings. */
  members: string[];
};

export type Supply = {
  kind: "usb" | "battery" | "adapter" | "bench" | "other";
  voltage?: Volts;
  /** What the source can deliver. */
  maxCurrentMa?: MilliAmps;
  /** "REF.PIN" where the source enters (e.g. "U1.USB"), or the net name it drives. */
  feeds?: string;
};

export type FirmwareUse =
  | "digital-out" | "digital-in" | "adc" | "pwm" | "dac"
  | "i2c-sda" | "i2c-scl" | "uart-tx" | "uart-rx"
  | "spi-sck" | "spi-mosi" | "spi-miso" | "spi-cs"
  | "onewire" | "ground-low" | "power-high" | "other";

export type FirmwarePin = {
  /** "REF.PIN", e.g. "U1.G5". */
  pin: string;
  use: FirmwareUse;
  label?: string;
};

export type WiringInput = {
  /** Schema id, for forward compatibility. */
  schema?: "module-wiring-lint/1";
  parts: Part[];
  nets: Net[];
  supply?: Supply;
  firmware?: FirmwarePin[];
  /** Radios the firmware turns on. Needed for ADC2 + Wi-Fi. Omitted = unknown. */
  radios?: { wifi?: boolean; bluetooth?: boolean };
};
