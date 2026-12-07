// 달그락 서버에서 실행하지 않는 코드(파이썬·Node 서버 등)를 어디서 어떻게 돌리는지 알려 주는 안내.
// 파일 이름만 보고 만든다(서버·브라우저 공용, 순수 함수).

export type RunStep = { title: string; where: string; commands: string[]; note?: string };
export type RunGuide = { serverCode: boolean; steps: RunStep[] };

export const NOT_RUN_HERE = "파이썬·Node 같은 서버 프로그램은 달그락 서버에서 실행하지 않아요. 묶음을 내려받아 내 컴퓨터나 리눅스 기기(라즈베리파이 등)에서 돌려요.";

const dirOf = (path: string) => (path.includes("/") ? path.slice(0, path.lastIndexOf("/")) : ".");

/** 장치를 따로 적은 설계의 장치 하나(폴더와 플랫폼). lib/code-space/design-link.ts의 runUnits가 만든다 */
export type RunUnit = { id: string; name: string; dir: string; platform: "arduino" | "micropython" | "linux"; how: string };

export function runGuide(allPaths: string[], projectName = "project", units: RunUnit[] = []): RunGuide {
  const folder = projectName.replace(/[^A-Za-z0-9가-힣_-]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 40) || "project";
  const steps: RunStep[] = [];
  // 장치 폴더(units/<id>/)의 파일은 그 장치의 길로 안내한다: 리눅스 장치는 설정 묶음의 순서대로. 보드에 올리는 장치의 코드는 여기서 다루지 않는다
  for (const unit of units) {
    if (unit.platform !== "linux" || !allPaths.some((p) => p.startsWith(unit.dir))) continue;
    const here = (name: string) => allPaths.includes(`${unit.dir}${name}`);
    steps.push({
      title: `${unit.name} 프로그램 돌리기 (리눅스 컴퓨터)`, where: `${unit.name} · ${unit.how}`,
      commands: [
        `cd ${folder}/${unit.dir.replace(/\/$/, "")}`,
        ...(here("01-OS-준비.md") ? ["# 1) 01-OS-준비.md 대로 운영체제를 준비해요"] : []),
        ...(here("02-원격-접속-점검표.md") ? ["# 2) 02-원격-접속-점검표.md 를 위에서부터 따라 파일을 기기로 옮겨요"] : []),
        ...(here("first-boot-setup.sh") ? ["# 3) 기기 안에서 한 번:", "bash first-boot-setup.sh"] : []),
        ...(here("dalgeurak_app.py") ? ["# 4) 기기 안에서 직접 돌려 볼 때:", "~/dalgeurak/env/bin/python ~/dalgeurak/dalgeurak_app.py"] : [])
      ],
      note: "이 장치는 컴파일하지 않아요. 달그락 서버는 이 프로그램을 실행하지 않으니, 기기에서 돌려 보고 나온 글이나 오류를 달그락에게 붙여 주세요. 비밀번호와 토큰은 기기 안의 secrets.env에만 넣어요."
    });
  }
  const paths = allPaths.filter((p) => !units.some((u) => p.startsWith(u.dir)));
  const has =(re: RegExp) => paths.filter((p) => re.test(p));
  const py = has(/\.py$/i).filter((p) => !/^firmware\//.test(p));
  const requirements = has(/(^|\/)requirements\.txt$/);
  const packages = has(/(^|\/)package\.json$/);
  const nodeEntry = has(/(^|\/)(server|index|main|app)\.(m?js|ts)$/).filter((p) => !/^web\//.test(p) || packages.some((pkg) => dirOf(pkg) === dirOf(p)));
  const service = has(/\.service$/);
  const shell = has(/\.sh$/);
  if (py.length) {
    const entry = py.find((p) => /(^|\/)(main|app|server|run)\.py$/.test(p)) ?? py[0];
    const dir = dirOf(entry);
    steps.push({
      title: "파이썬 프로그램 돌리기", where: "내 컴퓨터 또는 리눅스 기기(라즈베리파이 등)의 터미널",
      commands: [`cd ${folder}${dir === "." ? "" : `/${dir}`}`, "python3 -m venv .venv", "source .venv/bin/activate   # 윈도는 .venv\\Scripts\\activate", ...(requirements.some((r) => dirOf(r) === dir) ? ["pip install -r requirements.txt"] : []), `python3 ${entry.split("/").pop()}`],
      note: "처음 한 번만 가상 환경(.venv)을 만들어요. 다음부터는 activate와 마지막 줄만 치면 돼요."
    });
  }
  if (packages.length || nodeEntry.length) {
    const dir = dirOf(packages[0] ?? nodeEntry[0]);
    steps.push({
      title: "Node 프로그램 돌리기", where: "내 컴퓨터 또는 리눅스 기기의 터미널 (Node.js가 설치돼 있어야 해요)",
      commands: [`cd ${folder}${dir === "." ? "" : `/${dir}`}`, ...(packages.length ? ["npm install", "npm start   # package.json에 start가 없으면 아래 줄"] : []), ...(nodeEntry.length ? [`node ${nodeEntry[0].split("/").pop()}`] : [])]
    });
  }
  if (service.length) {
    const name = service[0].split("/").pop()!;
    steps.push({
      title: "리눅스 기기에서 켤 때마다 저절로 돌게 하기", where: "리눅스 기기(라즈베리파이 등)의 터미널",
      commands: [`sudo cp ${service[0]} /etc/systemd/system/${name}`, "sudo systemctl daemon-reload", `sudo systemctl enable --now ${name}`, `journalctl -u ${name} -f   # 돌아가는 글 보기`],
      note: "서비스 파일 안의 경로(WorkingDirectory, ExecStart)가 기기에 푼 폴더와 같은지 먼저 확인해 주세요."
    });
  }
  if (shell.length && !steps.length) steps.push({ title: "스크립트 돌리기", where: "내 컴퓨터 또는 리눅스 기기의 터미널", commands: [`cd ${folder}`, `bash ${shell[0]}`] });
  return { serverCode: steps.length > 0, steps };
}

/** README에 넣는 글 */
export function runGuideText(paths: string[], projectName = "project", units: RunUnit[] = []): string {
  const guide = runGuide(paths, projectName, units);
  const head = "## 내 컴퓨터·리눅스 기기에서 돌리기\n1. 코드 화면의 '묶음 내려받기'로 zip을 받아 풀어요.\n2. 리눅스 기기로 옮기려면 같은 와이파이에서 `scp -r 폴더이름 사용자@기기주소:~/` 를 쓰거나 USB로 옮겨요.";
  if (!guide.steps.length) return `${head}\n3. 서버 프로그램(파이썬·Node)을 만들면 여기에 실행 순서가 생겨요. 코드 화면의 '실행 안내'에서도 볼 수 있어요.`;
  return `${head}\n\n${guide.steps.map((s) => `### ${s.title}\n어디서: ${s.where}\n\n\`\`\`\n${s.commands.join("\n")}\n\`\`\`${s.note ? `\n${s.note}` : ""}`).join("\n\n")}`;
}
