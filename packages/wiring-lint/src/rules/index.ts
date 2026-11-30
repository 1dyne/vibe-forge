import type { Rule } from "../rule.js";
import { adc2WifiConflict } from "./adc2-wifi-conflict.js";
import { adcPinCapability } from "./adc-pin-capability.js";
import { bridgeAmpHeadroom } from "./bridge-amp-headroom.js";
import { consoleUartPinUse } from "./console-uart-pin-use.js";
import { duplicateRef } from "./duplicate-ref.js";
import { firmwarePinConflict } from "./firmware-pin-conflict.js";
import { firmwareWiringMismatch } from "./firmware-wiring-mismatch.js";
import { flashPinUse } from "./flash-pin-use.js";
import { gpioOvercurrent } from "./gpio-overcurrent.js";
import { groundViaGpio } from "./ground-via-gpio.js";
import { i2cAddressConflict } from "./i2c-address-conflict.js";
import { i2cMissingPullup } from "./i2c-missing-pullup.js";
import { i2cPullupOvervoltage } from "./i2c-pullup-overvoltage.js";
import { i2cPullupValue } from "./i2c-pullup-value.js";
import { i2cSdaSclSwapped } from "./i2c-sda-scl-swapped.js";
import { inductiveLoadNoFlyback } from "./inductive-load-no-flyback.js";
import { inductiveLoadOnGpio } from "./inductive-load-on-gpio.js";
import { inputOnlyPinOutput } from "./input-only-pin-output.js";
import { ledNoSeriesResistor } from "./led-no-series-resistor.js";
import { ledResistorValue } from "./led-resistor-value.js";
import { loadCellWiring } from "./load-cell-wiring.js";
import { logicHighTooLow } from "./logic-high-too-low.js";
import { logicLevelMismatch } from "./logic-level-mismatch.js";
import { motorOnBoardRail } from "./motor-on-board-rail.js";
import { noCommonGround } from "./no-common-ground.js";
import { outputContention } from "./output-contention.js";
import { outputOnPowerNet } from "./output-on-power-net.js";
import { peripheralPinCapability } from "./peripheral-pin-capability.js";
import { partDataUnknown } from "./part-data-unknown.js";
import { pinMultipleNets } from "./pin-multiple-nets.js";
import { powerGroundShort } from "./power-ground-short.js";
import { powerRailMixing } from "./power-rail-mixing.js";
import { powerWithoutGround } from "./power-without-ground.js";
import { pwmPinCapability } from "./pwm-pin-capability.js";
import { railOvercurrent } from "./rail-overcurrent.js";
import { requiredPinUnconnected } from "./required-pin-unconnected.js";
import { singleMemberNet } from "./single-member-net.js";
import { spiRoleMismatch } from "./spi-role-mismatch.js";
import { strappingPinUse } from "./strapping-pin-use.js";
import { supplyOvercurrent } from "./supply-overcurrent.js";
import { supplyVoltageRange } from "./supply-voltage-range.js";
import { uartNotCrossed } from "./uart-not-crossed.js";
import { unknownPin } from "./unknown-pin.js";
import { usbPinUse } from "./usb-pin-use.js";

/** Run order: input consistency first, then power, signals, pins, current, parts. */
export const ALL_RULES: Rule[] = [
  duplicateRef, unknownPin, pinMultipleNets, singleMemberNet, requiredPinUnconnected,
  supplyVoltageRange, powerRailMixing, powerGroundShort, powerWithoutGround, noCommonGround, groundViaGpio, outputOnPowerNet,
  logicLevelMismatch, logicHighTooLow, outputContention,
  i2cSdaSclSwapped, i2cMissingPullup, i2cPullupOvervoltage, i2cPullupValue, i2cAddressConflict,
  uartNotCrossed, spiRoleMismatch,
  peripheralPinCapability, adcPinCapability, pwmPinCapability, inputOnlyPinOutput, strappingPinUse, flashPinUse, usbPinUse, consoleUartPinUse, adc2WifiConflict,
  firmwarePinConflict, firmwareWiringMismatch,
  gpioOvercurrent, railOvercurrent, supplyOvercurrent,
  inductiveLoadOnGpio, inductiveLoadNoFlyback, motorOnBoardRail,
  ledNoSeriesResistor, ledResistorValue,
  bridgeAmpHeadroom, loadCellWiring,
  partDataUnknown,
];
