// 작동 목업의 틀이 'three'로 읽는 파일. 진짜 three.js를 그대로 내보내고, 카메라 하나만 바꾼다 (scripts/run-next.mjs가 놓는다).
// 틀이 홀쭉해지면('크게', 휴대폰을 세웠을 때) 카메라가 양옆을 잘라 낸다. 처음 보이던 폭이 그대로 들어오게 그만큼 넓게 그린다.
// 목업이 크기에 맞춰 스스로 카메라를 옮기거나 화각을 바꿨으면(같은 장면에서 거리·화각이 달라졌다) 그것을 따르고 손대지 않는다.
import { PerspectiveCamera as Base } from "./three.build.min.js";
export * from "./three.build.min.js";

export class PerspectiveCamera extends Base {
  updateProjectionMatrix() {
    super.updateProjectionMatrix();
    const wide = this.__wide ?? 1;
    if (wide === 1) return;
    this.projectionMatrix.elements[0] /= wide; this.projectionMatrix.elements[5] /= wide;
    this.projectionMatrixInverse.copy(this.projectionMatrix).invert();
  }
  // 그리기 직전마다 불린다
  updateMatrixWorld(force) {
    const aspect = this.aspect, far = this.position.length(), seen = this.__seen;
    if (Number.isFinite(aspect) && aspect > 0) {
      const own = seen && aspect !== seen.aspect && (Math.abs(far - seen.far) > seen.far * 0.04 || this.fov !== seen.fov);
      const base = !seen || own ? aspect : seen.base, wide = Math.max(1, base / aspect);
      // 세지 않는 속성으로 둔다: 카메라를 통째로 옮겨 적는 코드에 끼어들지 않는다
      Object.defineProperty(this, "__seen", { value: { aspect, far, fov: this.fov, base }, writable: true, configurable: true });
      if (wide !== (this.__wide ?? 1)) { Object.defineProperty(this, "__wide", { value: wide, writable: true, configurable: true }); this.updateProjectionMatrix(); }
    }
    super.updateMatrixWorld(force);
  }
}
