// 작동 목업의 틀이 읽는 OrbitControls. 처음 값만 다르다: 바닥 아래로는 돌아가지 않는다(바닥 밑에서 보면 물건이 보이지 않는다).
// 밑면을 보여 줘야 하는 목업은 controls.maxPolarAngle을 스스로 정하면 된다 (scripts/run-next.mjs가 놓는다).
import { OrbitControls as Base } from "./OrbitControls.base.js";

export class OrbitControls extends Base {
  constructor(camera, element) { super(camera, element); this.maxPolarAngle = Math.PI * 0.495; }
}
