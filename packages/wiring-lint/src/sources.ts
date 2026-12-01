// Citations used by RuleInfo.source and by the board/module profiles.
// Every entry here was opened and read while writing this package (2026-11-29).
// The vendor web sites themselves (espressif.com, docs.espressif.com, docs.m5stack.com, sparkfun.com,
// raspberrypi.com, microchip.com, arduino.cc, nxp.com) were blocked by the build environment's network
// policy, so the same vendors' official GitHub repositories were read instead. Commit ids are given so the
// exact text can be found again.

export const SRC = {
  espGpioEsp32:
    "Espressif ESP-IDF Programming Guide, GPIO & RTC GPIO, ESP32 pin table and notes (SPI0/1, GPI, TXD/RXD, ADC2) — docs/en/api-reference/peripherals/gpio/esp32.inc, github.com/espressif/esp-idf @63cfb03",
  espGpioEsp32s3:
    "Espressif ESP-IDF Programming Guide, GPIO & RTC GPIO, ESP32-S3 pin table and notes (SPI0/1, USB-JTAG) — docs/en/api-reference/peripherals/gpio/esp32s3.inc, github.com/espressif/esp-idf @63cfb03",
  espStrapping:
    "Espressif ESP Hardware Design Guidelines, Schematic Checklist › Strapping Pins (ESP32: GPIO0, GPIO2, GPIO5, MTDI, MTDO; ESP32-S3: GPIO0, GPIO3, GPIO45, GPIO46) — docs/en/schematic-checklist.rst, github.com/espressif/esp-hardware-design-guidelines @c327cb9",
  esptoolBoot:
    "esptool documentation, Boot Mode Selection (GPIO0 low = serial bootloader; ESP32 MTDI/GPIO12 high selects 1.8 V flash) — docs/en/advanced-topics/boot-mode-selection.rst, github.com/espressif/esptool",
  espAdc2Wifi:
    "ESP-IDF GPIO notes (ESP32): \"ADC2 pins cannot be used when Wi-Fi is used\"; ESP-IDF ADC Oneshot › Hardware Limitations (ESP32/ESP32-S2/ESP32-S3): \"ADC2 is also used by Wi-Fi\"; ESP Hardware Design Guidelines ESP32-S3 ADC: \"ADC1 is recommended for use\"",
  espAnyPin:
    "ESP-IDF GPIO & RTC GPIO: \"peripheral output signals can be routed to any IO pins\" (GPIO matrix) — docs/en/api-reference/peripherals/gpio/esp32.inc, esp32s3.inc",
  espI2cPullup:
    "ESP-IDF I2C driver docs: pull-ups are required on SCL and SDA; \"The recommended value for pull-up resistors usually ranges from 1 kΩ to 10 kΩ … not less than 1 kΩ\"; internal pull-ups are \"not strong enough\" — docs/en/api-reference/peripherals/i2c.rst, github.com/espressif/esp-idf @63cfb03",
  hx711Datasheet:
    "Avia Semiconductor HX711 datasheet V2.0, Pin Description (VSUP 2.7–5.5 V, DVDD 2.6–5.5 V), Table 2, Power Supply Options (\"VAVDD = VBG·(R1+R2)/R2 … should be designed with a minimum of 100 mV below VSUP\"; \"DVDD should be the same power supply as the MCU\") — copy at github.com/sparkfun/HX711-Load-Cell-Amplifier datasheets/hx711F_EN.pdf",
  sparkfunHx711:
    "SparkFun HX711 breakout schematic: R1 20 kΩ (AVDD–VFB), R2 8.2 kΩ (VFB–GND) → AVDD = 1.25·28.2/8.2 ≈ 4.30 V; separate VCC (VSUP) and VDD (DVDD) pins — hardware/SparkFun_HX711_Load_Cell.sch, github.com/sparkfun/HX711-Load-Cell-Amplifier @38228f8",
  sparkfunLoadCellColours:
    "SparkFun HX711 repository readme: load-cell wires Red = E+, Black = E−, White/Green = signal pair, \"some load cells might have slight variations in color coding\" — github.com/sparkfun/HX711-Load-Cell-Amplifier readme.md @38228f8",
  m5unifiedAtomS3:
    "M5Unified pin tables: AtomS3/AtomS3 Lite external I2C (Grove) SCL GPIO1, SDA GPIO2; AtomS3 Lite RGB LED GPIO35; button GPIO41 — src/M5Unified.inl, github.com/m5stack/M5Unified @fb20bf9",
  arduinoEsp32AtomS3:
    "arduino-esp32 board variant m5stack_atoms3: RGB LED GPIO35, ADC1 = G7, ADC2 = G8, G1/G2 = TXD2/RXD2 — variants/m5stack_atoms3/pins_arduino.h, github.com/espressif/arduino-esp32 @e6f8732",
  arduinoAvrVariant:
    "ArduinoCore-avr variants/standard/pins_arduino.h: PWM on D3, D5, D6, D9, D10, D11; SDA = A4 (18), SCL = A5 (19); SPI SS 10, MOSI 11, MISO 12, SCK 13 — github.com/arduino/ArduinoCore-avr @11b9130",
  picoSdk:
    "pico-sdk: ADC inputs 0–3 on GPIO26–29 (hardware/adc.h); Pico defaults UART0 TX GP0 / RX GP1, I2C0 SDA GP4 / SCL GP5, LED GP25 (boards/pico.h) — github.com/raspberrypi/pico-sdk @079c6f3",
  arduinoUnoTechSpecs:
    "Arduino UNO R3 tech specs: \"DC Current per I/O Pin: 20 mA\", \"Input voltage (nominal): 7-12V\", \"I/O Voltage: 5V\" — content/hardware/uno/boards/uno-rev3/tech-specs.yml (source of docs.arduino.cc), github.com/arduino/docs-content @ac365f7",
  picoDocs:
    "Raspberry Pi documentation, About Pico: \"VSYS at pin 39 (2 V to 5 V system input)\", \"3V3(OUT) … 3.3 V regulated output\" — documentation/asciidoc/microcontrollers/pico-series/about_pico.adoc, github.com/raspberrypi/documentation @fe7c672",
  nxpUm10204:
    "NXP UM10204 I2C-bus specification Rev. 7.0 (1 October 2021), Table 9: VOL1 max 0.4 V and IOL min 3 mA at VOL = 0.4 V (Standard-/Fast-mode); §7.1 Pull-up resistor sizing: Rp(min) is set by \"the specified minimum sink current of 3 mA for Standard-mode and Fast-mode\", Rp(max) = tr / (0.8473 × Cb) — https://www.nxp.com/docs/en/user-guide/UM10204.pdf (accessed 2026-12-01)",
  atmega328pAbsMax:
    "Microchip ATmega48A/PA/88A/PA/168A/PA/328/P datasheet DS40002061A, §29.1 Absolute Maximum Ratings: \"DC Current per I/O Pin 40.0mA\", \"DC Current VCC and GND Pins 200.0mA\", \"Voltage on any Pin except RESET with respect to Ground -0.5V to VCC+0.5V\" — https://ww1.microchip.com/downloads/en/DeviceDoc/ATmega48A-PA-88A-PA-168A-PA-328-P-DS-DS40002061A.pdf (accessed 2026-12-01)",
  arduinoUnoDatasheet:
    "Arduino UNO R3 datasheet A000066 (Modified 19/11/2026): \"VIN DC Barrel Jack Voltage Range 7 … 12 V\", \"The VIN input voltage can get up to 20V, but this is its absolute maximum rating\"; no current limit is given for the +3V3 or +5V pins — https://docs.arduino.cc/resources/datasheets/A000066-datasheet.pdf (accessed 2026-12-01)",
  hx711SparkfunCdn:
    "HX711 datasheet (Avia Semiconductor), SparkFun copy: pin 1 \"VSUP … Regulator supply: 2.7 ~ 5.5V\", pin 16 \"DVDD … Digital supply: 2.6 ~ 5.5V\", Power Supply Options: \"This voltage should be designed with a minimum of 100mV below VSUP voltage\" — https://cdn.sparkfun.com/datasheets/Sensors/ForceFlex/hx711_english.pdf (accessed 2026-12-01). This copy writes VAVDD = VBG·(R1+R2)/R1 while the GitHub copy writes /R2: the resistor labels differ, the circuit does not (AVDD = 1.25 V × (Rtop + Rbottom) / Rbottom).",
  sparkfunHx711Product:
    "SparkFun Load Cell Amplifier - HX711 product page: \"Operation Voltage: 2.7V--5V\", \"Operation Current: < 1.5mA\", wire colours \"Red (Excitation+ or VCC)\", \"Black (Excitation- or GND)\", \"White (Amplifier-, Signal- or Output-)\", \"Green (A+, S+ or O+)\", \"Analog and digital supply lines have been decoupled\" — https://www.sparkfun.com/products/13879 (accessed 2026-12-01)",
  m5AtomS3LitePage:
    "M5Stack AtomS3-Lite docs page: \"ESP32-S3FN8\", \"5V to 3.3V power circuit\", \"DC-DC SY8089\", \"Power Voltage 5V\", \"Output Voltage 3.3V\", \"IO Interface ×6 G5/G6/G7/G8/G38/G39\", HY2.0-4P \"GND 5V G2 G1\" — https://docs.m5stack.com/en/core/AtomS3%20Lite (accessed 2026-12-01)",
  esp32s3Datasheet:
    "ESP32-S3 Series Datasheet v2.2, Table 5-1 Absolute Maximum Ratings: \"Input power pins … Allowed input voltage … 3.6 V\", \"Cumulative IO output current … 1500 mA\"; Table 5-4 DC Characteristics (3.3 V, 25 °C): \"VIH High-level input voltage 0.75 × VDD … VDD + 0.3\", \"VOL … 0.1 × VDD\" (high-impedance load), \"IOH … 40 mA\" typ (VOH ≥ 2.64 V, PAD_DRIVER = 3), \"IOL … 28 mA\" typ (VOL = 0.495 V, PAD_DRIVER = 3) — https://documentation.espressif.com/esp32-s3_datasheet_en.pdf (accessed 2026-12-01)",
  esp32Datasheet:
    "ESP32 Series Datasheet v5.3, Table 5-1 Absolute Maximum Ratings: \"Allowed input voltage … 3.6 V\", \"Cumulative IO output current … 1200 mA\"; Table 5-3 DC Characteristics (3.3 V, 25 °C): \"VIH … VDD + 0.3\", \"IOL … 28 mA\" typ (VOL = 0.495 V, output drive strength set to the maximum), \"IOH … 40 mA\" typ — https://documentation.espressif.com/esp32_datasheet_en.pdf (accessed 2026-12-01)",
  sy8089Datasheet:
    "Silergy SY8089 application note: \"2A continuous, 3A peak load current capability\", \"2.7-5.5V input voltage range\" — https://m5stack.oss-cn-shenzhen.aliyuncs.com/resource/docs/datasheet/atombase/ATOMS3/sy8089.pdf (linked from the M5Stack AtomS3-Lite page; accessed 2026-12-01)",
  m5AtomS3Schematic:
    "M5Stack schematic Sch_M5_AtomS3_v1.0 (linked from the AtomS3-Lite page): contains the SY8089 and a VDD_3V3 rail, but also LCD_BL / DISP_RST nets, i.e. it is the AtomS3 (with display), not the Lite — https://m5stack-doc.oss-cn-shenzhen.aliyuncs.com/471/Sch_M5_AtomS3_v1.0.pdf (accessed 2026-12-01)",
  kicadHappy:
    "aklofas/kicad-happy (MIT) analyzer methodology §10.1–10.2: single-pin nets, multi-driver nets, I2C pull-up check, UART TX/RX pairing — skills/kicad/scripts/methodology_schematic.md (rule ideas only; no code copied)",
  ohmsLaw: "Ohm's law: I = (V_supply − V_forward) / R; P = I²·R",
  circuitBasics: "Circuit basics: a supply rail joined straight to ground is a short circuit; two rails at different voltages joined together are a short between the two sources",
  i2cBasics: "I2C is a two-wire bus: SDA (data) and SCL (clock) must each go to the same-named pin on every device; every device on one bus needs a distinct 7-bit address",
  uartBasics: "UART: one side's TX (transmit) goes to the other side's RX (receive); TX to TX or RX to RX carries no data",
  spiBasics: "SPI: SCK to SCK, MOSI (controller out) to MOSI/SDI, MISO (controller in) to MISO/SDO, one CS per device",
} as const;
