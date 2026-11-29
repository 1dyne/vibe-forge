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

## Design checkers (vendored TypeScript source) — MIT License
Copyright (c) 2026 the respective authors (see each LICENSE)

Three checkers are copied unchanged as TypeScript source into `packages/` (they are not installed from npm or git).
The exact repository and commit of each copy is in `packages/<dir>/SOURCE.json` and `packages/checkers.json`;
`node scripts/sync-checkers.mjs` copies them again. They are not edited by hand: fixes go to the upstream repository.

| package | upstream | commit | used for |
|---|---|---|---|
| `packages/wiring-lint` | https://github.com/1dyne/module-wiring-lint (`module-wiring-lint` 0.1.0) | `12e14c5` | wiring checks on `submit_circuit` (`apps/web/lib/checkers/wiring.ts`) |
| `packages/print-check` | https://github.com/1dyne/print-rule-check (`print-rule-check` 0.1.0) | `462a4ba` | 3D-print design rules on the housing plan and generated STL (`apps/web/lib/checkers/print.ts`) |
| `packages/tolerance` | https://github.com/1dyne/tolerance-stack (`tolerance-stack` 0.1.0) | `82ee02b` | tolerance stack-ups for fits (`apps/web/lib/checkers/tolerance.ts`) |

Each upstream README credits what it studied: module-wiring-lint took rule ideas (no code) from
[aklofas/kicad-happy](https://github.com/aklofas/kicad-happy) (MIT, © 2025 Andrew Klofas). print-rule-check's
example STLs (not copied here) come from `1dyne/sam-stock-audit-mate` (MIT).
