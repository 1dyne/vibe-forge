// 만들기(Build) 가이드. 화면과 서버가 함께 읽는다(Node 모듈 없음).
export * from "./types";
export { printJobs, setPrintEstimator, shapeEstimator, stubEstimator, minutesText, type PrintEstimate, type PrintEstimator } from "./print-estimate";
export { generateSteps, contextOf, josa, SAFETY_LINE } from "./steps";
export { deriveSessions, outcomeOf, type SessionOptions } from "./sessions";
export { stepDiagram, WIRE_HEX } from "./diagram";
export { symptomsFor, reportStuck, resolveStuck, effectiveSteps, chiefText, askText, StuckError, type StuckInput, type ResolveInput } from "./stuck";
export { deriveBuildGuide, serverSteps, ensureBuildGuide, checkReadiness, viewBuildGuide, guideBrief, guideBasis, guideStale, recordStep, emptyState, testCasesFrom, GuideError, type BuildView, type CurrentView, type SessionView, type StepView } from "./guide";
export { stepTalks, talksFor, isTalkOf, type StepTalk } from "./step-talk";
export { withCuts, cutRows, cutText, cutLength, cutColor, MEASURE_TIP, STRIP_MM, type WireCut, type CutRow, type CutList } from "./wire-cut";
export { editSteps, type EditInput, type EditReport } from "./own-steps";
export { chooseWay, connectWay, solderDirect, type ConnectWay } from "./connect-way";
