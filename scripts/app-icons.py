"""앱 아이콘을 만든다. 쓰는 법: python3 scripts/app-icons.py [dalgrak-helper 저장소 폴더]

원본은 다인이 준 기준 그림(asset/app-icon/reference.png)이다. 달그락은 브랜드 로고라 모양을 다시 그리지 않는다. 하는 일은 셋뿐이다.
  1. 배경 민트(#90CDC6, 휴대폰 화면을 찍으며 바뀐 색)를 웹 민트 #9DD2C8로 맞춘다. 선과 흰색은 그대로 둔다.
  2. 사진에서 잘려 나간 둥근 모서리는 캐릭터 원본(characters/idle.png)의 같은 자리로 채운다(기준 그림은 원본을 확대한 것이라 선이 이어진다).
  3. 아래쪽에 남은 지운 자국(작은 줄)을 배경색으로 덮는다.
Pillow, numpy, scipy가 있어야 한다.
"""
import io, struct, sys
from functools import lru_cache
from pathlib import Path
import numpy as np
from PIL import Image
from scipy import ndimage as nd

ROOT = Path(__file__).resolve().parent.parent
WEB = ROOT / "apps/web"
N = 750
BOX = (28, 17, 28 + N, 17 + N)              # 사진 안에서 아이콘이 있는 자리
SCALE, CX, CY = 3.801 * N / 600, 231.054, 195.023   # 기준 그림이 idle.png의 어디를 몇 배 키운 것인가(겹쳐 맞춘 값)
LINE, WHITE, MINT = (34, 34, 32), (254, 253, 248), (0x9D, 0xD2, 0xC8)


def recolor(pixels, mint, line, white):
    """세 색이 섞인 비율을 구해 새 색으로 다시 섞는다. 가장자리의 부드러움이 그대로 남는다"""
    p, a, b, c = (np.asarray(v, float) for v in (pixels, mint, line, white))
    basis = np.stack([b - a, c - a], 1)
    w = (p - a) @ np.linalg.pinv(basis).T
    w = np.clip(w, 0, 1); w /= np.maximum(w.sum(-1, keepdims=True), 1)
    w = np.clip((w - .12) / .76, 0, 1)   # 사진 압축이 남긴 얼룩만 지운다. 가장자리는 그대로
    m = np.asarray(MINT, float)
    return m + w @ np.stack([np.asarray(LINE, float) - m, np.asarray(WHITE, float) - m])


def rounded(size, radius, inset=0, soft=1.0):
    y, x = np.mgrid[0:size, 0:size] + .5
    lo, hi = radius, size - radius
    d = np.hypot(x - np.clip(x, lo, hi), y - np.clip(y, lo, hi))
    return np.clip((radius - inset - d) / soft + .5, 0, 1)


def master():
    shot = np.asarray(Image.open(ROOT / "asset/app-icon/reference.png").convert("RGB").crop(BOX), float)
    shot = recolor(shot, (144, 205, 198), LINE, WHITE)
    idle = Image.open(WEB / "public/characters/idle.png").convert("RGBA")
    flat = np.asarray(Image.alpha_composite(Image.new("RGBA", idle.size, "white"), idle).convert("RGB"), float)
    flat = nd.median_filter(flat, (5, 5, 1))   # 원본 선 안의 작은 티
    yy, xx = np.mgrid[0:N, 0:N]
    at = [(yy - N / 2) / SCALE + CY, (xx - N / 2) / SCALE + CX]
    whole = np.stack([nd.map_coordinates(flat[..., i], at, order=3, mode="nearest") for i in range(3)], -1)
    whole = recolor(whole, (154, 210, 201), (37, 37, 37), (255, 255, 255))
    plain = np.zeros((N, N), bool); plain[int(.6 * N):, :int(.74 * N)] = True   # 기준 그림에는 입이 없다
    whole[plain] = MINT
    inside = rounded(N, .235 * N, inset=7, soft=5)[..., None]
    out = shot * inside + whole * (1 - inside)
    out[int(.66 * N):, :int(.72 * N)] = MINT
    return Image.fromarray(np.clip(out + .5, 0, 255).astype(np.uint8))


square = master()
big = square.resize((N * 2, N * 2), Image.LANCZOS)


def full(size):
    return square.resize((size, size), Image.LANCZOS)


round_big = big.convert("RGBA")
round_big.putalpha(Image.fromarray((rounded(N * 2, .235 * N * 2) * 255).astype(np.uint8)))


@lru_cache
def tile(size):
    """모서리가 둥근 투명 아이콘(기준 그림의 생김새 그대로)"""
    return round_big.resize((size, size), Image.LANCZOS)


def png(image):
    buffer = io.BytesIO(); image.save(buffer, "PNG", optimize=True); return buffer.getvalue()


def ico(path, sizes):
    images = [png(tile(s)) for s in sizes]; offset = 6 + 16 * len(sizes)
    head = struct.pack("<HHH", 0, 1, len(sizes))
    for size, data in zip(sizes, images):
        head += struct.pack("<BBBBHHII", size % 256, size % 256, 0, 0, 1, 32, len(data), offset); offset += len(data)
    path.write_bytes(head + b"".join(images))


def icns(path):
    kinds = [(b"ic11", 32), (b"ic12", 64), (b"ic07", 128), (b"ic13", 256), (b"ic08", 256), (b"ic14", 512), (b"ic09", 512)]
    body = b"".join(kind + struct.pack(">I", len(data) + 8) + data for kind, data in ((k, png(tile(s))) for k, s in kinds))
    path.write_bytes(b"icns" + struct.pack(">I", len(body) + 8) + body)


square.save(ROOT / "asset/app-icon/square.png", optimize=True)
tile(64).save(WEB / "app/icon.png", optimize=True)
full(180).save(WEB / "app/apple-icon.png", optimize=True)        # iOS가 모서리를 깎으므로 꽉 채운다
ico(WEB / "app/favicon.ico", [16, 32, 48])
for folder in (WEB / "public/icons", WEB / "public/demo/icons"):
    if not folder.exists(): continue
    tile(192).save(folder / "icon-192.png", optimize=True)
    tile(512).save(folder / "icon-512.png", optimize=True)
    full(512).save(folder / "maskable-512.png", optimize=True)   # 안드로이드가 모양대로 깎는다
    full(180).save(folder / "apple-touch-icon.png", optimize=True)
if len(sys.argv) > 1:
    assets = Path(sys.argv[1]) / "assets"
    # 바로가기는 dalgrak-app.ico를 본다: 이름이 그대로면 윈도우가 기억해 둔 옛 그림을 계속 보인다. dalgrak.ico는 옛 바로가기용
    for name in ("dalgrak-app.ico", "dalgrak.ico"): ico(assets / name, [16, 20, 24, 32, 40, 48, 64, 128, 256])
    icns(assets / "dalgrak.icns")
    tile(512).save(assets / "dalgrak.png", optimize=True)
