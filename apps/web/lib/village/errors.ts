/** 마을의 규칙에 걸린 요청. 라우트가 message와 status 그대로 돌려준다 */
export class VillageError extends Error { constructor(message: string, public status = 400) { super(message); } }
