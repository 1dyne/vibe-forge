// 들여온 검사기 소스(packages/wiring-lint·print-check·tolerance)는 TypeScript ESM 관례대로
// 상대 경로를 "./check.js"처럼 .js로 적는다. tsc·vitest는 이것을 ./check.ts로 찾지만 Turbopack은 못 찾는다.
// 소스를 손으로 고치지 않으려고, 빌드할 때만 상대 경로의 .js 꼬리를 떼어 넘긴다(next.config.ts의 turbopack.rules).
// 바꾸는 것: from "./x.js" / from '../y/z.js' / import("./x.js") 의 ".js"만. 그 밖의 글자는 그대로다.
module.exports = function checkerImportLoader(source) {
  return source.replace(/(\bfrom\s*|\bimport\s*\(\s*)(["'])(\.{1,2}\/[^"'\n]*?)\.js\2/g, "$1$2$3$2");
};
