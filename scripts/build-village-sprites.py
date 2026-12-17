"""다인이 그린 달그락·조 스프라이트 시트(512px 프레임, SpriteFrame JSON)를 달그락 마을용으로 변환한다.

- apps/web/public/village/sprites/<이름>.webp : 192px 프레임을 가로 한 줄로 이어 붙인 스트립 (CSS steps(n)로 재생)
- apps/web/lib/village/sprites.json : 이름별 프레임 수와 한 바퀴 시간(ms). 화면(app/village/sprite.tsx)이 읽는다.
원본은 asset/village/ 에 그대로 보관한다. 그림은 줄이기만 하고 고치지 않는다.
실행: python3 scripts/build-village-sprites.py
"""
import json
from pathlib import Path
from PIL import Image

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / "asset" / "village"
OUT = ROOT / "apps" / "web" / "public" / "village" / "sprites"
META = ROOT / "apps" / "web" / "lib" / "village" / "sprites.json"
SIZE = 192

OUT.mkdir(parents=True, exist_ok=True)
meta = {}
for sheet_json in sorted(SRC.glob("*.json")):
    name = sheet_json.stem
    info = json.loads(sheet_json.read_text())
    sheet = Image.open(SRC / f"{name}.png").convert("RGBA")
    frames = info["frames"]
    strip = Image.new("RGBA", (SIZE * len(frames), SIZE), (0, 0, 0, 0))
    for i, f in enumerate(frames):
        b = f["frame"]
        cell = sheet.crop((b["x"], b["y"], b["x"] + b["w"], b["y"] + b["h"])).resize((SIZE, SIZE), Image.LANCZOS)
        strip.paste(cell, (i * SIZE, 0))
    strip.save(OUT / f"{name}.webp", "WEBP", quality=88, method=6)
    sheet.crop((0, 0, 512, 512)).resize((SIZE, SIZE), Image.LANCZOS).save(OUT / f"{name}-still.webp", "WEBP", quality=90, method=6)
    meta[name] = {"frames": len(frames), "ms": sum(int(f.get("duration", 80)) for f in frames)}
META.parent.mkdir(parents=True, exist_ok=True)
META.write_text(json.dumps(meta, ensure_ascii=False, indent=2) + "\n")
print(json.dumps(meta))
