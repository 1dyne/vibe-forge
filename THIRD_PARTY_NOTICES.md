# Third-party notices

## @wokwi/elements 1.9.2 — MIT License
Copyright (c) 2020 Uri Shaked

Used to draw real-looking parts (Arduino UNO/Nano, ESP32 DevKit V1, LED, resistor, pushbutton, SG90 servo, SSD1306, buzzer, potentiometer) in the assembly guide. Pin names and positions in `apps/web/lib/parts/wokwi-pins.json` were extracted from the package sources.
Source: https://github.com/wokwi/wokwi-elements · License: https://github.com/wokwi/wokwi-elements/blob/main/LICENSE

## Part card facts
Each card in `apps/web/lib/parts/catalog.ts` lists its own `sourceUrls` and `verifiedAt`. Values that could not be confirmed against a source are left `null` (shown as "확인 필요").

## ecapri-dev/simulab-skill — MIT License
Copyright (c) 2026 ecapri-dev (@0xKapri)

The 3D bench's drawing layer follows SimuLab's method and review checklist (object fills 60–70 % of the frame, callout labels with leader lines that must not overlap, a cross-section inset marked "not to scale", review on contact sheets). The solder thermal model in `apps/web/lib/bench/solder-model.ts` is a TypeScript re-implementation of the structure of `demos/lab03-cautin/model.js` (joint temperature approaching the tip with a time constant, flux burning, wetting vs. a cold ball, pad damage, verdict order) and reuses its assumed constants (time constants 1.0 s / 1.5 s, feed 3 mm/s, 1.5–4.5 mm of wire, pad damage rate). No SimuLab code was copied verbatim and none of its scripts were run. Every number is shown as an assumption ("가정") on screen, because the primary sources could not be opened from this environment.
Source: https://github.com/ecapri-dev/simulab-skill · License: https://github.com/ecapri-dev/simulab-skill/blob/main/LICENSE
