import manifest from "../../../../packages/checkers.json";

// 들여온 검사기의 저장소와 커밋 (scripts/sync-checkers.mjs가 packages/checkers.json에 적는다)
const tag = (dir: keyof typeof manifest.checkers) => `${manifest.checkers[dir].upstreamName}@${manifest.checkers[dir].commit.slice(0, 7)}`;
export const CHECKER_VERSION = { wiring: tag("wiring-lint"), print: tag("print-check"), tolerance: tag("tolerance") } as const;
