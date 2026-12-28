"use client";
import type { LocalProject } from "../lib/project-types";
import type { JoEntry } from "../lib/jo-chat";
import { boardCatalogId, boardFlashFor, hasSketch, starterCodeOnly, unitCodeReady } from "../lib/firmware-shared";
import { deviceCodeMade, setupStepName, spaceHasCode, wantsHelper } from "../lib/linux-device";
import { codeMakeText, codeMaking, needsCodeMake, unitCodeText } from "../lib/turn-cost";
import { uploadOutline } from "../lib/firmware-steps";
import { guideIdByName } from "../lib/firmware-guide";
import { uploadsHere } from "../lib/build-guide/finish";
import { hasUnits, unitsOf } from "../lib/units";
import { withPlace } from "../lib/unit-places";
import { askFlashGuide } from "./firmware-flash";
import UploadCard, { CodeMakeCard, LinuxCodeCard } from "./upload-card";
import type { Device } from "./upload-run";

/** 펌웨어 카드가 화면에서 받는 것. 만들기의 단계와 '펌웨어' 자리가 같은 것을 넘긴다 */
export type FirmwareProps = {
  project: LocalProject; busy: boolean; /** 달그락이 지금 코드를 쓰고 있다 */ making?: boolean; /** '코드 만들기'의 예상 비용 */ codeCost?: { line: string; short: boolean } | null;
  onProject: (p: LocalProject) => void; onAsk: (text: string) => void; onJo?: (entry: JoEntry) => void; /** 문서를 연다 */ onDetail: (itemId?: string) => void;
};
/** 보드에 올릴 코드가 있는가 (장치 하나짜리 설계) */
export const codeThere = (project: LocalProject): boolean => unitsOf(project.build?.blueprint).some((u) => u.platform === "linux") ? deviceCodeMade(project) : (hasSketch(project) && !starterCodeOnly(project)) || spaceHasCode(project);

/** 한 대의 펌웨어 카드: 코드가 없으면 '코드 만들기', 있으면 올리기. 고르는 규칙이 두 곳에 있으면 한쪽만 고쳐진다 */
export default function DeviceFirmware({ device: raw, project, busy, making = false, codeCost = null, onProject, onAsk, onJo, onDetail }: FirmwareProps & { device?: Device }) {
  const device = raw && withPlace(project, raw), units = unitsOf(project.build?.blueprint), unit = device?.unitId ? units.find((u) => u.id === device.unitId) : undefined;
  const linux = device?.unitId ? unit?.platform === "linux" : units.some((u) => u.platform === "linux"), busyMaking = codeMaking(project, busy, making);
  if (linux && wantsHelper(project)) return null; // 달그락 연결 앱을 돌리는 기기: 넣는 순서는 그 단계 하나에 있다
  if (device?.unitId && hasUnits(project.build?.blueprint) && !linux) {
    const id = boardCatalogId(project, device.unitId), here = !!boardFlashFor(id)?.browserFlash;
    return unitCodeReady(project, device.unitId) && !busyMaking
      ? <UploadCard key={`${device.unitId}#${device.instance ?? ""}`} device={device} project={project} onProject={onProject} onAsk={onAsk} onJo={onJo} onCode={() => onDetail("document:code")} onDetail={() => { askFlashGuide(project.id, device.unitId, device.instance); onDetail(project.testPlan ? "document:tests" : "document:code"); }} />
      : <CodeMakeCard busy={busy || making} cost={codeCost} device={device.label} here={here} outline={uploadOutline(id, here)} onMake={() => onAsk(unitCodeText(unit?.name ?? "이 장치"))} />;
  }
  if (busyMaking || needsCodeMake(!!project.build, codeThere(project))) return <CodeMakeCard busy={busy || making} cost={codeCost} linux={linux} here={uploadsHere(project)} outline={uploadOutline(boardCatalogId(project) ?? guideIdByName(project.build?.blueprint.board), uploadsHere(project))} step={setupStepName(project)} onMake={() => onAsk(codeMakeText(!!linux))} />;
  if (linux) return <LinuxCodeCard project={project} onProject={onProject} onDetail={() => onDetail("document:code")} />;
  return project.build || project.codeSpace ? <UploadCard project={project} onProject={onProject} onAsk={onAsk} onJo={onJo} onCode={() => onDetail("document:code")} onDetail={() => onDetail(project.testPlan ? "document:tests" : "document:code")} /> : null;
}
