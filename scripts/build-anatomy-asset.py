#!/usr/bin/env python3
"""몸속 해부 구조 에셋(피부·뼈·근육·장기·혈관·신경)을 만든다.

원본: BodyParts3D 3.0 (성인 남성 한 사람의 전신 모델, 부품 934개).
  BodyParts3D, (c) The Database Center for Life Science, CC BY-SA 2.1 Japan. http://lifesciencedb.jp/bp3d/
  내려받은 곳: https://github.com/Kevin-Mattheus-Moerman/BodyParts3D (원본 OBJ를 STL로 바꾼 것)
쓰는 법: pip install fast-simplification; python3 scripts/build-anatomy-asset.py <BodyParts3D_data 폴더>
만드는 것 (apps/web/public/assets/human/anatomy/):
  skin.glb skeleton.glb muscles.glb organs.glb vessels.glb nervous.glb   부품마다 노드 하나(이름은 영어 해부학 이름, extras.id는 FMA 번호)
  parts.json                                                             부품마다 이름·층·계통·가운데·크기
좌표: glTF 표준(미터, y가 위, +z가 앞, +x가 몸의 왼쪽), 발바닥이 y=0. 원본을 면 수만 줄였고 모양과 자리는 바꾸지 않았다. 이 폴더의 파일은 원본과 같은 CC BY-SA 2.1 JP다.
"""
import collections, json, os, struct, sys
from pathlib import Path
import numpy as np
import fast_simplification
sys.path.insert(0, str(Path(__file__).resolve().parent))
from assetlib import Glb

src = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / "apps/web/public/assets/human/anatomy"
out.mkdir(parents=True, exist_ok=True)
CREDIT = "BodyParts3D, (c) The Database Center for Life Science, licensed under CC Attribution-Share Alike 2.1 Japan. Simplified for Dalgrak."

names, parents = {}, collections.defaultdict(set)
for i, line in enumerate(open(src / "parts_list_e.txt", encoding="utf8")):
    if i: a = line.rstrip("\n").split("\t"); names[a[0]] = a[1]
for fn in ("conventional_part_of.txt", "composite_parts.txt"):
    for i, line in enumerate(open(src / fn, encoding="utf8")):
        if not i: continue
        a = line.rstrip("\n").split("\t"); parents[a[2]].add(a[0]); names.setdefault(a[0], a[1]); names.setdefault(a[2], a[3])
def ancestors(x, seen=None):
    seen = set() if seen is None else seen
    for p in parents.get(x, ()):
        if p not in seen: seen.add(p); ancestors(p, seen)
    return seen

# 층: 어느 파일에 담는가. 여러 계통에 걸친 부품은 앞의 것을 따른다
ORDER = [("integumentary system", "skin"), ("skeletal system", "skeleton"), ("muscular system", "muscles"), ("nervous system", "nervous"), ("cardiovascular system", "vessels")]
BUDGET = {"skin": 40_000, "skeleton": 170_000, "muscles": 170_000, "organs": 90_000, "vessels": 50_000, "nervous": 60_000}
COLOR = {"skin": (0.86, 0.74, 0.66, 1), "skeleton": (0.93, 0.9, 0.82, 1), "muscles": (0.72, 0.27, 0.25, 1), "organs": (0.83, 0.52, 0.5, 1), "vessels": (0.7, 0.16, 0.2, 1), "nervous": (0.93, 0.82, 0.4, 1)}
HEART = ("heart", "atrium", "ventricle", "auricle", "valve", "pericard", "septum of heart", "myocardium")
def layer_of(pid):
    systems = {names.get(a, "") for a in ancestors(pid)}
    name = names.get(pid, "")
    if "cardiovascular system" in systems and any(k in name for k in HEART) and "system" not in name: return "organs", "cardiovascular system"
    for system, layer in ORDER:
        if system in systems: return layer, system
    rest = sorted(s for s in systems if s.endswith(" system"))
    return "organs", (rest[0] if rest else "other")

def read_stl(path):
    data = open(path, "rb").read()
    n = struct.unpack("<I", data[80:84])[0]
    tri = np.frombuffer(data, dtype=np.dtype([("n", "<f4", 3), ("v", "<f4", (3, 3)), ("a", "<u2")]), count=n, offset=84)["v"].reshape(-1, 3)
    P, inverse = np.unique(np.round(tri.astype(np.float64), 3), axis=0, return_inverse=True)
    T = inverse.reshape(-1, 3)
    return P, T[(T[:, 0] != T[:, 1]) & (T[:, 1] != T[:, 2]) & (T[:, 0] != T[:, 2])]

parts = []
for f in sorted(os.listdir(src / "stl")):
    pid = f[:-4]
    layer, system = layer_of(pid)
    P, T = read_stl(src / "stl" / f)
    parts.append({"id": pid, "name": names.get(pid, pid), "layer": layer, "system": system, "P": P, "T": T})
skin = next(p for p in parts if p["name"] == "skin")
lo, hi = skin["P"].min(axis=0), skin["P"].max(axis=0)
origin = np.array([(lo[0] + hi[0]) / 2, (lo[1] + hi[1]) / 2, lo[2]])
height_mm = float(hi[2] - lo[2])
# 원본(mm, z가 위, -y가 앞, +x가 왼쪽) → glTF(m, y가 위, +z가 앞, +x가 왼쪽)
def to_gltf(P):
    Q = P - origin
    return np.stack([Q[:, 0], Q[:, 2], -Q[:, 1]], axis=1) / 1000.0

index, total = [], {}
for layer, budget in BUDGET.items():
    mine = [p for p in parts if p["layer"] == layer]
    have = sum(len(p["T"]) for p in mine)
    ratio = min(1.0, budget / max(1, have))
    glb = Glb(CREDIT)
    material = glb.material(layer, COLOR[layer], 0.6 if layer in ("organs", "vessels") else 0.8)
    count = 0
    for p in mine:
        P, T = p["P"], p["T"]
        want = max(80, int(len(T) * ratio))
        if len(T) > want:
            P2, T2 = fast_simplification.simplify(P.astype(np.float32), T.astype(np.int32), target_count=want)
            P2, T2 = np.asarray(P2, dtype=np.float64), np.asarray(T2, dtype=np.int64)
            if len(T2) >= 4: P, T = P2, T2
        G = to_gltf(P)
        glb.node({"name": p["name"], "mesh": glb.mesh(p["name"], G, T, material), "extras": {"id": p["id"], "system": p["system"]}})
        count += len(T)
        full = to_gltf(p["P"]) * 1000.0  # 가운데와 크기는 줄이기 전의 모양에서 잰다
        mn, mx = full.min(axis=0), full.max(axis=0)
        d = lambda v: [round(float(v[0]), 1), round(float(v[2]), 1), round(float(v[1]), 1)]  # 달그락 mm 좌표 [왼쪽, 앞, 위]
        index.append({"id": p["id"], "name": p["name"], "layer": layer, "system": p["system"], "center": d((mn + mx) / 2), "size": d(mx - mn)})
    size = glb.write(out / f"{layer}.glb")
    total[layer] = {"parts": len(mine), "triangles": count, "bytes": size}
    print(f"{layer}: 부품 {len(mine)} · 삼각형 {have:,} → {count:,} · {size:,} bytes")
meta = {"source": "BodyParts3D 3.0", "credit": CREDIT, "license": "CC BY-SA 2.1 JP", "licenseUrl": "https://creativecommons.org/licenses/by-sa/2.1/jp/deed.en",
        "note": "성인 남성 한 사람의 전신. center와 size는 mm, 좌표는 [몸의 왼쪽(+x), 앞(+y), 위(+z)], 발바닥이 0, 몸 가운데가 x=0.", "heightMm": round(height_mm, 1), "layers": total, "parts": sorted(index, key=lambda p: (p["layer"], p["name"]))}
(out / "parts.json").write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8")
print("키", round(height_mm), "mm · 부품", len(index))
