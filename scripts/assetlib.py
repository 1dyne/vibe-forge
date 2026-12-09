"""에셋을 만드는 스크립트들이 함께 쓰는 GLB 쓰기."""
import json, struct
import numpy as np

def smooth_normals(P, T):
    N = np.zeros_like(P, dtype=np.float64)
    fn = np.cross(P[T[:, 1]] - P[T[:, 0]], P[T[:, 2]] - P[T[:, 0]])
    for k in range(3): np.add.at(N, T[:, k], fn)
    return N / np.maximum(np.linalg.norm(N, axis=1, keepdims=True), 1e-12)

class Glb:
    """부품마다 노드 하나. 위치는 float32, 법선은 KHR_mesh_quantization의 정규화한 BYTE(점마다 4바이트)."""
    def __init__(self, copyright_text):
        self.doc = {"asset": {"version": "2.0", "generator": "dalgrak asset build", "copyright": copyright_text}, "extensionsUsed": ["KHR_mesh_quantization"], "extensionsRequired": ["KHR_mesh_quantization"],
                    "scene": 0, "scenes": [{"nodes": []}], "nodes": [], "meshes": [], "materials": [], "accessors": [], "bufferViews": [], "buffers": [{}]}
        self.bin = bytearray()
    def _view(self, data, target=None, stride=None):
        while len(self.bin) % 4: self.bin.append(0)
        view = {"buffer": 0, "byteOffset": len(self.bin), "byteLength": len(data)}
        if target: view["target"] = target
        if stride: view["byteStride"] = stride
        self.bin += data
        self.doc["bufferViews"].append(view)
        return len(self.doc["bufferViews"]) - 1
    def accessor(self, data, component, kind, count, target=None, stride=None, **more):
        self.doc["accessors"].append({"bufferView": self._view(data, target, stride), "componentType": component, "count": count, "type": kind, **more})
        return len(self.doc["accessors"]) - 1
    def material(self, name, rgba, roughness=0.8):
        m = {"name": name, "pbrMetallicRoughness": {"baseColorFactor": list(rgba), "metallicFactor": 0, "roughnessFactor": roughness}}
        if rgba[3] < 1: m["alphaMode"] = "BLEND"
        self.doc["materials"].append(m)
        return len(self.doc["materials"]) - 1
    def geometry(self, P, T, extra_attributes=None):
        P = np.asarray(P, dtype="<f4"); T = np.asarray(T)
        N = np.zeros((len(P), 4), dtype=np.int8); N[:, :3] = np.clip(np.round(smooth_normals(P.astype(np.float64), T) * 127), -127, 127)
        small = len(P) < 65536
        attributes = {
            "POSITION": self.accessor(P.tobytes(), 5126, "VEC3", len(P), 34962, min=P.min(axis=0).tolist(), max=P.max(axis=0).tolist()),
            "NORMAL": self.accessor(N.tobytes(), 5120, "VEC3", len(P), 34962, stride=4, normalized=True)}
        attributes.update(extra_attributes or {})
        return attributes, self.accessor(T.astype("<u2" if small else "<u4").tobytes(), 5123 if small else 5125, "SCALAR", int(T.size), 34963)
    def mesh(self, name, P, T, material, extra_attributes=None):
        attributes, indices = self.geometry(P, T, extra_attributes)
        self.doc["meshes"].append({"name": name, "primitives": [{"attributes": attributes, "indices": indices, "material": material}]})
        return len(self.doc["meshes"]) - 1
    def node(self, node, root=True):
        self.doc["nodes"].append(node)
        index = len(self.doc["nodes"]) - 1
        if root: self.doc["scenes"][0]["nodes"].append(index)
        return index
    def write(self, path):
        while len(self.bin) % 4: self.bin.append(0)
        self.doc["buffers"][0]["byteLength"] = len(self.bin)
        js = json.dumps(self.doc, separators=(",", ":"), ensure_ascii=False).encode("utf8")
        js += b" " * (-len(js) % 4)
        out = struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(self.bin)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(self.bin), 0x004E4942) + bytes(self.bin)
        open(path, "wb").write(out)
        return len(out)
