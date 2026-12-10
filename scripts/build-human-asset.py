#!/usr/bin/env python3
"""사람 몸(남·여) 에셋을 만든다. 겉면 + 뼈대(스키닝) + 관절·치수 표.

원본: MakeHuman의 기본 메시, 체형 타깃, 기본 뼈대와 가중치(모두 CC0 1.0).
  https://github.com/makehumancommunity/makehuman  (makehuman/data 아래)
쓰는 법: python3 scripts/build-human-asset.py <makehuman/data 폴더>
만드는 것 (apps/web/public/assets/human/):
  male.glb female.glb   겉면(눈알 포함)과 뼈대. 뼈마다 노드가 있고 겉면이 그 뼈를 따라 움직인다(glTF skin)
  male.json female.json 관절 자리, 마디(뼈 사이) 길이와 둘레, 몸통 둘레. mm, 좌표는 [몸의 왼쪽(+x), 앞(+y), 위(+z)], 발바닥이 0
체형: MakeHuman의 기본값(성인, 근육·체중 평균, 세 인종 타깃을 같은 비율로 섞음)에서 성별만 남/여로 둔 것. 사람을 잰 통계가 아니다.
좌표: glTF 표준(미터, y가 위, +z가 앞, +x가 몸의 왼쪽), 발바닥이 y=0. 뼈 노드는 돌리지 않은 상태에서 축이 세계 축과 같다.
"""
import json, sys
from pathlib import Path
import numpy as np
sys.path.insert(0, str(Path(__file__).resolve().parent))
from assetlib import Glb

data = Path(sys.argv[1])
out = Path(__file__).resolve().parent.parent / "apps/web/public/assets/human"
CREDIT = "CC0 1.0 - MakeHuman base mesh, targets, skeleton and weights (makehumancommunity.org). Built for Dalgrak."

V0, faces, group = [], [], None
KEEP = {"body", "helper-l-eye", "helper-r-eye"}
for line in open(data / "3dobjs/base.obj", encoding="utf8"):
    if line.startswith("v "): V0.append([float(x) for x in line.split()[1:4]])
    elif line.startswith("g "): group = line.split()[1]
    elif line.startswith("f ") and group in KEEP: faces.append([int(x.split("/")[0]) - 1 for x in line.split()[1:]])
V0 = np.array(V0, dtype=np.float64)
skel = json.load(open(data / "rigs/default.mhskel", encoding="utf8"))
weights = json.load(open(data / "rigs/default_weights.mhw", encoding="utf8"))["weights"]

def target(name):
    d = np.zeros_like(V0)
    for line in open(data / "targets" / name, encoding="utf8"):
        if line.startswith("#") or not line.strip(): continue
        a = line.split(); d[int(a[0])] = [float(a[1]), float(a[2]), float(a[3])]
    return d

used = sorted({i for f in faces for i in f})
remap = {old: new for new, old in enumerate(used)}
tris = []
for f in faces:
    a = [remap[i] for i in f]
    for k in range(1, len(a) - 1): tris.append([a[0], a[k], a[k + 1]])
tris = np.array(tris, dtype=np.int64)

# 뼈: 부모가 먼저 오게 차례를 잡는다
order, bones = [], skel["bones"]
def visit(name):
    if name in order: return
    if bones[name]["parent"]: visit(bones[name]["parent"])
    order.append(name)
for name in sorted(bones): visit(name)
bone_index = {name: i for i, name in enumerate(order)}

# 점마다 가장 센 뼈 넷
influence = [[] for _ in range(len(V0))]
for bone, pairs in weights.items():
    if bone not in bone_index: continue
    for vertex, w in pairs: influence[vertex].append((w, bone_index[bone]))
J = np.zeros((len(used), 4), dtype=np.uint8); W = np.zeros((len(used), 4), dtype=np.float32)
for new, old in enumerate(used):
    top = sorted(influence[old], reverse=True)[:4] or [(1.0, bone_index["head"])]
    total = sum(w for w, _ in top)
    for k, (w, b) in enumerate(top): J[new, k] = b; W[new, k] = w / total
main_bone = J[:, 0]

MM = {"dm": 100.0}
def build(sex):
    V = V0 + sum(target(f"macrodetails/{race}-{sex}-young.target") for race in ("caucasian", "asian", "african")) / 3.0
    P = V[used]
    lo, hi = P.min(axis=0), P.max(axis=0)
    shift = np.array([(lo[0] + hi[0]) / 2, lo[1], 0.0])
    fix = lambda p: (np.asarray(p) - shift) / 10.0  # dm → m
    P = fix(P)
    joint = {name: fix(V[idx].mean(axis=0)) for name, idx in skel["joints"].items()}
    head = {b: joint[bones[b]["head"]] for b in order}
    tail = {b: joint[bones[b]["tail"]] for b in order}

    glb = Glb(CREDIT)
    material = glb.material("body", (0.85, 0.87, 0.86, 1), 0.85)
    nodes = []
    for b in order:
        parent = bones[b]["parent"]
        t = head[b] - (head[parent] if parent else 0)
        nodes.append(glb.node({"name": b, "translation": [float(x) for x in t]}, root=False))
    for b in order:
        kids = [nodes[bone_index[c]] for c in order if bones[c]["parent"] == b]
        if kids: glb.doc["nodes"][nodes[bone_index[b]]]["children"] = kids
    ibm = np.zeros((len(order), 4, 4), dtype="<f4")
    for i, b in enumerate(order):
        m = np.eye(4); m[:3, 3] = -head[b]; ibm[i] = m.T  # glTF는 열 우선
    skin_accessor = glb.accessor(ibm.tobytes(), 5126, "MAT4", len(order))
    glb.doc["skins"] = [{"name": "skeleton", "joints": nodes, "inverseBindMatrices": skin_accessor, "skeleton": nodes[bone_index["root"]]}]
    extra = {"JOINTS_0": glb.accessor(J.tobytes(), 5121, "VEC4", len(P), 34962), "WEIGHTS_0": glb.accessor(W.astype("<f4").tobytes(), 5126, "VEC4", len(P), 34962)}
    mesh = glb.mesh("body", P, tris, material, extra)
    glb.node({"name": "body", "mesh": mesh, "skin": 0})
    glb.doc["scenes"][0]["nodes"].append(nodes[bone_index["root"]])
    size = glb.write(out / f"{sex}.glb")

    # 달그락 mm 좌표 [왼쪽, 앞, 위]
    d = lambda p: [round(float(p[0]) * 1000, 1), round(float(p[2]) * 1000, 1), round(float(p[1]) * 1000, 1)]
    def girth(points_2d):
        """한 면에 놓인 점들을 감싸는 둘레(볼록 껍질)"""
        pts = sorted(set(map(tuple, np.round(points_2d, 5))))
        if len(pts) < 3: return None
        cross = lambda o, a, b: (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0])
        lower, upper = [], []
        for p in pts:
            while len(lower) >= 2 and cross(lower[-2], lower[-1], p) <= 0: lower.pop()
            lower.append(p)
        for p in reversed(pts):
            while len(upper) >= 2 and cross(upper[-2], upper[-1], p) <= 0: upper.pop()
            upper.append(p)
        hull = np.array(lower[:-1] + upper[:-1])
        return float(np.linalg.norm(hull - np.roll(hull, -1, axis=0), axis=1).sum())
    def slab(center, axis, keep, half=0.012):
        """center를 지나고 axis에 수직인 면 가까이의 점을 그 면에 펼친다"""
        axis = axis / np.linalg.norm(axis)
        rel = P - center
        along = rel @ axis
        pick = (np.abs(along) < half) & keep
        if pick.sum() < 8: return None, None
        u = np.cross(axis, [0, 0, 1.0]); u = u / np.linalg.norm(u) if np.linalg.norm(u) > 1e-6 else np.array([1.0, 0, 0])
        v = np.cross(axis, u)
        flat = np.stack([rel[pick] @ u, rel[pick] @ v], axis=1)
        return flat, rel[pick] - np.outer(along[pick], axis)
    def cut(center, axis, keep, half=0.012):
        flat, rel = slab(center, axis, keep, half)
        if flat is None: return {}
        ext = lambda direction: round(float(max(0.0, (rel @ np.array(direction, float)).max())) * 1000, 1)
        # 가운데에서 겉면까지: 세계 축 여섯 방향(면에 놓인 방향만 뜻이 있다)
        return {"girthMm": round(girth(flat) * 1000, 1), "toSurfaceMm": {"left": ext([1, 0, 0]), "right": ext([-1, 0, 0]), "front": ext([0, 0, 1]), "back": ext([0, 0, -1]), "up": ext([0, 1, 0]), "down": ext([0, -1, 0])}}
    def members(*prefixes):
        ids = [bone_index[b] for b in order if any(b.startswith(p) for p in prefixes)]
        return np.isin(main_bone, ids)
    SEGMENTS = {  # 이름: (시작 관절의 뼈, 끝 관절의 뼈, 그 마디의 살을 끄는 뼈 이름의 앞머리)
        "upper_arm": ("upperarm01", "lowerarm01", ("upperarm",)), "forearm": ("lowerarm01", "wrist", ("lowerarm",)),
        "thigh": ("upperleg01", "lowerleg01", ("upperleg",)), "lower_leg": ("lowerleg01", "foot", ("lowerleg",)),
    }
    segments = {}
    for side, sx in (("left", "L"), ("right", "R")):
        for name, (a, b, prefixes) in SEGMENTS.items():
            p0, p1 = head[f"{a}.{sx}"], head[f"{b}.{sx}"]
            keep = members(*[f"{p}" for p in prefixes]) & ((P[:, 0] > 0) if sx == "L" else (P[:, 0] < 0))
            samples = []
            for t in (0.15, 0.5, 0.85):
                c = p0 + (p1 - p0) * t
                samples.append({"t": t, "center": d(c), **cut(c, p1 - p0, keep)})
            segments[f"{side}_{name}"] = {"from": d(p0), "to": d(p1), "lengthMm": round(float(np.linalg.norm(p1 - p0)) * 1000, 1), "samples": samples}
        foot0, foot1 = head[f"foot.{sx}"], head[f"toe1-1.{sx}"]
        sidepick = (P[:, 0] > 0) if sx == "L" else (P[:, 0] < 0)
        footpts = P[members("foot", "toe") & sidepick]
        segments[f"{side}_foot"] = {"from": d(foot0), "to": d(foot1), "lengthMm": round(float(footpts[:, 2].max() - footpts[:, 2].min()) * 1000, 1), "widthMm": round(float(footpts[:, 0].max() - footpts[:, 0].min()) * 1000, 1)}
        handpts = P[members("wrist", "finger", "metacarpal") & sidepick]
        wrist = head[f"wrist.{sx}"]
        far = handpts[np.argmax(np.linalg.norm(handpts - wrist, axis=1))]
        segments[f"{side}_hand"] = {"from": d(wrist), "to": d(far), "lengthMm": round(float(np.linalg.norm(far - wrist)) * 1000, 1)}
    torso = ~members("upperarm", "lowerarm", "wrist", "finger", "metacarpal", "shoulder", "clavicle")
    up = np.array([0, 1.0, 0])
    levels = {"neck": head["neck02"], "chest": (head["spine02"] + head["spine01"]) / 2, "under_bust": head["spine02"], "waist": head["spine03"], "navel": head["spine04"], "hip": (head["upperleg01.L"] + head["upperleg01.R"]) / 2,
              "head": (head["head"] + tail["head"]) / 2}
    for name, c in levels.items():
        keep = torso if name not in ("neck", "head") else members("neck", "head", "jaw", "special", "oris", "levator", "temporalis", "oculi", "orbicularis", "risorius", "eye", "tongue")
        if name not in ("neck", "head"): keep = ~members("upperarm", "lowerarm", "wrist", "finger", "metacarpal")
        center = np.array([0.0, c[1], c[2]])
        segments[name] = {"center": d(center), **cut(center, up, keep, half=0.008)}
    KEY = {"head": "head", "neck": "neck01", "chest": "spine02", "waist": "spine04", "pelvis": "spine05", "root": "root"}
    joints = {k: d(head[b]) for k, b in KEY.items()}
    joints["head_top"] = d([0, P[:, 1].max(), P[np.argmax(P[:, 1]), 2]])
    for side, sx in (("left", "L"), ("right", "R")):
        for k, b in {"clavicle": "clavicle", "shoulder": "upperarm01", "elbow": "lowerarm01", "wrist": "wrist", "hip": "upperleg01", "knee": "lowerleg01", "ankle": "foot", "toe": "toe1-1"}.items(): joints[f"{side}_{k}"] = d(head[f"{b}.{sx}"])
    ext = P.max(axis=0) - P.min(axis=0)
    info = {
        "source": "MakeHuman base mesh, macro targets, default skeleton and weights (CC0 1.0), https://github.com/makehumancommunity/makehuman",
        "license": "CC0 1.0",
        "note": "mm. 좌표는 [몸의 왼쪽(+x), 앞(+y), 위(+z)], 발바닥이 0, 몸 가운데가 x=0. 팔을 벌리고 선 자세에서 쟀어요. MakeHuman의 평균 체형이고, 사람을 잰 통계가 아니에요. toSurfaceMm은 그 자리의 가운데에서 겉면까지의 거리(세계 축 방향), girthMm은 그 자리를 감싸는 둘레예요.",
        "sex": sex, "heightMm": round(float(ext[1]) * 1000, 1), "armSpanMm": round(float(ext[0]) * 1000, 1), "pose": "팔을 벌리고 선 자세",
        "joints": joints, "segments": segments,
        "bones": {b: {"parent": bones[b]["parent"], "head": d(head[b]), "tail": d(tail[b])} for b in order},
    }
    (out / f"{sex}.json").write_text(json.dumps(info, ensure_ascii=False, separators=(",", ":")) + "\n", encoding="utf8")
    print(f"{sex}: {size:,} bytes · 키 {info['heightMm']}mm · 점 {len(P):,} · 삼각형 {len(tris):,} · 뼈 {len(order)} · 허리 {segments['waist'].get('girthMm')} 가슴 {segments['chest'].get('girthMm')} 엉덩이 {segments['hip'].get('girthMm')} 허벅지 {segments['left_thigh']['samples'][1].get('girthMm')} 손목 {segments['left_forearm']['samples'][2].get('girthMm')}")

for sex in ("male", "female"): build(sex)
