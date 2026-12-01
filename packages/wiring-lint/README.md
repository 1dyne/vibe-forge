# module-wiring-lint

Checks the wiring of maker-level electronics — a dev board (ESP32 / Arduino / Pico class) connected to
breakout modules (sensors, displays, HX711, motor drivers, LEDs, batteries) — and reports mistakes
**before** anyone buys parts or plugs anything in.

- Pure TypeScript, ESM, no runtime dependencies, no Node-only APIs: runs the same in a browser, a Next.js route and Node 22.
- JSON in, JSON out. No I/O, no clock, no randomness, no AI.
- Follows the shared checker contract in [`CONTRACT.md`](CONTRACT.md) (result shape, severities, honesty rules).
- Messages in Korean (default, 존댓말 해요체) and English, written for people with no hardware background.
- MIT licence.

```ts
import { checkWiring, profiles, RULES } from "module-wiring-lint";

const result = checkWiring({
  parts: [profiles.esp32Devkit("U1"), profiles.led("D1", { forwardVolts: 2, maxCurrentMa: 20 }), profiles.resistor("R1", 47)],
  nets: [
    { name: "LED", members: ["U1.GPIO4", "R1.1"] },
    { name: "A", members: ["R1.2", "D1.A"] },
    { name: "GND", members: ["D1.K", "U1.GND"] },
  ],
}, { locale: "ko" });
// result.findings[0] → { ruleId: "led-resistor-value", severity: "blocked",
//   message: "47 Ω 저항이면 D1에 약 27.7 mA가 흘러서 최대 20 mA를 넘어요. LED가 타요.",
//   evidence: "D1: (3.3 V − Vf 2 V) / 47 Ω = 27.7 mA; LED max 20 mA", fix: "약 65 Ω 이상 저항을 써 주세요." }
```

`checkWiring(input, options?) → CheckResult` · `RULES: RuleInfo[]` · `profiles` (ready-made board/module data) · all types.
Options: `{ locale?: "ko" | "en"; disable?: string[] }`.

## Severity (from CONTRACT.md)

| severity | meaning | Dalgrak does |
|---|---|---|
| `blocked` | as designed it damages a part, cannot be built, or cannot work | refuses to save |
| `warning` | likely trouble; someone should look | saves, shows it |
| `info` | worth knowing | nothing |

**A missing value is never a pass.** When a rule needs a number the input does not have, it adds an entry to
`skipped` (`{ ruleId, why }`) instead of guessing. A rule may still report when the *known* part of a sum already
exceeds a limit (e.g. two known loads already exceed the rail even though a third is unknown).

## Input schema (`WiringInput`, schema id `module-wiring-lint/1`)

All types are exported from the package (`src/types.ts`). Units: volts (V) and milliamps (mA).

```ts
type WiringInput = {
  schema?: "module-wiring-lint/1";
  parts: Part[];
  nets: Net[];                 // who is wired to whom
  supply?: Supply;             // what powers the whole thing
  firmware?: FirmwarePin[];    // optional: which GPIO the firmware uses for what
  radios?: { wifi?: boolean; bluetooth?: boolean }; // needed for ADC2 + Wi-Fi; omitted = unknown
};

type Net = {
  name: string;
  kind?: "power" | "ground" | "signal"; // inferred from the pins when omitted
  voltage?: number;                     // rail voltage; otherwise taken from a power-out pin or the supply
  members: string[];                    // "REF.PIN", e.g. "U1.G5", "HX1.VCC" (pin name or alias)
};

type Supply = { kind: "usb" | "battery" | "adapter" | "bench" | "other"; voltage?: number; maxCurrentMa?: number;
                feeds?: string /* "REF.PIN" or net name the source drives */ };

type FirmwarePin = { pin: string /* "REF.PIN" */; use: FirmwareUse; label?: string };
type FirmwareUse = "digital-out" | "digital-in" | "adc" | "pwm" | "dac" | "i2c-sda" | "i2c-scl" | "uart-tx" | "uart-rx"
  | "spi-sck" | "spi-mosi" | "spi-miso" | "spi-cs" | "onewire" | "ground-low" | "power-high" | "other";
```

### `Part`

| field | type | meaning |
|---|---|---|
| `ref` | string | unique name used in nets (`U1`, `HX1`) |
| `label` | string? | human name shown first in messages as `Label [REF.PIN]` (e.g. `HX711 앰프 [HX1.GND]`); `evidence` and `affected` keep plain ids |
| `kind` | `board` `sensor` `display` `module` `led` `resistor` `capacitor` `diode` `button` `switch` `motor` `relay` `solenoid` `motor-driver` `regulator` `battery` `charger` `load-cell` `load-cell-amp` `buzzer` `other` | what it is; `motor`/`relay`/`solenoid` are inductive, `led` needs a series resistor |
| `model` | string? | shown in evidence |
| `supplyRange` | `{ min?, max? }` | allowed voltage on its `power-in` pins (datasheet) |
| `logicVolts` | number? | level its outputs drive high |
| `logicFollowsSupply` | boolean? | outputs follow the supply on its `power-in` pin (e.g. HX711 single-VCC module) |
| `logicSupplyPin` | string? | outputs follow this one power-in pin (e.g. SparkFun HX711 `VDD`) |
| `fiveVoltTolerant` | boolean? | `true` inputs survive 5 V, `false` they do not, omitted = unknown (→ skipped) |
| `current` | `{ typicalMa?, maxMa? }` | what it draws (typical preferred for budgets) |
| `i2c` | `{ addresses: string[]; selectable?: boolean; pullUps?: false \| { ohms?, toVolts? } }` | 7-bit addresses; `pullUps: false` = none fitted, omitted = unknown |
| `board` | `{ family?: "esp32" \| "esp32-s3" \| "esp32-s2" \| "esp32-c3" \| "rp2040" \| "avr" \| "other"; anyPinMux?: boolean; totalGpioCurrentMa? }` | board-only facts; `anyPinMux` = peripherals can be routed to any GPIO |
| `inductive` | boolean? | default true for motor/relay/solenoid |
| `flybackBuiltIn` | boolean? | module already has a flyback diode |
| `hasDriver` | boolean? | may be driven straight from a GPIO (relay *module*, hobby servo) |
| `needsSeriesResistor` | boolean? | default true for `led` |
| `led` | `{ forwardVolts?, currentMa?, maxCurrentMa? }` | for the series-resistor calculation |
| `resistor` | `{ ohms, watts? }` | resistor value (pins `1`, `2`) |
| `regulator` | `{ maxCurrentMa?, dropoutVolts? }` | regulator output limit (output pin: `power-out` + `voltage`) |
| `bridgeAmp` | `{ analogSupplyVolts?, headroomVolts? }` | HX711-class AVDD setting; headroom default 0.1 V (datasheet) |
| `pins` | `Pin[]` | see below |
| `notes` | string[]? | provenance; never read by rules |

### `Pin`

| field | meaning |
|---|---|
| `name`, `aliases?` | printed name and other names (`GPIO5`, `D5`, `5`) |
| `roles` | one or more of the roles below |
| `voltage?` | for `power-out`: the rail voltage it provides |
| `maxCurrentMa?` | GPIO: per-pin limit. `power-out`: rail limit |
| `required?` | the part cannot work if this pin is unconnected |
| `internal?` | on-board only (on-board LED/button), not on a header |
| `note?` | shown in evidence (e.g. why a pin is a strapping pin) |

Pin roles:

- power: `power-in` (consumes), `power-out` (provides a rail), `ground`
- board pin capability: `gpio`, `input-only`, `adc`, `adc2`, `pwm`, `dac`, `strapping`, `flash`, `usb`
- module pin function: `digital-in`, `digital-out`, `analog-out`, `pwm-in`, `i2c-sda`, `i2c-scl`, `uart-tx`, `uart-rx`, `spi-sck`, `spi-mosi`, `spi-miso`, `spi-cs`
- load cell / bridge amplifier: `bridge-exc+`, `bridge-exc-`, `bridge-sig+`, `bridge-sig-`
- other: `passive`, `anode`, `cathode`, `nc`
- `unknown`: you do not know what the pin does. Every rule that depends on pin roles then lists that pin in `skipped` (with `needs: ["parts[REF].pins[PIN].roles"]`) instead of passing, and one `part-data-unknown` info finding names the parts that were too unknown to check (also parts with no pins at all).

What a board pin is *asked to do* comes from the firmware assignment and from the module pin at the other end of
its net (a module `analog-out` needs an ADC, a module `digital-in` needs an output, …).

## Result

The `CheckResult` of [`CONTRACT.md`](CONTRACT.md): `findings[]` (sorted blocked → warning → info),
`summary`, `skipped[]`. One compatible extension: each skipped entry may carry `needs?: string[]`, the input field paths
that would let the rule run, so a caller can group "what to tell us so this can be checked". Paths use names, not indexes:
`parts[U1].pins[G7].maxCurrentMa`, `parts[HX1].bridgeAmp.analogSupplyVolts`, `parts[S1].fiveVoltTolerant`,
`nets[3V3].voltage`, `supply.maxCurrentMa`, `radios.wifi`. Entries with the same rule and reason are merged and their `needs` unioned. `evidence` is technical and language-neutral (numbers, pin names); `message` and `fix` are localised.

## Rules

44 rules, one file each in `src/rules/`, one test file each in `test/` (a passing and a failing case at least).
`RULES` exports the same list at runtime.

| # | id | title | severity | source |
|---|---|---|---|---|
| 1 | `duplicate-ref` | Two parts share one reference name | blocked | Input consistency: "REF.PIN" must point at exactly one part |
| 2 | `unknown-pin` | Net refers to a part or pin that does not exist | blocked | Input consistency: every "REF.PIN" must name a listed part and one of its pins |
| 3 | `pin-multiple-nets` | One pin listed in two different nets | blocked / warning | A physical pin is one electrical node; two nets that share a pin are really one net, which joins signals that were meant to be separate |
| 4 | `single-member-net` | Net with only one pin (wire goes nowhere) | warning | aklofas/kicad-happy (MIT) analyzer methodology §10.1–10.2: single-pin nets, multi-driver nets, I2C pull-up check, UART TX/RX pairing — skills/kicad/scripts/methodology_schematic.md (rule ideas only; no code copied) ("single-pin nets") |
| 5 | `required-pin-unconnected` | A pin the part needs is not connected | blocked | Pins marked `required` in the part data (from its datasheet / module documentation) |
| 6 | `supply-voltage-range` | Supply voltage outside the part's allowed range | blocked (over) / warning (under) | Each part's own supply range (`supplyRange`, from its datasheet) compared with the rail voltage on its power-in pins |
| 7 | `power-rail-mixing` | Two different supply voltages joined on one net | blocked | Circuit basics: a supply rail joined straight to ground is a short circuit; two rails at different voltages joined together are a short between the two sources |
| 8 | `power-ground-short` | Supply pin and ground pin on the same net (short circuit) | blocked / warning | Circuit basics: a supply rail joined straight to ground is a short circuit; two rails at different voltages joined together are a short between the two sources |
| 9 | `power-without-ground` | Part has supply but no ground connection (or ground but no supply) | blocked / warning | Circuit basics: a supply rail joined straight to ground is a short circuit; two rails at different voltages joined together are a short between the two sources (current needs a return path) |
| 10 | `no-common-ground` | Parts that share signals do not share a ground | blocked | Circuit basics: a supply rail joined straight to ground is a short circuit; two rails at different voltages joined together are a short between the two sources (a logic level is measured against ground, so connected parts need one common ground) |
| 11 | `ground-via-gpio` | Module ground or supply taken from a GPIO pin | warning | **assumption** — no published threshold |
| 12 | `output-on-power-net` | Signal pin tied to a supply or ground rail | blocked | Circuit basics: a supply rail joined straight to ground is a short circuit; two rails at different voltages joined together are a short between the two sources (an output driving against a rail is a short) |
| 13 | `logic-level-mismatch` | Signal driven above the receiving part's logic voltage (e.g. 5 V output into a 3.3 V-only input) | blocked | Each part's `logicVolts` and `fiveVoltTolerant` (from its datasheet). Inputs that are not 5 V tolerant may only take up to their own supply level. |
| 14 | `logic-high-too-low` | Signal high level may be too low for the receiver (e.g. 3.3 V into a 5 V part) | warning | **assumption** — Threshold 0.7 × receiver supply is the common CMOS input-high level; the exact VIH is in each receiver's datasheet |
| 15 | `output-contention` | Two outputs drive the same signal net | blocked | aklofas/kicad-happy (MIT) analyzer methodology §10.1–10.2: single-pin nets, multi-driver nets, I2C pull-up check, UART TX/RX pairing — skills/kicad/scripts/methodology_schematic.md (rule ideas only; no code copied) ("output-to-output shorts") |
| 16 | `i2c-sda-scl-swapped` | SDA wired to SCL (I2C lines swapped) | blocked | I2C is a two-wire bus: SDA (data) and SCL (clock) must each go to the same-named pin on every device; every device on one bus needs a distinct 7-bit address |
| 17 | `i2c-missing-pullup` | I2C line without pull-up resistors | warning | ESP-IDF I2C driver docs: pull-ups are required on SCL and SDA; "The recommended value for pull-up resistors usually ranges from 1 kΩ to 10 kΩ … not less than 1 kΩ"; internal pull-ups are "not strong enough" — docs/en/api-reference/peripherals/i2c.rst, github.com/espressif/esp-idf @63cfb03 |
| 18 | `i2c-pullup-overvoltage` | I2C pulled up to a higher voltage than a device on the bus can take | blocked | I2C lines are open-drain, so the bus high level equals the pull-up voltage; compared with each device's `logicVolts` / `fiveVoltTolerant` |
| 19 | `i2c-pullup-value` | I2C pull-up resistance too low for a 3 mA sink, or above 10 kΩ (all pull-ups on the line in parallel) | warning | NXP UM10204 I2C-bus specification Rev. 7.0 (1 October 2021), Table 9: VOL1 max 0.4 V and IOL min 3 mA at VOL = 0.4 V (Standard-/Fast-mode); §7.1 Pull-up resistor sizing: Rp(min) is set by "the specified minimum sink current of 3 mA for Standard-mode and Fast-mode", Rp(max) = tr / (0.8473 × Cb) — https://www.nxp.com/docs/en/user-guide/UM10204.pdf (accessed 2026-12-01); upper bound and fallback lower bound: ESP-IDF I2C driver docs: pull-ups are required on SCL and SDA; "The recommended value for pull-up resistors usually ranges from 1 kΩ to 10 kΩ … not less than 1 kΩ"; internal pull-ups are "not strong enough" — docs/en/api-reference/peripherals/i2c.rst, github.com/espressif/esp-idf @63cfb03 |
| 20 | `i2c-address-conflict` | Two I2C devices on one bus with the same address | blocked / warning | I2C is a two-wire bus: SDA (data) and SCL (clock) must each go to the same-named pin on every device; every device on one bus needs a distinct 7-bit address |
| 21 | `uart-not-crossed` | UART TX wired to TX or RX to RX (not crossed) | blocked | UART: one side's TX (transmit) goes to the other side's RX (receive); TX to TX or RX to RX carries no data; aklofas/kicad-happy (MIT) analyzer methodology §10.1–10.2: single-pin nets, multi-driver nets, I2C pull-up check, UART TX/RX pairing — skills/kicad/scripts/methodology_schematic.md (rule ideas only; no code copied) |
| 22 | `spi-role-mismatch` | SPI pins with different roles joined (e.g. MOSI to MISO, SCK to CS) | blocked | SPI: SCK to SCK, MOSI (controller out) to MOSI/SDI, MISO (controller in) to MISO/SDO, one CS per device |
| 23 | `peripheral-pin-capability` | I2C / UART / SPI wired to a board pin that does not have that function | blocked (fixed-pin board) / info (any-pin board) | ArduinoCore-avr variants/standard/pins_arduino.h: PWM on D3, D5, D6, D9, D10, D11; SDA = A4 (18), SCL = A5 (19); SPI SS 10, MOSI 11, MISO 12, SCK 13 — github.com/arduino/ArduinoCore-avr @11b9130; ESP-IDF GPIO & RTC GPIO: "peripheral output signals can be routed to any IO pins" (GPIO matrix) — docs/en/api-reference/peripherals/gpio/esp32.inc, esp32s3.inc |
| 24 | `adc-pin-capability` | Analog reading on a pin without an ADC | blocked | The board's own pin table (pins marked `adc` / `adc2`), e.g. ESP-IDF GPIO tables, ArduinoCore-avr A0–A7, pico-sdk GPIO26–29 |
| 25 | `pwm-pin-capability` | PWM needed on a pin without PWM | warning | The board's own pin table (pins marked `pwm`), e.g. ArduinoCore-avr digitalPinHasPWM (D3, D5, D6, D9, D10, D11); ESP32 LEDC can use any output GPIO (GPIO matrix) |
| 26 | `input-only-pin-output` | Output (or I2C) on an input-only pin | blocked | Espressif ESP-IDF Programming Guide, GPIO & RTC GPIO, ESP32 pin table and notes (SPI0/1, GPI, TXD/RXD, ADC2) — docs/en/api-reference/peripherals/gpio/esp32.inc, github.com/espressif/esp-idf @63cfb03 — "GPIO34-39 can only be set as input mode and do not have software-enabled pullup or pulldown functions" |
| 27 | `strapping-pin-use` | Boot strapping pin used for wiring | warning | Espressif ESP Hardware Design Guidelines, Schematic Checklist › Strapping Pins (ESP32: GPIO0, GPIO2, GPIO5, MTDI, MTDO; ESP32-S3: GPIO0, GPIO3, GPIO45, GPIO46) — docs/en/schematic-checklist.rst, github.com/espressif/esp-hardware-design-guidelines @c327cb9; esptool documentation, Boot Mode Selection (GPIO0 low = serial bootloader; ESP32 MTDI/GPIO12 high selects 1.8 V flash) — docs/en/advanced-topics/boot-mode-selection.rst, github.com/espressif/esptool |
| 28 | `flash-pin-use` | Pin reserved for the on-module flash / PSRAM is used | blocked | Espressif ESP-IDF Programming Guide, GPIO & RTC GPIO, ESP32 pin table and notes (SPI0/1, GPI, TXD/RXD, ADC2) — docs/en/api-reference/peripherals/gpio/esp32.inc, github.com/espressif/esp-idf @63cfb03; Espressif ESP-IDF Programming Guide, GPIO & RTC GPIO, ESP32-S3 pin table and notes (SPI0/1, USB-JTAG) — docs/en/api-reference/peripherals/gpio/esp32s3.inc, github.com/espressif/esp-idf @63cfb03 |
| 29 | `usb-pin-use` | USB data pin used as GPIO | warning | Espressif ESP-IDF Programming Guide, GPIO & RTC GPIO, ESP32-S3 pin table and notes (SPI0/1, USB-JTAG) — docs/en/api-reference/peripherals/gpio/esp32s3.inc, github.com/espressif/esp-idf @63cfb03 — "GPIO19 and GPIO20 are used by USB-JTAG by default. If they are reconfigured to operate as normal GPIOs, USB-JTAG functionality will be disabled." |
| 30 | `console-uart-pin-use` | Serial-console / upload UART pins (TX0/RX0) used for wiring | info | Espressif ESP-IDF Programming Guide, GPIO & RTC GPIO, ESP32 pin table and notes (SPI0/1, GPI, TXD/RXD, ADC2) — docs/en/api-reference/peripherals/gpio/esp32.inc, github.com/espressif/esp-idf @63cfb03 — "TXD & RXD are usually used for flashing and debugging" |
| 31 | `adc2-wifi-conflict` | ADC2 pin read while Wi-Fi is on (ESP32 family) | blocked (ESP32) / warning (S2/S3) | ESP-IDF GPIO notes (ESP32): "ADC2 pins cannot be used when Wi-Fi is used"; ESP-IDF ADC Oneshot › Hardware Limitations (ESP32/ESP32-S2/ESP32-S3): "ADC2 is also used by Wi-Fi"; ESP Hardware Design Guidelines ESP32-S3 ADC: "ADC1 is recommended for use" |
| 32 | `firmware-pin-conflict` | One pin given two different jobs in the firmware | blocked | A GPIO has one function at a time |
| 33 | `firmware-wiring-mismatch` | Firmware pin use does not match the wiring | warning / info | Pin direction: an input needs something that drives it; an output must not face another output |
| 34 | `gpio-overcurrent` | Current through one GPIO pin above the pin's limit | blocked | The board pin's `maxCurrentMa` (from the chip datasheet) vs. loads computed by Ohm's law: I = (V_supply − V_forward) / R; P = I²·R |
| 35 | `rail-overcurrent` | Total load on a board rail or regulator output above its limit | blocked / info (> 80 %) | The rail pin's / regulator's `maxCurrentMa` (from its datasheet) vs. the sum of each load's `current` |
| 36 | `supply-overcurrent` | Total current of all parts above what the supply can deliver | blocked | `supply.maxCurrentMa` vs. the sum of every part's `current` (including the board) |
| 37 | `inductive-load-on-gpio` | Motor, relay or solenoid driven straight from a GPIO pin | blocked | **assumption** — no published threshold |
| 38 | `inductive-load-no-flyback` | Coil or motor without a flyback diode | warning | **assumption** — no published threshold |
| 39 | `motor-on-board-rail` | Motor powered from the dev board's own supply pin | warning | **assumption** — no published threshold |
| 40 | `led-no-series-resistor` | LED (or similar) without a series resistor | blocked | Ohm's law: I = (V_supply − V_forward) / R; P = I²·R — with no resistor nothing limits the current |
| 41 | `led-resistor-value` | LED series resistor gives too much (or too little) current | blocked / warning / info | Ohm's law: I = (V_supply − V_forward) / R; P = I²·R; LED limits from the part's `led.maxCurrentMa` / `led.currentMa` |
| 42 | `bridge-amp-headroom` | Load-cell amplifier supply too low for its excitation regulator (HX711 AVDD headroom) | warning | HX711 datasheet (Avia Semiconductor), SparkFun copy: pin 1 "VSUP … Regulator supply: 2.7 ~ 5.5V", pin 16 "DVDD … Digital supply: 2.6 ~ 5.5V", Power Supply Options: "This voltage should be designed with a minimum of 100mV below VSUP voltage" — https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/hx711_english.pdf (accessed 2026-12-01). This copy writes VAVDD = VBG·(R1+R2)/R1 while the GitHub copy writes /R2: the resistor labels differ, the circuit does not (AVDD = 1.25 V × (Rtop + Rbottom) / Rbottom).; SparkFun HX711 breakout schematic: R1 20 kΩ (AVDD–VFB), R2 8.2 kΩ (VFB–GND) → AVDD = 1.25·28.2/8.2 ≈ 4.30 V; separate VCC (VSUP) and VDD (DVDD) pins — hardware/SparkFun_HX711_Load_Cell.sch, github.com/sparkfun/HX711-Load-Cell-Amplifier @38228f8 |
| 43 | `load-cell-wiring` | Load-cell wires on the wrong amplifier terminals (E+/E−/A+/A−) | blocked / warning / info | SparkFun Load Cell Amplifier - HX711 product page: "Operation Voltage: 2.7V--5V", "Operation Current: < 1.5mA", wire colours "Red (Excitation+ or VCC)", "Black (Excitation- or GND)", "White (Amplifier-, Signal- or Output-)", "Green (A+, S+ or O+)", "Analog and digital supply lines have been decoupled" — https://www.sparkfun.com/products/13879 (accessed 2026-12-01); Avia Semiconductor HX711 datasheet V2.0, Pin Description (VSUP 2.7–5.5 V, DVDD 2.6–5.5 V), Table 2, Power Supply Options ("VAVDD = VBG·(R1+R2)/R2 … should be designed with a minimum of 100 mV below VSUP"; "DVDD should be the same power supply as the MCU") — copy at github.com/sparkfun/HX711-Load-Cell-Amplifier datasheets/hx711F_EN.pdf |
| 44 | `part-data-unknown` | Parts too little is known about to check | info | Input completeness: pins marked `unknown` (or a part with no pins) cannot be checked; rules that need pin roles list them in `skipped` instead of passing |

## Board and module profiles

`profiles.*(ref, opts?)` returns plain `Part` data you can copy and edit. Each profile's `notes` say where every value came from.

| profile | what is in it | what is deliberately missing |
|---|---|---|
| `esp32Devkit(ref, { psram? })` | GPIO0–39 table, input-only 34–39, flash 6–11 (+16/17 with PSRAM), ADC1/ADC2, strapping 0/2/5/12/15, TX0/RX0; all GPIO 1200 mA; not 5 V tolerant (datasheet) | per-pin maxima; 3V3 limit (depends on the clone's regulator) |
| `atomS3Lite(ref)` | header G5–G8, G38, G39, 3V3, 5V, GND; Grove G1/G2; ADC1 on 1, 2, 5–8; internal G35 (RGB LED), G41 (button); 3V3 limit 1500 mA (SY8089); all GPIO 1500 mA; not 5 V tolerant (datasheet) | per-pin current maxima (datasheet gives typical drive only) |
| `arduinoUnoR3(ref)` | D0–D13, A0–A5, PWM 3/5/6/9/10/11, I2C A4/A5, SPI 10–13, **20 mA per I/O pin**, **200 mA all pins together** (ATmega328P VCC/GND absolute maximum), VIN 7–12 V | +3V3 / +5V pin limits (not published by Arduino) |
| `raspberryPiPico(ref)` | GP0–22, GP26–28 with ADC, default UART0/I2C0, VSYS 2–5 V | PWM roles, pin-mux table, per-pin and 3V3(OUT) limits |
| `hx711Module(ref, { analogSupplyVolts? })` | generic single-VCC HX711 board, 2.7–5.5 V, logic follows VCC | AVDD setting (unknown for generic boards) |
| `sparkfunHx711(ref)` | separate VCC / VDD, AVDD ≈ 4.30 V (20 kΩ / 8.2 kΩ), supply 2.7–5 V, WHT = A−, GRN = A+ (product page) | current (the < 1.5 mA figure may exclude excitation) |
| `loadCell4Wire(ref, { whiteIs? })` | Red E+, Black E−, White A−, Green A+ by default (SparkFun product page); `whiteIs: "sig+"` for cells documented the other way | — |
| `led(ref, opts)`, `resistor(ref, ohms, watts?)` | | LED Vf / current (colour-specific) |

## Samantha stock scale example

[`examples/sam-scale.json`](examples/sam-scale.json) is the Samantha scale (M5Stack ATOMS3 Lite + HX711 module +
5 kg bar load cell), converted from vibe-forge `apps/web/lib/bench/sam-seed.json` (`submit_circuit`).
Regenerate with `npm run build && node scripts/make-sam-example.mjs`. Result today:

- **0 blocked, 1 warning** — `ground-via-gpio`: HX711 GND is wired to G7 held LOW instead of a GND pin (the seed's own stated assumption). It works only while firmware holds G7 low, and the pin's resistance can shift the zero by a few grams.
- **skipped** — after pass 3 the 3V3 rail has a limit (1500 mA), so `rail-overcurrent` now waits only on the HX711 module's current; the ground-via-gpio evidence carries an estimated offset of ≥ 27 mV (HX711 chip current only). Still skipped: `gpio-overcurrent` (G7 limit unknown), `rail-overcurrent` (3V3 limit unknown), `supply-overcurrent` (USB current unknown), `bridge-amp-headroom` (the generic HX711 module's AVDD setting is unknown). If the module turns out to be set like SparkFun's (≈ 4.3 V), running it at 3.3 V is the known HX711 trap: the excitation regulator has no headroom and the excitation follows the supply. A test (`test/sam-scale.test.ts`) shows the warning appears as soon as that value is supplied.

## Using it from Dalgrak / vibe-forge

`test/vibe-forge-adapter.ts` is a reference adapter from vibe-forge `PartCard` + circuit to `WiringInput` (it lives
in `test/` because the library never imports Dalgrak types). It passes the component's `valueOrModel` as `label`, and marks
module pins the card only calls `signal` / `spi` / `uart` (no direction) as `unknown`. `test/vibe-forge-cards.test.ts` runs:

- every combination (all 7 non-empty subsets) of the three part cards used in sam-seed, with their nets, in both locales, checking contract shape and determinism;
- the full sam-seed circuit with explicit expectations;
- every one of the 30 vibe-forge part cards alone and wired to each board card.

`test/vibe-forge-parity.test.ts` shows that every check in vibe-forge `apps/web/lib/parts/rules.ts` has a counterpart here
(CARD_* → `skipped`, PIN_UNKNOWN → `unknown-pin`, GND_MISSING → `no-common-ground` / `power-without-ground`, SUPPLY_* →
`supply-voltage-range`, LOGIC_LEVEL → `logic-level-mismatch` / `logic-high-too-low`, PIN_ROLE → `adc-` / `pwm-` /
`peripheral-pin-capability` / `output-on-power-net`, PIN_DUPLICATE → `pin-multiple-nets`, MOTOR_ON_BOARD_POWER →
`motor-on-board-rail`, CURRENT_BUDGET → `rail-overcurrent`, I2C_ADDRESS → `i2c-address-conflict`, LED_RESISTOR → `led-no-series-resistor`).

Found while doing this: the vibe-forge `m5stack-atoms3-lite` card has no `G35` pin, so the seed's LED pin assignment
cannot be resolved (`firmware-wiring-mismatch` warning through the adapter). Adding on-board pins (G35 LED, G41 button) to the card would fix it.

## What this does NOT check

- **Anything not in the input.** It checks the wiring described, not the real board on your desk: a wire in the wrong header hole, a cold solder joint or a counterfeit module is invisible to it.
- **Analogue behaviour**: noise, ripple, decoupling capacitors, ground bounce, signal integrity, wire length, I2C bus capacitance / rise time, ADC accuracy, crystal and RF layout.
- **Timing and protocols**: I2C clock speed, SPI mode, UART baud rate, one-wire/WS2812 timing, boot-time glitches on pins.
- **Firmware**: whether the code actually configures pins as declared in `firmware`; it only compares the declaration with the wiring.
- **Batteries and charging safety**: cell chemistry, charge current vs. capacity, protection circuits, reverse polarity, thermal limits. (`supply-voltage-range` and current budgets apply, nothing more.)
- **Mains voltage**: not supported at all.
- **Thermal**: regulator dissipation ((Vin − Vout) × I) is not computed yet; only current limits.
- **PCB / mechanical**: footprints, clearances, connectors, enclosure — see the sibling checkers `print-rule-check` and `tolerance-stack`.
- **Parts it has no data for**: it never invents a datasheet value. Missing values show up in `skipped`, and the profiles leave out numbers that could not be verified.

## Limits and unverified values (honest list)

Two verification passes were made.

**Pass 1 (2026-11-29).** The network policy blocked every vendor web site, so the vendors' **official GitHub repositories** were read
instead (commit ids in `src/sources.ts`): `espressif/esp-idf`, `espressif/esp-hardware-design-guidelines`, `espressif/esptool`,
`espressif/arduino-esp32`, `m5stack/M5Unified`, `arduino/ArduinoCore-avr`, `arduino/docs-content`, `raspberrypi/pico-sdk`,
`raspberrypi/documentation`, `sparkfun/HX711-Load-Cell-Amplifier`.

**Pass 2 (2026-12-01).** These hosts were opened for the session, and these documents were read (each is quoted, with URL and access date, in `src/sources.ts`):

| document | used for |
|---|---|
| NXP UM10204 Rev. 7.0 (www.nxp.com) | `i2c-pullup-value`: Rp(min) = (VDD − 0.4 V) / 3 mA (Table 9 VOL/IOL, §7.1) |
| Microchip ATmega328P datasheet DS40002061A §29.1 (ww1.microchip.com) | UNO: 40 mA absolute maximum per pin, 200 mA on VCC/GND → `totalGpioCurrentMa`, pins limited to VCC + 0.5 V |
| Arduino UNO R3 datasheet A000066 (docs.arduino.cc) | VIN 7–12 V (20 V absolute maximum); confirms there is **no** published +3V3 / +5V pin limit |
| HX711 datasheet, SparkFun copy (cdn.sparkfun.com) | VSUP 2.7–5.5 V, DVDD 2.6–5.5 V, AVDD at least 100 mV below VSUP |
| SparkFun HX711 product page 13879 (www.sparkfun.com) | breakout supply 2.7–5 V; colours White = A−, Green = A+ (now the default) |
| M5Stack AtomS3-Lite page (docs.m5stack.com) | header G5–G8 / G38 / G39, Grove G2 / G1, 5 V in, 3.3 V from an SY8089 DC-DC |

**Pass 3 (2026-12-01, more hosts opened).** Read and used:

| document | used for |
|---|---|
| ESP32-S3 Series Datasheet v2.2 (documentation.espressif.com) | VIH max VDD + 0.3 V → `fiveVoltTolerant: false` is now sourced; cumulative IO output 1500 mA → `totalGpioCurrentMa`; VOL 0.495 V at IOL 28 mA (typ, PAD_DRIVER 3) → `gpioLowLevel` |
| ESP32 Series Datasheet v5.3 (documentation.espressif.com) | the same for classic ESP32: VDD + 0.3 V, 1200 mA cumulative, 0.495 V at 28 mA |
| SY8089 application note (m5stack.oss-cn-shenzhen.aliyuncs.com) | "2A continuous" → ATOMS3 Lite 3V3 pin `maxCurrentMa` 1500 (2 A minus the 500 mA Espressif recommends for the chip; the subtraction is ours) |
| Sch_M5_AtomS3_v1.0 (m5stack-doc.oss-cn-shenzhen.aliyuncs.com) | shows the SY8089, but carries LCD nets: it is the AtomS3 *with display*, not the Lite, so it is **not** used to confirm Lite pins |

Still missing after pass 3:

- **Per-pin current maxima for ESP32 / ESP32-S3.** The datasheets give IOH 40 mA / IOL 28 mA as *typical* drive figures at the strongest drive setting, not as maxima, so `gpio-overcurrent` still skips per pin. It now does check the whole-chip cumulative limit.
- **Pico / RP2040 datasheets.** `pip.raspberrypi.com` now redirects again, to **`pip-assets.raspberrypi.com`**, which is not allowed. Per-pin and 3V3(OUT) limits are still unknown, and Pico `fiveVoltTolerant: false` is still marked ASSUMPTION.
- **ATOMS3 *Lite* schematic.** The one linked is for the AtomS3 with display. G35 (RGB LED) and G41 (button) still rest on M5Unified only.
- **`ground-via-gpio` stays an assumption.** The evidence now carries an estimated offset: the datasheet's VOL/IOL point (0.495 V at 28 mA) taken as a resistance (≈ 17.7 Ω), times the module's current. For the HX711 the chip current is 1.5 mA, giving "≥ 27 mV", without the load-cell excitation current. This is an estimate, not a sourced figure: the datasheet gives only one typical point, at maximum drive, and no VOL at small currents or at the default drive level.

Still blocked in pass 2 (kept for the record; the Espressif and M5Stack items were resolved in pass 3):

- **ESP32 and ESP32-S3 datasheets.** `www.espressif.com/.../esp32(-s3)_datasheet_en.pdf` answers with a 301 redirect to `documentation.espressif.com`, which is not an allowed host. So these are still unknown: GPIO absolute maxima, per-pin source/sink current, 5 V tolerance and VOL/IOL. The profiles keep `fiveVoltTolerant: false` marked **ASSUMPTION**, and the current rules skip with `needs`.
- **ATOMS3 Lite schematic and SY8089 datasheet.** The M5Stack page links them, but they are hosted on `m5stack-doc.oss-cn-shenzhen.aliyuncs.com` / `m5stack.oss-cn-shenzhen.aliyuncs.com`, which are blocked. The 3V3 rail limit is unknown. G35 / G41 are not named in the page text, so they still come from M5Unified only.
- **Pico and RP2040 datasheets.** `datasheets.raspberrypi.com` redirects (301) to `pip.raspberrypi.com`, which is blocked. Per-pin and 3V3(OUT) limits, PWM roles and 5 V tolerance (still marked **ASSUMPTION**) are unknown.
- **UNO +3V3 / +5V pin limits.** Arduino does not publish one.
- **Generic HX711 module AVDD.** Unknown. SparkFun's ≈ 4.30 V is verified from its schematic.
- **HX711 AVDD formula labels.** The two datasheet copies label R1/R2 the other way round (`/R1` on cdn.sparkfun.com, `/R2` in the GitHub copy). The rule uses the circuit itself: AVDD = 1.25 V × (Rtop + Rbottom) / Rbottom.
- **Load-cell colours** differ between makers. SparkFun's own older readme says White = A+; its current product page says White = A−. A swapped signal pair only flips the sign, so it is reported as `info`.
- **I2C Rp(max)** needs the bus capacitance, which the input does not carry, so the upper bound stays Espressif's 10 kΩ guidance.
- **Rules marked `assumption: true`**: `ground-via-gpio`, `inductive-load-on-gpio`, `inductive-load-no-flyback`, `motor-on-board-rail`, `logic-high-too-low` (0.7 × VDD input-high threshold).
  For `ground-via-gpio`, the plan was to compute the ground offset (VOL at the HX711's current) from the ESP32-S3 datasheet's VOL/IOL figures. That datasheet is unreachable (see above). Neither ESP-IDF docs, the ESP Hardware Design Guidelines nor the HX711 datasheet give such a figure, so the rule stays an assumption and its evidence carries no millivolts.

## Development

```sh
npm install
npm test          # vitest
npm run build     # tsc → dist/ with .d.ts
npm run typecheck # src + tests
node scripts/rule-table.mjs   # regenerate the rule table above (after build)
```

Adding a rule: one file in `src/rules/<id>.ts` exporting a `Rule` (with `RuleInfo.source` or `assumption: true`),
register it in `src/rules/index.ts`, add its ko + en texts in `src/messages/`, and add `test/<id>.test.ts`.
`test/rules-meta.test.ts` fails if any of these is missing.

## Credits and licences

- MIT, see [`LICENSE`](LICENSE).
- Rule ideas (single-pin nets, multi-driver nets, I2C pull-ups, UART pairing) were studied in [aklofas/kicad-happy](https://github.com/aklofas/kicad-happy) (MIT, © 2025 Andrew Klofas). No code was copied.
- `test/fixtures/vibe-forge-part-cards.json` and `test/fixtures/sam-seed-circuit.json` are copied unchanged from [1dyne/vibe-forge](https://github.com/1dyne/vibe-forge) (branch `ccr-505013f6-thg4vf`, @92e38f2). The Wokwi pin names inside the cards come from [@wokwi/elements](https://github.com/wokwi/wokwi-elements) (MIT, © 2020 Uri Shaked).
- Datasheet facts are cited per rule (`RULES[].source`) and per profile (`notes`).
