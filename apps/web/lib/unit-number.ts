import type { DesignUnit } from "./units";

// 같은 장치 여러 대의 번호를 올리는 순간에 코드에 넣는다. 저장된 코드는 바꾸지 않는다.
// 사람이 한 대마다 파일을 열어 숫자를 고치면 하나쯤 잊고, 번호가 같은 두 대는 한 대로 보인다.

type File = { name: string; content: string };
const plain = (v: string) => /^-?\d+(\.\d+)?$|^(true|false)$|^0x[0-9a-f]+$/i.test(v);

/** set: 이 한 대의 번호가 실제로 코드에 들어갔다. 코드가 번호를 쓰지 않으면 false이고, 화면이 그렇다고 말한다 */
export function numberFiles<F extends File>(files: F[], unit: Pick<DesignUnit, "count" | "instances"> | null | undefined, instance: string | null | undefined): { files: F[]; set: boolean | null } {
  const at = unit && unit.count > 1 && instance ? unit.instances.findIndex((i) => i.id === instance) : -1;
  if (!unit || at < 0) return { files, set: null };
  const uses = files.some((f) => !/^unit_config\.(h|py)$/i.test(f.name) && (/\.py$/i.test(f.name) ? /\bunit_config\b|\bUNIT(_INDEX|_TABLE)?\b/.test(f.content.replace(/#.*$/gm, "")) : /\bUNIT(_INDEX|_TABLE)?\b/.test(f.content.replace(/\/\/.*$/gm, ""))));
  let set = false;
  const made = files.map((f) => {
    let content = f.content.replace(/^([ \t]*#define[ \t]+UNIT_INDEX[ \t]+|UNIT_INDEX[ \t]*=[ \t]*)\d+/m, (_m, head: string) => { if (uses) set = true; return `${head}${at}`; });
    // 코드가 번호표 대신 같은 이름의 값(예: NODE_ID)을 직접 적어 두었으면 그 값을 바꾼다
    for (const [name, value] of Object.entries(unit.instances[at].settings ?? {})) {
      const put = (old: string) => (old.startsWith('"') ? JSON.stringify(value) : plain(value) ? value : null);
      const swap = (all: string, head: string, old: string) => { const next = put(old); if (next == null) return all; set = true; return head + next; };
      content = content.replace(new RegExp(`^([ \\t]*#define[ \\t]+${name}[ \\t]+)("[^"\\n]*"|[\\w.+-]+)`, "m"), swap)
        .replace(new RegExp(`^([ \\t]*(?:(?:static|const|constexpr)[ \\t]+)+[\\w:* \\t]+?\\b${name}(?:\\[\\])?[ \\t]*=[ \\t]*)("[^"\\n]*"|[\\w.+-]+)(?=[ \\t]*;)`, "m"), swap);
    }
    return content === f.content ? f : { ...f, content };
  });
  return { files: made, set };
}
