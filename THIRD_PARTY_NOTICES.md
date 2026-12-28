# Third-party notices

## @wokwi/elements 1.9.2 — MIT License
Copyright (c) 2020 Uri Shaked

Used to draw real-looking parts (Arduino UNO/Nano, ESP32 DevKit V1, LED, resistor, pushbutton, SG90 servo, SSD1306, buzzer, potentiometer) in the assembly guide. Pin names and positions in `apps/web/lib/parts/wokwi-pins.json` were extracted from the package sources.
Source: https://github.com/wokwi/wokwi-elements · License: https://github.com/wokwi/wokwi-elements/blob/main/LICENSE

## esptool-js 0.7.1 — Apache License 2.0
Copyright (c) 2023 Espressif Systems (Shanghai) Co. Ltd.

Used in the browser to write firmware to ESP32-family boards over Web Serial (테스트 탭, `apps/web/lib/esp-flasher.ts`). Not modified; loaded from npm as a dependency. Its own dependencies are `pako` (MIT AND Zlib) and `atob-lite` (MIT).
Source: https://github.com/espressif/esptool-js · License: https://github.com/espressif/esptool-js/blob/main/LICENSE

## IBM Plex Sans KR 1.1.0 (Regular) — SIL Open Font License 1.1
Copyright © 2017 IBM Corp. with Reserved Font Name "Plex"

The font file `apps/web/assets/fonts/IBMPlexSansKR-Regular.woff` is copied unchanged from the npm package `@ibm/plex-sans-kr` 1.1.0 (`fonts/complete/woff/hinted/`). The full license text is next to it in `apps/web/assets/fonts/IBMPlexSansKR-LICENSE.txt`. The server embeds only the glyphs a drawing uses into the unfold PDF and SVG it generates (`apps/web/lib/unfold-font.ts`, `apps/web/lib/housing-unfold-pdf.ts`); the font is not sold by itself. The same family is also used for the site UI through `@fontsource/ibm-plex-sans-kr`.
Source: https://github.com/IBM/plex · License: https://github.com/IBM/plex/blob/master/LICENSE.txt

## Part card facts
Each card in `apps/web/lib/parts/catalog.ts` lists its own `sourceUrls` and `verifiedAt`. Values that could not be confirmed against a source are left `null` (shown as "확인 필요").

## Design checkers (vendored TypeScript source) — MIT License
Copyright (c) 2026 the respective authors (see each LICENSE)

Three checkers are copied unchanged as TypeScript source into `packages/` (they are not installed from npm or git).
The exact repository and commit of each copy is in `packages/<dir>/SOURCE.json` and `packages/checkers.json`;
`node scripts/sync-checkers.mjs` copies them again. They are not edited by hand: fixes go to the upstream repository.

| package | upstream | commit | used for |
|---|---|---|---|
| `packages/wiring-lint` | https://github.com/1dyne/module-wiring-lint (`module-wiring-lint` 0.1.0) | `2f3f36e` | wiring checks on `submit_circuit` (`apps/web/lib/checkers/wiring.ts`) |
| `packages/print-check` | https://github.com/1dyne/print-rule-check (`print-rule-check` 0.3.0) | `ca65684` | 3D-print design rules on the housing plan and generated STL (`apps/web/lib/checkers/print.ts`) |
| `packages/tolerance` | https://github.com/1dyne/tolerance-stack (`tolerance-stack` 0.1.0) | `797bb2b` | tolerance stack-ups for fits (`apps/web/lib/checkers/tolerance.ts`) |

Each upstream README credits what it studied: module-wiring-lint took rule ideas (no code) from
[aklofas/kicad-happy](https://github.com/aklofas/kicad-happy) (MIT, © 2025 Andrew Klofas). print-rule-check's
example STLs (not copied here) come from `1dyne/sam-stock-audit-mate` (MIT).

## ecapri-dev/simulab-skill — MIT License
Copyright (c) 2026 ecapri-dev (@0xKapri)

The 3D bench's drawing layer follows SimuLab's method and review checklist (object fills 60–70 % of the frame, callout labels with leader lines that must not overlap, a cross-section inset marked "not to scale", review on contact sheets). The solder thermal model in `apps/web/lib/bench/solder-model.ts` is a TypeScript re-implementation of the structure of `demos/lab03-cautin/model.js` (joint temperature approaching the tip with a time constant, flux burning, wetting vs. a cold ball, pad damage, verdict order) and reuses its assumed constants (time constants 1.0 s / 1.5 s, feed 3 mm/s, 1.5–4.5 mm of wire, pad damage rate). No SimuLab code was copied verbatim and none of its scripts were run. Every number is shown as an assumption ("가정") on screen, because the primary sources could not be opened from this environment.
Source: https://github.com/ecapri-dev/simulab-skill · License: https://github.com/ecapri-dev/simulab-skill/blob/main/LICENSE

## MakeHuman — CC0 1.0
`apps/web/public/assets/human/{male,female}.glb`, `{male,female}.json` and the legacy `body.glb` are built by `scripts/build-human-asset.py` from MakeHuman's base mesh, macro targets and default skeleton (MakeHuman Team, released under CC0 1.0).
Source: https://github.com/makehumancommunity/makehuman

## BodyParts3D — CC BY-SA 2.1 Japan
`apps/web/public/assets/human/anatomy/*` (six layer GLB files and `parts.json`) are built by `scripts/build-anatomy-asset.py` from BodyParts3D 3.0. The meshes were simplified (triangle count reduced) and grouped into layers; these derived files are distributed under the same license.
BodyParts3D, © The Database Center for Life Science licensed under CC Attribution-Share Alike 2.1 Japan.
Source: https://dbarchive.biosciencedbc.jp/en/bodyparts3d/ · License: https://creativecommons.org/licenses/by-sa/2.1/jp/

## Bambu Studio — preset names only
`apps/web/lib/filament/bambu-table.ts` is a table of facts read by `scripts/bambu-names.mjs` from the profiles in Bambu Studio (AGPL-3.0): filament names, printer models, build sizes, extruder types, and which preset name goes with which printer and nozzle. No profile file, setting value (temperature, speed, flow, G-code) or source code is copied.
Source: https://github.com/bambulab/BambuStudio
