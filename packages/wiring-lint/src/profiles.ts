// Ready-made part descriptions. Every value carries its source in `notes`; values that could not be
// verified against a primary document are left out (the rules then report `skipped`), or are marked
// ASSUMPTION in `notes` when leaving them out would make the most important check silent.
//
// Profiles are plain data: callers may copy and edit them freely.

import { SRC } from "./sources.js";
import type { Part, Pin, PinRole } from "./types.js";

const pin = (name: string, roles: PinRole[], extra: Partial<Pin> = {}): Pin => ({ name, roles, ...extra });

const ESP_33V_ASSUMPTION =
  "ASSUMPTION fiveVoltTolerant=false: the chip datasheet's I/O voltage table could not be opened in this build (espressif.com blocked by the network policy). The ESP Hardware Design Guidelines and ESP-IDF docs that were read do not state 5 V tolerance; treat GPIO as 3.3 V only until verified.";

// ───────────── ESP32 (classic) DevKit ─────────────
const ESP32_ADC1: Record<number, string> = { 32: "ADC1_CH4", 33: "ADC1_CH5", 34: "ADC1_CH6", 35: "ADC1_CH7", 36: "ADC1_CH0", 37: "ADC1_CH1", 38: "ADC1_CH2", 39: "ADC1_CH3" };
const ESP32_ADC2: Record<number, string> = { 0: "ADC2_CH1", 2: "ADC2_CH2", 4: "ADC2_CH0", 12: "ADC2_CH5", 13: "ADC2_CH4", 14: "ADC2_CH6", 15: "ADC2_CH3", 25: "ADC2_CH8", 26: "ADC2_CH9", 27: "ADC2_CH7" };
const ESP32_STRAP: Record<number, string> = { 0: "GPIO0 low at reset = serial bootloader", 2: "GPIO2 must be low/floating to enter the bootloader", 5: "strapping pin (see datasheet Boot Configurations)", 12: "MTDI: high at reset selects 1.8 V flash voltage — 3.3 V flash then browns out", 15: "MTDO: low at reset silences boot messages" };
const ESP32_GPIOS = [0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14, 15, 16, 17, 18, 19, 21, 22, 23, 25, 26, 27, 32, 33, 34, 35, 36, 37, 38, 39];

/** ESP32-WROOM/WROVER DevKit. Pin names "GPIOn" with aliases "Dn", "IOn", "Gn", "n". Set `psram` for WROVER (GPIO16/17 used by PSRAM). */
function esp32Devkit(ref: string, opts: { psram?: boolean } = {}): Part {
  const pins: Pin[] = ESP32_GPIOS.map((n) => {
    const roles: PinRole[] = ["gpio"];
    const notes: string[] = [];
    if (n >= 34) roles.splice(0, 1, "input-only");
    if (ESP32_ADC1[n]) roles.push("adc");
    if (ESP32_ADC2[n]) roles.push("adc2");
    if (n < 34) roles.push("pwm");
    if (ESP32_STRAP[n]) { roles.push("strapping"); notes.push(ESP32_STRAP[n]!); }
    if ((n >= 6 && n <= 11) || (opts.psram && (n === 16 || n === 17))) { roles.push("flash"); notes.push("SPI0/1: connected to the module's flash/PSRAM"); }
    if (n === 1) { roles.push("uart-tx"); notes.push("U0TXD, serial console / flashing"); }
    if (n === 3) { roles.push("uart-rx"); notes.push("U0RXD, serial console / flashing"); }
    if (n === 21) roles.push("i2c-sda");
    if (n === 22) roles.push("i2c-scl");
    const aliases = [`D${n}`, `IO${n}`, `G${n}`, `${n}`];
    if (n === 1) aliases.push("TX0", "TX");
    if (n === 3) aliases.push("RX0", "RX");
    if (n === 36) aliases.push("VP", "SVP");
    if (n === 39) aliases.push("VN", "SVN");
    return pin(`GPIO${n}`, roles, { aliases, ...(notes.length ? { note: notes.join("; ") } : {}) });
  });
  pins.push(pin("3V3", ["power-out"], { voltage: 3.3, aliases: ["3.3V", "3V"] }), pin("VIN", ["power-in"], { aliases: ["5V", "VBUS"] }), pin("GND", ["ground"], { aliases: ["G", "GND1", "GND2"] }));
  return {
    ref, kind: "board", model: "ESP32 DevKit (ESP32-WROOM-32 class)", logicVolts: 3.3, fiveVoltTolerant: false,
    board: { family: "esp32", anyPinMux: true },
    pins,
    notes: [
      `Pin table, input-only GPIO34–39, flash pins GPIO6–11 (16/17 with PSRAM), ADC1/ADC2 channels, TXD/RXD: ${SRC.espGpioEsp32}`,
      `Strapping pins GPIO0, GPIO2, GPIO5, MTDI (GPIO12), MTDO (GPIO15): ${SRC.espStrapping}; ${SRC.esptoolBoot}`,
      `PWM: LEDC output can be routed to any output-capable GPIO — ${SRC.espAnyPin}`,
      "Default I2C pins GPIO21 (SDA) / GPIO22 (SCL) are the Arduino-ESP32 convention; any GPIO can be used (GPIO matrix).",
      ESP_33V_ASSUMPTION,
      "Per-pin and 3V3-rail current limits not included: datasheet / board schematic not opened in this build.",
      "Header silk names differ between DevKit clones; check your board's pinout.",
    ],
  };
}

// ───────────── M5Stack ATOMS3 Lite (ESP32-S3FN8) ─────────────
const S3_ADC1: Record<number, string> = { 1: "ADC1_CH0", 2: "ADC1_CH1", 5: "ADC1_CH4", 6: "ADC1_CH5", 7: "ADC1_CH6", 8: "ADC1_CH7" };

function atomS3Lite(ref: string): Part {
  const g = (n: number, extra: Partial<Pin> = {}, more: PinRole[] = []) =>
    pin(`G${n}`, ["gpio", "pwm", ...(S3_ADC1[n] ? (["adc"] as PinRole[]) : []), ...more], { aliases: [`GPIO${n}`, `${n}`], ...extra });
  return {
    ref, kind: "board", model: "M5Stack ATOMS3 Lite (ESP32-S3FN8)", logicVolts: 3.3, fiveVoltTolerant: false,
    board: { family: "esp32-s3", anyPinMux: true },
    pins: [
      pin("3V3", ["power-out"], { voltage: 3.3, aliases: ["3.3V"] }),
      pin("5V", ["power-out"], { voltage: 5, note: "USB-C 5 V" }),
      pin("GND", ["ground"], { aliases: ["G"] }),
      g(1, { note: "Grove SCL (M5Unified external I2C)" }, ["i2c-scl"]),
      g(2, { note: "Grove SDA (M5Unified external I2C)" }, ["i2c-sda"]),
      g(5), g(6), g(7), g(8), g(38), g(39),
      pin("G35", ["gpio"], { aliases: ["GPIO35", "35", "LED"], internal: true, note: "on-board RGB LED (not on the header)" }),
      pin("G41", ["gpio"], { aliases: ["GPIO41", "41", "BTN"], internal: true, note: "on-board button (not on the header)" }),
    ],
    notes: [
      `Header pins G5–G8, G38, G39, 3V3, 5V, GND and the Grove port follow the vibe-forge part card (photo of the real board, 2026-11-27); Grove SCL G1 / SDA G2, RGB LED G35, button G41: ${SRC.m5unifiedAtomS3}; ${SRC.arduinoEsp32AtomS3}`,
      `ADC1 channels on GPIO1, 2, 5–8 and no ADC on GPIO38/39: ${SRC.espGpioEsp32s3}`,
      `None of the ESP32-S3 strapping pins (GPIO0, 3, 45, 46), USB pins (GPIO19/20) or flash pins (GPIO26–32) are on the header: ${SRC.espStrapping}; ${SRC.espGpioEsp32s3}`,
      `PWM: any output GPIO (GPIO matrix) — ${SRC.espAnyPin}`,
      ESP_33V_ASSUMPTION,
      "3V3 rail current limit and per-pin current limit not included: docs.m5stack.com and the ESP32-S3 datasheet were blocked in this build.",
    ],
  };
}

// ───────────── Arduino UNO R3 (ATmega328P) ─────────────
function arduinoUnoR3(ref: string): Part {
  const pwm = [3, 5, 6, 9, 10, 11];
  const pins: Pin[] = [];
  for (let n = 0; n <= 13; n++) {
    const roles: PinRole[] = ["gpio"];
    let note: string | undefined;
    if (pwm.includes(n)) roles.push("pwm");
    if (n === 0) { roles.push("uart-rx"); note = "RX, serial console / USB upload"; }
    if (n === 1) { roles.push("uart-tx"); note = "TX, serial console / USB upload"; }
    if (n === 10) roles.push("spi-cs");
    if (n === 11) roles.push("spi-mosi");
    if (n === 12) roles.push("spi-miso");
    if (n === 13) roles.push("spi-sck");
    pins.push(pin(`D${n}`, roles, { aliases: [`${n}`], maxCurrentMa: 20, ...(note ? { note } : {}) }));
  }
  for (let n = 0; n <= 5; n++) {
    const roles: PinRole[] = ["gpio", "adc"];
    if (n === 4) roles.push("i2c-sda");
    if (n === 5) roles.push("i2c-scl");
    pins.push(pin(`A${n}`, roles, { maxCurrentMa: 20, aliases: [`D${14 + n}`, `${14 + n}`, ...(n === 4 ? ["SDA"] : n === 5 ? ["SCL"] : [])] }));
  }
  pins.push(pin("5V", ["power-out"], { voltage: 5 }), pin("3.3V", ["power-out"], { voltage: 3.3, aliases: ["3V3"] }), pin("VIN", ["power-in"]), pin("GND", ["ground"], { aliases: ["GND1", "GND2", "GND3"] }));
  return {
    ref, kind: "board", model: "Arduino UNO R3", logicVolts: 5, fiveVoltTolerant: true, supplyRange: { min: 7, max: 12 },
    board: { family: "avr", anyPinMux: false },
    pins,
    notes: [
      `PWM pins, A0–A5, I2C on A4/A5, SPI on D10–D13: ${SRC.arduinoAvrVariant}`,
      `DC current per I/O pin 20 mA (set as maxCurrentMa on D0–D13, A0–A5), VIN 7–12 V nominal (supplyRange, applies to the VIN pin), I/O 5 V: ${SRC.arduinoUnoTechSpecs}`,
      "Not included: the 3.3 V pin and 5 V pin current limits and the ATmega328P absolute maximum / total-port limits (the ATmega328P datasheet could not be opened; the Arduino tech specs do not list them).",
    ],
  };
}

// ───────────── Raspberry Pi Pico (RP2040) ─────────────
function raspberryPiPico(ref: string): Part {
  const pins: Pin[] = [];
  for (const n of [...Array(23).keys(), 26, 27, 28]) {
    const roles: PinRole[] = ["gpio"];
    if (n >= 26) roles.push("adc");
    if (n === 4) roles.push("i2c-sda");
    if (n === 5) roles.push("i2c-scl");
    if (n === 0) roles.push("uart-tx");
    if (n === 1) roles.push("uart-rx");
    pins.push(pin(`GP${n}`, roles, { aliases: [`GPIO${n}`, `${n}`] }));
  }
  pins.push(pin("3V3", ["power-out"], { voltage: 3.3, aliases: ["3V3(OUT)", "3V3_OUT"] }), pin("VBUS", ["power-out"], { voltage: 5 }), pin("VSYS", ["power-in"]), pin("GND", ["ground"]));
  return {
    ref, kind: "board", model: "Raspberry Pi Pico (RP2040)", logicVolts: 3.3, fiveVoltTolerant: false, supplyRange: { min: 2, max: 5 },
    board: { family: "rp2040" },
    pins,
    notes: [
      `ADC on GPIO26–28 and default UART0/I2C0 pins: ${SRC.picoSdk}`,
      `VSYS 2–5 V (supplyRange, applies to VSYS): ${SRC.picoDocs}`,
      "pico-sdk gpio.h lists programmable drive strengths of 2/4/8/12 mA \"nominal\"; that is a drive setting, not an absolute limit, so no maxCurrentMa is set.",
      "PWM capability per pin, I2C/SPI pin options, 3V3(OUT) current limit and GPIO 5 V tolerance: the Pico/RP2040 datasheets (datasheets.raspberrypi.com) could not be opened in this build. pwm roles are therefore NOT set; anyPinMux is left unknown.",
      "ASSUMPTION fiveVoltTolerant=false (not verified in this build).",
    ],
  };
}

// ───────────── HX711 breakouts ─────────────
const HX711_NOTES = [
  `VSUP 2.7–5.5 V (pin 1), DVDD 2.6–5.5 V; DVDD "should be the same power supply as the MCU"; AVDD = 1.25 V × (R1+R2)/R2, at least 100 mV below VSUP: ${SRC.hx711Datasheet}`,
  "Chip current (≈1.4 mA analog incl. regulator + 0.1 mA digital) does not include the load-cell excitation current, so `current` is left unset.",
];

/** Common green HX711 module with one VCC pin (VSUP and DVDD tied). `analogSupplyVolts` = its AVDD setting, if you measured / read it. */
function hx711Module(ref: string, opts: { analogSupplyVolts?: number } = {}): Part {
  return {
    ref, kind: "load-cell-amp", model: "HX711 module (single VCC)",
    supplyRange: { min: 2.7, max: 5.5 }, logicFollowsSupply: true,
    ...(opts.analogSupplyVolts != null ? { bridgeAmp: { analogSupplyVolts: opts.analogSupplyVolts, headroomVolts: 0.1 } } : {}),
    pins: [
      pin("VCC", ["power-in"], { required: true, aliases: ["VDD"] }), pin("GND", ["ground"], { required: true }),
      pin("DT", ["digital-out"], { required: true, aliases: ["DOUT", "DAT"] }), pin("SCK", ["digital-in"], { required: true, aliases: ["PD_SCK", "CLK"] }),
      pin("E+", ["bridge-exc+"], { required: true, aliases: ["RED"] }), pin("E-", ["bridge-exc-"], { required: true, aliases: ["BLK"] }),
      pin("A-", ["bridge-sig-"], { required: true }), pin("A+", ["bridge-sig+"], { required: true }),
      pin("B-", ["bridge-sig-"]), pin("B+", ["bridge-sig+"]),
    ],
    notes: [...HX711_NOTES, "The AVDD divider of generic modules is not documented; it is left unknown unless you pass analogSupplyVolts (bridge-amp-headroom is then skipped)."],
  };
}

/** SparkFun HX711 breakout: separate VCC (analog/VSUP) and VDD (digital/DVDD); AVDD ≈ 4.30 V from 20 kΩ / 8.2 kΩ. */
function sparkfunHx711(ref: string): Part {
  return {
    ref, kind: "load-cell-amp", model: "SparkFun HX711 breakout",
    supplyRange: { min: 2.7, max: 5.5 }, logicSupplyPin: "VDD",
    bridgeAmp: { analogSupplyVolts: Number((1.25 * (20 + 8.2) / 8.2).toFixed(2)), headroomVolts: 0.1 },
    pins: [
      pin("VCC", ["power-in"], { required: true, note: "VSUP (analog regulator supply)" }), pin("VDD", ["power-in"], { required: true, note: "DVDD (logic, same as the MCU)" }),
      pin("GND", ["ground"], { required: true }),
      pin("DAT", ["digital-out"], { required: true, aliases: ["DT", "DOUT"] }), pin("CLK", ["digital-in"], { required: true, aliases: ["SCK", "PD_SCK"] }),
      pin("RED", ["bridge-exc+"], { required: true, aliases: ["E+"] }), pin("BLK", ["bridge-exc-"], { required: true, aliases: ["E-"] }),
      pin("WHT", ["bridge-sig+"], { required: true, aliases: ["A+"] }), pin("GRN", ["bridge-sig-"], { required: true, aliases: ["A-"] }),
      pin("YLW", ["passive"], { note: "shield" }), pin("B+", ["bridge-sig+"]), pin("B-", ["bridge-sig-"]),
    ],
    notes: [...HX711_NOTES, `Pins and AVDD: ${SRC.sparkfunHx711}; wire colours: ${SRC.sparkfunLoadCellColours}`],
  };
}

/** 4-wire load cell. Colour convention: SparkFun readme (white = signal+) by default; pass whiteIs "sig-" for cells documented the other way. */
function loadCell4Wire(ref: string, opts: { whiteIs?: "sig+" | "sig-" } = {}): Part {
  const white: PinRole = opts.whiteIs === "sig-" ? "bridge-sig-" : "bridge-sig+";
  const green: PinRole = white === "bridge-sig+" ? "bridge-sig-" : "bridge-sig+";
  return {
    ref, kind: "load-cell", model: "4-wire load cell",
    pins: [pin("RED", ["bridge-exc+"], { required: true }), pin("BLK", ["bridge-exc-"], { required: true }), pin("WHT", [white], { required: true }), pin("GRN", [green], { required: true })],
    notes: [`Red E+, Black E−; white/green signal pair varies by maker: ${SRC.sparkfunLoadCellColours}`],
  };
}

function led(ref: string, opts: { forwardVolts?: number; currentMa?: number; maxCurrentMa?: number } = {}): Part {
  return { ref, kind: "led", model: "LED", led: opts, pins: [pin("A", ["anode"], { aliases: ["+", "anode"] }), pin("K", ["cathode"], { aliases: ["C", "-", "cathode"] })], notes: ["Forward voltage and current depend on colour and model: take them from the LED's datasheet."] };
}

function resistor(ref: string, ohms: number, watts?: number): Part {
  return { ref, kind: "resistor", resistor: { ohms, ...(watts != null ? { watts } : {}) }, pins: [pin("1", ["passive"]), pin("2", ["passive"])] };
}

export const profiles = { esp32Devkit, atomS3Lite, arduinoUnoR3, raspberryPiPico, hx711Module, sparkfunHx711, loadCell4Wire, led, resistor };
