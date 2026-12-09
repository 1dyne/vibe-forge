#!/usr/bin/env python3
"""사람 몸 기본 에셋을 만든다.

원본: MakeHuman의 기본 메시와 기본 뼈대(둘 다 CC0 1.0).
  https://github.com/makehumancommunity/makehuman  data/3dobjs/base.obj, data/rigs/default.mhskel
쓰는 법: python3 scripts/build-human-asset.py <base.obj> <default.mhskel>
만드는 것:
  apps/web/public/assets/human/body.glb   몸 겉면(눈알 포함). glTF 표준 좌표(미터, y가 위, +z가 앞, +x가 모형의 왼쪽), 키 1.7m, 발바닥이 y=0
  apps/web/lib/human-landmarks.json       관절 중심과 겉면의 부착 자리. 키에 대한 비율, 달그락 mm 좌표([x, y, z] = [모형의 왼쪽, 앞, 위])
"""
import json, struct, sys
from pathlib import Path
import numpy as np

HEIGHT_M = 1.7
obj_path, skel_path = sys.argv[1], sys.argv[2]
root = Path(__file__).resolve().parent.parent

V, faces, group = [], [], None
KEEP = {"body", "helper-l-eye", "helper-r-eye"}
for line in open(obj_path, encoding="utf8"):
    if line.startswith("v "): V.append([float(x) for x in line.split()[1:4]])
    elif line.startswith("g "): group = line.split()[1]
    elif line.startswith("f ") and group in KEEP: faces.append([int(x.split("/")[0]) - 1 for x in line.split()[1:]])
V = np.array(V, dtype=np.float64)

# 관절 중심: 뼈대 파일이 관절마다 메시의 점 번호 묶음을 준다(그 점들의 평균)
skel = json.load(open(skel_path, encoding="utf8"))
joint = {name: V[idx].mean(axis=0) for name, idx in skel["joints"].items()}
bone = {name: (joint[b["head"]], joint[b["tail"]]) for name, b in skel["bones"].items()}

used = sorted({i for f in faces for i in f})
remap = {old: new for new, old in enumerate(used)}
P = V[used]
tris = []
for f in faces:
    a = [remap[i] for i in f]
    for k in range(1, len(a) - 1): tris.append([a[0], a[k], a[k + 1]])
tris = np.array(tris, dtype=np.int64)

# 키 1.7m, 발바닥 y=0, 좌우 가운데 x=0
lo, hi = P.min(axis=0), P.max(axis=0)
scale = HEIGHT_M / (hi[1] - lo[1])
shift = np.array([(lo[0] + hi[0]) / 2, lo[1], 0.0])
fix = lambda p: (np.asarray(p) - shift) * scale
P = fix(P)
bone = {k: (fix(h), fix(t)) for k, (h, t) in bone.items()}

# 매끈한 법선
N = np.zeros_like(P)
fn = np.cross(P[tris[:, 1]] - P[tris[:, 0]], P[tris[:, 2]] - P[tris[:, 0]])
for k in range(3): np.add.at(N, tris[:, k], fn)
N /= np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)

def glb(path):
    pos, nor = P.astype("<f4").tobytes(), N.astype("<f4").tobytes()
    idx = tris.astype("<u2" if len(P) < 65536 else "<u4").tobytes()
    pad = lambda b, c=b"\0": b + c * (-len(b) % 4)
    chunks = [pad(pos), pad(nor), pad(idx)]
    offs = [0, len(chunks[0]), len(chunks[0]) + len(chunks[1])]
    doc = {
        "asset": {"version": "2.0", "generator": "dalgrak build-human-asset", "copyright": "CC0 1.0 - MakeHuman base mesh (makehumancommunity.org)"},
        "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0, "name": "body"}],
        "materials": [{"name": "body", "pbrMetallicRoughness": {"baseColorFactor": [0.85, 0.87, 0.86, 1], "metallicFactor": 0, "roughnessFactor": 0.85}}],
        "meshes": [{"name": "body", "primitives": [{"attributes": {"POSITION": 0, "NORMAL": 1}, "indices": 2, "material": 0}]}],
        "buffers": [{"byteLength": sum(map(len, chunks))}],
        "bufferViews": [{"buffer": 0, "byteOffset": offs[0], "byteLength": len(pos), "target": 34962}, {"buffer": 0, "byteOffset": offs[1], "byteLength": len(nor), "target": 34962}, {"buffer": 0, "byteOffset": offs[2], "byteLength": len(idx), "target": 34963}],
        "accessors": [
            {"bufferView": 0, "componentType": 5126, "count": len(P), "type": "VEC3", "min": P.min(axis=0).astype("f4").tolist(), "max": P.max(axis=0).astype("f4").tolist()},
            {"bufferView": 1, "componentType": 5126, "count": len(P), "type": "VEC3"},
            {"bufferView": 2, "componentType": 5123 if len(P) < 65536 else 5125, "count": int(tris.size), "type": "SCALAR"}]
    }
    js = pad(json.dumps(doc, separators=(",", ":")).encode(), b" ")
    binary = b"".join(chunks)
    out = struct.pack("<III", 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(binary)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(binary), 0x004E4942) + binary
    Path(path).write_bytes(out)
    return len(out)

# 겉면의 자리: 관절(또는 뼈의 가운데)에서 한 방향으로 쏜 선이 몸 겉면을 마지막으로 뚫고 나가는 점
A, E1, E2 = P[tris[:, 0]], P[tris[:, 1]] - P[tris[:, 0]], P[tris[:, 2]] - P[tris[:, 0]]
def surface(origin, direction):
    d = np.asarray(direction, float); d /= np.linalg.norm(d)
    h = np.cross(d, E2); det = (E1 * h).sum(axis=1)
    ok = np.abs(det) > 1e-12
    inv = np.where(ok, 1 / np.where(ok, det, 1), 0)
    s = origin - A; u = (s * h).sum(axis=1) * inv
    q = np.cross(s, E1); v = (q @ d) * inv
    t = (E2 * q).sum(axis=1) * inv
    hit = ok & (u >= 0) & (v >= 0) & (u + v <= 1) & (t > 1e-6) & (t < 0.35)
    if not hit.any(): raise SystemExit(f"겉면을 찾지 못했어요: {origin} {direction}")
    return origin + d * t[hit].max()
mid = lambda a, b, f=0.5: a + (b - a) * f
def across(axis, want):  # 뼈 방향에 수직이면서 want 쪽을 보는 방향
    axis = axis / np.linalg.norm(axis); w = np.asarray(want, float)
    return w - axis * (w @ axis)
FRONT, BACK, UP = [0, 0, 1], [0, 0, -1], [0, 1, 0]
head_c = mid(*bone["head"])
anchors = {
    "head": surface(head_c, FRONT + np.array([0, 0.35, 0])),
    "neck_back": surface(bone["neck01"][0], BACK),
    "upper_back": surface(mid(*bone["spine01"]), BACK),
    "mid_back": surface(mid(*bone["spine02"]), BACK),
    "lower_back": surface(mid(*bone["spine03"]), BACK),
    "pelvis_back": surface(mid(*bone["spine05"], 0.7), BACK),
    "chest": surface(mid(*bone["spine02"]), FRONT),
    "belly": surface(mid(*bone["spine04"]), FRONT),
    "waist_front": surface(mid(*bone["spine05"]), FRONT),
}
for side, sx in (("left", "L"), ("right", "R")):
    out = [1, 0, 0] if sx == "L" else [-1, 0, 0]
    sh, el, wr = bone[f"upperarm01.{sx}"][0], bone[f"lowerarm01.{sx}"][0], bone[f"wrist.{sx}"][0]
    hip, kn, an = bone[f"upperleg01.{sx}"][0], bone[f"lowerleg01.{sx}"][0], bone[f"foot.{sx}"][0]
    anchors |= {
        f"{side}_shoulder": surface(sh, UP),
        f"{side}_upper_arm": surface(mid(sh, el), across(el - sh, UP)),
        f"{side}_forearm": surface(mid(el, wr), across(wr - el, UP)),
        f"{side}_wrist": surface(mid(el, wr, 0.93), across(wr - el, UP)),
        f"{side}_thigh": surface(mid(hip, kn), across(kn - hip, out)),
        f"{side}_knee": surface(kn, FRONT),
        f"{side}_shin": surface(mid(kn, an), across(an - kn, FRONT)),
        f"{side}_ankle": surface(mid(kn, an, 0.93), across(an - kn, out)),
        f"{side}_foot_top": surface(mid(*bone[f"foot.{sx}"]), UP),
    }
# 달그락 mm 좌표 [왼쪽, 앞, 위]로 바꾸고 키에 대한 비율로 적는다
ratio = lambda p: [round(float(p[0]) / HEIGHT_M, 4), round(float(p[2]) / HEIGHT_M, 4), round(float(p[1]) / HEIGHT_M, 4)]
JOINTS = {"head": "head", "neck": "neck01", "chest": "spine02", "waist": "spine04", "pelvis": "spine05"}
joints = {k: ratio(bone[b][0]) for k, b in JOINTS.items()}
for side, sx in (("left", "L"), ("right", "R")):
    for k, b in {"shoulder": "upperarm01", "elbow": "lowerarm01", "wrist": "wrist", "hip": "upperleg01", "knee": "lowerleg01", "ankle": "foot", "toe": "toe1-1"}.items(): joints[f"{side}_{k}"] = ratio(bone[f"{b}.{sx}"][0])
size = glb(root / "apps/web/public/assets/human/body.glb")
ext = P.max(axis=0) - P.min(axis=0)
data = {
    "source": "MakeHuman base mesh + default skeleton (CC0 1.0), https://github.com/makehumancommunity/makehuman",
    "note": "키에 대한 비율. 좌표는 [모형의 왼쪽(+x), 앞(+y), 위(+z)], 발바닥이 0. 자세는 팔을 벌리고 선 자세.",
    "modelHeightM": HEIGHT_M, "extent": ratio(ext), "anchors": {k: ratio(v) for k, v in anchors.items()}, "joints": joints
}
(root / "apps/web/lib/human-landmarks.json").write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf8")
print(f"body.glb {size:,} bytes · 점 {len(P):,} · 삼각형 {len(tris):,} · 자리 {len(anchors)} · 관절 {len(joints)}")
