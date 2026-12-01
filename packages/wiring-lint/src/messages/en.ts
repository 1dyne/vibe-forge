import type { Params } from "../rule.js";

export type Text = { m: (p: Params) => string; fix?: (p: Params) => string };
export type Catalog = Record<string, Record<string, Text>>;

const t = (m: Text["m"], fix?: Text["fix"]): Text => (fix ? { m, fix } : { m });

export const en = {
  "duplicate-ref": {
    dup: t((p) => `${p.n} parts are called ${p.ref}. A wire to "${p.ref}.…" cannot tell which one is meant.`, () => "Give every part its own name (e.g. U1, U2)."),
  },
  "unknown-pin": {
    noPart: t((p) => `Net ${p.net} connects to ${p.ref}, but there is no part called ${p.ref}.`, () => "Add the part, or fix the name in the net."),
    noPin: t((p) => `${p.ref} has no pin called "${p.pin}" (net ${p.net}). Its pins are: ${p.pins}.`, () => "Use the pin name printed on the module."),
  },
  "pin-multiple-nets": {
    dup: t((p) => `${p.pin} appears in more than one net (${p.nets}). A pin is a single point, so these nets are actually joined together.`, () => "Keep the pin in one net only, or merge the nets if they really are the same wire."),
  },
  "single-member-net": {
    one: t((p) => `Net ${p.net} only has one pin (${p.pin}). A wire that goes nowhere usually means a missing connection.`, () => "Add the other end of the wire, or delete the net."),
    empty: t((p) => `Net ${p.net} has no pins.`, () => "Delete the net or add its pins."),
  },
  "required-pin-unconnected": {
    some: t((p) => `${p.ref} needs ${p.pins} connected, but ${String(p.pins).includes(",") ? "they are" : "it is"} not wired. The part will not work like this.`, () => "Wire the listed pins (see the module's pin labels)."),
    none: t((p) => `${p.ref} is in the parts list but none of its required pins (${p.pins}) are wired.`, () => "Wire the part, or remove it from the list."),
  },
  "supply-voltage-range": {
    over: t((p) => `${p.ref} gets ${p.v}, but it allows at most ${p.max}. Powering it like this can destroy it.`, () => "Feed it from a lower rail (e.g. 3.3 V) or add a regulator."),
    under: t((p) => `${p.ref} gets ${p.v}, below its minimum ${p.min}. It may not start, or may behave randomly.`, () => "Feed it from a higher rail, or pick a part made for this voltage."),
    "skip:noRange": t((p) => `${p.ref}: no supply voltage range in the part data.`),
    "skip:noVoltage": t((p) => `${p.key}: voltage of net ${p.net} is unknown.`),
  },
  "power-rail-mixing": {
    mixed: t((p) => `Net ${p.net} joins two supplies with different voltages (${p.volts}). They will fight each other and something can burn.`, () => "Keep each voltage on its own net. Only the grounds are joined."),
  },
  "power-ground-short": {
    short: t((p) => `${p.supply} and ${p.ground} are on the same net ${p.net}. That is a short circuit: the supply is wired straight to ground.`, () => "Move the ground pin to the GND net and the supply pin to its own power net."),
    powerInToGround: t((p) => `${p.supply} (a supply input) is on the same net as ${p.ground} (ground). The part would get 0 V, or short whatever powers that net.`, () => "Connect the supply pin to a power net and the ground pin to GND."),
    groundOnPowerNet: t((p) => `Power net ${p.net} contains ground pin(s) ${p.pins}. That shorts the supply to ground.`, () => "Move ground pins to the GND net."),
    powerOnGroundNet: t((p) => `Ground net ${p.net} contains supply pin(s) ${p.pins}. That shorts the supply to ground.`, () => "Move supply pins to a power net."),
  },
  "power-without-ground": {
    noGround: t((p) => `${p.ref} gets power but its ${p.pin} (ground) pin is not connected. Current has no way back, so it will not work and may behave strangely.`, (p) => `Connect ${p.ref}'s GND to the board's GND.`),
    noPower: t((p) => `${p.ref}'s ground is connected but its ${p.pin} (supply) pin is not. The part has no power.`, (p) => `Connect ${p.ref}'s supply pin to the right voltage.`),
  },
  "no-common-ground": {
    noGroundNet: t(() => "There is no ground (GND) net at all. Every part needs its GND joined to the board's GND.", () => "Add a GND net and put every part's GND pin on it."),
    split: t((p) => `${p.a} and ${p.b} exchange the signal ${p.net}, but their grounds are not joined. A signal is measured against ground, so without a shared ground it is meaningless.`, () => "Join the GND pins of both parts on one GND net."),
  },
  "ground-via-gpio": {
    ground: t((p) => `${p.pin} (ground) goes to ${p.gpio}, a normal I/O pin, instead of a real GND pin. It only works while the firmware holds that pin LOW, and the pin's own resistance lifts the "ground" a little, which can shift sensitive readings.`, () => "If a real GND pin is free, use it. Otherwise make sure the firmware sets this pin to output LOW first thing, and check the current stays small."),
    groundNoFirmware: t((p) => `${p.pin} (ground) goes to ${p.gpio}, but the firmware does not set ${p.gpio} as an output LOW. The module would have no ground.`, (p) => `Set ${p.gpio} to output LOW in the firmware, or move the wire to a GND pin.`),
    power: t((p) => `${p.pin} (supply) is fed from ${p.gpio}, a normal I/O pin. The pin can only give a few mA and its voltage drops under load.`, () => "Use the board's 3V3/5V pin, unless the module really needs only a tiny current and the pin limit is checked."),
    powerNoFirmware: t((p) => `${p.pin} (supply) is fed from ${p.gpio}, but the firmware does not set ${p.gpio} as an output HIGH. The module would have no power.`, (p) => `Set ${p.gpio} to output HIGH in the firmware, or move the wire to a 3V3/5V pin.`),
  },
  "output-on-power-net": {
    tied: t((p) => `${p.pin} is an output, but it is wired to the power/ground net ${p.net}. When it switches it will short that rail.`, () => "Move the signal pin to its own signal net."),
  },
  "logic-level-mismatch": {
    over: t((p) => `${p.from} sends ${p.dv} signals into ${p.to}, which runs at ${p.rv} and cannot take more. This can damage ${p.to}.`, () => "Add a level shifter, or a resistor divider on this line (e.g. 1 kΩ / 2 kΩ for 5 V → 3.3 V), or run the sending part at the lower voltage if it allows it."),
    "skip:noLevel": t((p) => `${p.net}: logic voltage of ${p.ref} unknown.`),
    "skip:noTolerance": t((p) => `${p.ref} on ${p.net}: whether its inputs survive a higher voltage is unknown (fiveVoltTolerant not set).`),
  },
  "logic-high-too-low": {
    low: t((p) => `${p.from} sends only ${p.dv} as "high" into ${p.to}, which runs at ${p.rv} and usually needs about ${p.need} to see a high. It may miss signals.`, () => "Check the receiver's input-high level in its datasheet, or add a level shifter."),
    "skip:noLevel": t((p) => `${p.net}: logic voltage unknown.`),
  },
  "output-contention": {
    two: t((p) => `More than one output drives net ${p.net} (${p.pins}). When they disagree they short each other.`, () => "Only one output per line: make the other pin an input, or move it to its own net."),
  },
  "i2c-sda-scl-swapped": {
    swapped: t((p) => `On net ${p.net}, an SDA pin (${p.sda}) is wired to an SCL pin (${p.scl}). The I2C lines are swapped, so the devices will not answer.`, () => "SDA goes to SDA and SCL goes to SCL on every device."),
  },
  "i2c-missing-pullup": {
    missing: t((p) => `The I2C ${p.line} line (${p.net}) has no pull-up resistor. I2C cannot work without one (the chip's built-in pull-ups are too weak).`, () => "Add a resistor of about 2–5 kΩ from SDA and from SCL to 3.3 V, or use a module that has them."),
    "skip:unknown": t((p) => `${p.net}: unknown whether ${p.refs} have pull-up resistors on the module.`),
  },
  "i2c-pullup-overvoltage": {
    over: t((p) => `The I2C line ${p.net} is pulled up to ${p.pv} (by ${p.by}), but ${p.ref} runs at ${p.lv} and its pins cannot take that. This can damage ${p.ref}.`, () => "Power the module's pull-ups from 3.3 V (many modules have a VCC pin for this), remove the 5 V pull-ups, or use an I2C level shifter."),
    "skip:noVoltage": t((p) => `${p.net}: pull-up voltage unknown.`),
    "skip:noLevel": t((p) => `${p.ref}: logic voltage unknown.`),
    "skip:noTolerance": t((p) => `${p.ref}: whether its pins survive the pull-up voltage is unknown.`),
  },
  "i2c-pullup-value": {
    tooLow: t((p) => `The pull-ups on ${p.net} add up to only ${p.ohms} (${p.n} in parallel). The minimum here is about ${p.min}: below it the chips cannot pull the line low enough.`, () => "Remove some pull-ups (often a solder jumper on the module) so the total is between that minimum and 10 kΩ."),
    tooHigh: t((p) => `The pull-up on ${p.net} is ${p.ohms}. Above 10 kΩ the line rises too slowly and data can get garbled.`, () => "Use 2–5 kΩ."),
    "skip:noOhms": t((p) => `${p.net}: pull-up value unknown for ${p.refs}.`),
  },
  "i2c-address-conflict": {
    same: t((p) => `${p.a} and ${p.b} both use I2C address ${p.addr} on the same bus. They will answer at the same time and neither will work.`, () => "Pick a module with a different address, or one whose address can be changed, or use a second I2C bus."),
    maybe: t((p) => `${p.a} and ${p.b} can both use address ${p.addr}. If both are set to it, they will clash.`, () => "Set one of them to its other address (jumper or address pin)."),
    "skip:noAddress": t((p) => `${p.ref}: I2C address unknown.`),
  },
  "uart-not-crossed": {
    txTx: t((p) => `On ${p.net}, TX is wired to TX (${p.pins}). Both sides talk, nobody listens.`, () => "Cross the wires: TX of one side goes to RX of the other."),
    rxRx: t((p) => `On ${p.net}, RX is wired to RX (${p.pins}). Both sides listen, nobody talks.`, () => "Cross the wires: RX of one side goes to TX of the other."),
  },
  "spi-role-mismatch": {
    mismatch: t((p) => `Net ${p.net} joins SPI pins with different jobs: ${p.pins}.`, () => "SCK to SCK, MOSI to MOSI (SDI/DIN), MISO to MISO (SDO/DOUT), CS to its own pin."),
  },
  "peripheral-pin-capability": {
    fixed: t((p) => `${p.pin} cannot do ${p.fn} on this board. This board only has ${p.fn} on fixed pins.`, (p) => `Move the wire to the board's ${p.fn} pin (see its pinout).`),
    remap: t((p) => `${p.pin} is not the board's default ${p.fn} pin. That is fine on this board, but you must name this pin in the firmware.`, () => "In the code, pass this pin number when starting the bus (e.g. Wire.begin(SDA, SCL))."),
    "skip:noMux": t((p) => `${p.ref}: unknown whether peripherals can be moved to any pin.`),
  },
  "adc-pin-capability": {
    noAdc: t((p) => `${p.pin} cannot read analog values (no ADC on this pin). The sensor's reading would just be 0 or 1.`, () => "Move the wire to a pin marked ADC/A0–A5."),
  },
  "pwm-pin-capability": {
    noPwm: t((p) => `${p.pin} cannot make PWM, but the part on it needs PWM (e.g. a servo or dimmable LED).`, () => "Move the wire to a PWM pin (marked ~ on Arduino)."),
  },
  "input-only-pin-output": {
    output: t((p) => `${p.pin} can only be an input, but it is wired where the board has to send a signal. It will never switch.`, () => "Move the wire to a normal GPIO pin."),
  },
  "strapping-pin-use": {
    used: t((p) => `${p.pin} decides how the chip starts (a "strapping" pin${p.note ? `: ${p.note}` : ""}). Anything that pulls it high or low at power-up can stop the board from booting or uploading.`, () => "Prefer another pin. If you must use it, make sure the wired part does not hold it at the wrong level during reset."),
    pulled: t((p) => `${p.pin} decides how the chip starts (a "strapping" pin${p.note ? `: ${p.note}` : ""}), and a pull-up on this line sets its level at reset. The board may not boot or accept uploads.`, () => "Move this signal to a pin that is not a strapping pin."),
  },
  "flash-pin-use": {
    used: t((p) => `${p.pin} is wired to the board's internal memory (flash/PSRAM). Using it will crash the board.`, () => "Pick another pin. Never use these pins."),
  },
  "usb-pin-use": {
    used: t((p) => `${p.pin} carries the USB data line. Using it switches off USB upload and the serial monitor over USB.`, () => "Prefer another pin, unless you have another way to upload."),
  },
  "console-uart-pin-use": {
    used: t((p) => `${p.pin} is the serial port used for uploading and the serial monitor. A part wired here can block uploads and receive garbage at start-up.`, () => "Prefer another pin, or unplug the part while uploading."),
  },
  "adc2-wifi-conflict": {
    classic: t((p) => `${p.pin} reads analog values with ADC2, which Wi-Fi uses. On this chip ADC2 does not work while Wi-Fi is on.`, () => "Move the sensor to an ADC1 pin (GPIO32–39 on ESP32)."),
    other: t((p) => `${p.pin} uses ADC2, which Wi-Fi also uses. Readings can fail while Wi-Fi is busy.`, () => "Prefer an ADC1 pin."),
    "skip:noRadio": t((p) => `${p.pin}: ADC2 pin, but it is unknown whether Wi-Fi is on (radios.wifi).`),
  },
  "firmware-pin-conflict": {
    two: t((p) => `The firmware gives ${p.pin} more than one job (${p.uses}). A pin can only do one thing at a time.`, () => "Give each job its own pin."),
  },
  "firmware-wiring-mismatch": {
    unwired: t((p) => `The firmware uses ${p.pin} as ${p.use}, but nothing is wired to it.`, () => "Wire it, or fix the pin number in the firmware."),
    nobodyDrives: t((p) => `The firmware reads ${p.pin}, but the only pins on that wire (${p.others}) are inputs too. Nobody sends a signal.`, () => "Check you wired the module's output (e.g. DOUT/DT/TX) to this pin."),
    unknownPin: t((p) => `The firmware uses ${p.pin}, which does not exist on the board.`, () => "Fix the pin name in the firmware assignment."),
  },
  "gpio-overcurrent": {
    over: t((p) => `${p.pin} has to deliver ${p.ma}, more than its limit of ${p.limit}. The pin (or the chip) can be damaged.`, () => "Use a transistor or driver module for the load, or raise the resistor value."),
    total: t((p) => `All pins of ${p.ref} together have to deliver ${p.ma}, more than the chip's total of ${p.limit}. The chip can be damaged even though each pin is within its own limit.`, () => "Drive the larger loads through transistors or a driver module, or give them their own supply."),
    "skip:noLimit": t((p) => `${p.pin}: pin current limit unknown.`),
    "skip:unknownLoad": t((p) => `${p.pin}: current of ${p.refs} unknown.`),
  },
  "rail-overcurrent": {
    over: t((p) => `The parts on ${p.net} draw ${p.ma}, but ${p.pin} can only give ${p.limit}. The voltage will sag or the regulator will overheat.`, () => "Power the heavy parts from a separate supply (join the grounds), or use a bigger regulator."),
    near: t((p) => `The parts on ${p.pin} draw ${p.ma} of the ${p.limit} available. That is close to the limit.`, () => "Leave some margin; peaks can be higher than typical values."),
    "skip:noLimit": t((p) => `${p.pin}: rail current limit unknown.`),
    "skip:unknownLoad": t((p) => `${p.net}: current of ${p.refs} unknown.`),
  },
  "supply-overcurrent": {
    over: t((p) => `All parts together need ${p.ma}, but the ${p.kind} supply gives at most ${p.limit}.`, () => "Use a stronger supply, or power heavy parts separately."),
    "skip:noLimit": t(() => "Supply current limit unknown (supply.maxCurrentMa)."),
    "skip:unknownLoad": t((p) => `Current of ${p.refs} unknown.`),
  },
  "inductive-load-on-gpio": {
    direct: t((p) => `${p.ref} (${p.kind}) is wired straight to ${p.pin}. A pin cannot give the current a ${p.kind} needs, and the voltage spike when it switches off can kill the pin.`, () => "Drive it through a transistor/MOSFET with a flyback diode, or use a driver/relay module."),
  },
  "inductive-load-no-flyback": {
    missing: t((p) => `${p.ref} (${p.kind}) has no flyback diode. When it is switched off it makes a voltage spike that can damage the transistor or board.`, () => "Put a diode (e.g. 1N4148/1N4007) across its two terminals, stripe towards +."),
  },
  "motor-on-board-rail": {
    shared: t((p) => `${p.ref} takes its power from the board's ${p.rail} pin. When it starts it pulls a big current, the voltage dips and the board can reset.`, () => "Give the motor its own supply and join only the grounds."),
  },
  "led-no-series-resistor": {
    missing: t((p) => `${p.ref} has no resistor in series. Without one, too much current flows and the LED or the board pin burns out.`, () => "Add a resistor (e.g. 220–330 Ω) between the pin and the LED."),
  },
  "led-resistor-value": {
    noLight: t((p) => `${p.ref} gets ${p.top}, which is not more than its forward voltage ${p.vf}. It will not light.`, () => "Use a higher supply or an LED with a lower forward voltage."),
    over: t((p) => `With ${p.r}, ${p.ref} gets about ${p.ma}, more than its maximum ${p.max}. It will burn out.`, (p) => (p.suggest ? `Use about ${p.suggest} or more.` : "Use a larger resistor.")),
    dim: t((p) => `${p.ref} only gets about ${p.ma}. It will be very dim.`, (p) => (p.suggest ? `About ${p.suggest} gives the intended current.` : "Use a smaller resistor.")),
    power: t((p) => `${p.ref} turns ${p.mw} mW into heat, more than its rating of ${p.w} mW. It will get hot or fail.`, () => "Use a resistor with a higher power rating."),
    "skip:missing": t((p) => `${p.ref}: forward voltage, resistor value or source voltage unknown.`),
    "skip:noLimit": t((p) => `${p.ref}: LED current limit unknown.`),
  },
  "bridge-amp-headroom": {
    low: t((p) => `${p.ref} is powered at ${p.vsup}, but its load-cell excitation is set to ${p.avdd} and needs at least ${p.need}. The excitation is then unregulated and simply follows the supply, so the readings drift with any supply noise.`, () => "Power the amplifier from 5 V (its outputs then swing to 5 V — check your board can take that), or use a module whose excitation is set below the supply, or one with separate VCC (analog) and VDD (logic) pins."),
    "skip:noAvdd": t((p) => `${p.ref}: excitation (AVDD) setting unknown. On the SparkFun breakout it is about 4.3 V (20 kΩ / 8.2 kΩ), which needs ≥ 4.4 V; check your module's resistors.`),
    "skip:noSupply": t((p) => `${p.ref}: supply voltage unknown.`),
  },
  "load-cell-wiring": {
    crossed: t((p) => `Load-cell wire ${p.cell} (${p.cr}) is on amplifier terminal ${p.amp} (${p.mr}). Excitation and signal wires are mixed up, so the reading will be nonsense.`, () => "Red → E+, Black → E−, and the other two (white/green) → A+ / A−."),
    excSwapped: t((p) => `Load-cell excitation wires are swapped (${p.cell} on ${p.amp}). The bridge is fed backwards; readings run the wrong way.`, () => "Red → E+, Black → E−."),
    signalSwapped: t((p) => `Load-cell signal wires are swapped (${p.cell} on ${p.amp}). The weight will read negative. That is harmless.`, () => "Swap A+ and A−, or flip the sign in the firmware."),
  },
  "part-data-unknown": {
    unknown: t((p) => `Too little is known about ${p.refs} to check ${Number(p.n) > 1 ? "them" : "it"} fully. Checks that need to know what a pin does were skipped for ${Number(p.n) > 1 ? "these parts" : "this part"}.`, () => "Tell us what each pin does (power, ground, input, output, I2C …), or pick a part with a known part card."),
  },
} satisfies Catalog;
