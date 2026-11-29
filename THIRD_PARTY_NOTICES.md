# Third-party notices

## @wokwi/elements 1.9.2 — MIT License
Copyright (c) 2020 Uri Shaked

Used to draw real-looking parts (Arduino UNO/Nano, ESP32 DevKit V1, LED, resistor, pushbutton, SG90 servo, SSD1306, buzzer, potentiometer) in the assembly guide. Pin names and positions in `apps/web/lib/parts/wokwi-pins.json` were extracted from the package sources.
Source: https://github.com/wokwi/wokwi-elements · License: https://github.com/wokwi/wokwi-elements/blob/main/LICENSE

## esptool-js 0.7.1 — Apache License 2.0
Copyright (c) 2023 Espressif Systems (Shanghai) Co. Ltd.

Used in the browser to write firmware to ESP32-family boards over Web Serial (테스트 탭, `apps/web/lib/esp-flasher.ts`). Not modified; loaded from npm as a dependency. Its own dependencies are `pako` (MIT AND Zlib) and `atob-lite` (MIT).
Source: https://github.com/espressif/esptool-js · License: https://github.com/espressif/esptool-js/blob/main/LICENSE

## Part card facts
Each card in `apps/web/lib/parts/catalog.ts` lists its own `sourceUrls` and `verifiedAt`. Values that could not be confirmed against a source are left `null` (shown as "확인 필요").
