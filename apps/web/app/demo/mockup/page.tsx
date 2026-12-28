import type { Metadata } from "next";
import { checkShape } from "../../../lib/shape/fit";
import { bodyPrintFacts } from "../../../lib/shape/print-service";
import { DEMO_RECORDS } from "./records";
import DemoView from "./demo-view";

export const metadata: Metadata = { title: "목업 보기", robots: { index: false } };
export const dynamic = "force-dynamic";

// 목업 보기(app/mockup-view.tsx)를 따로 띄워 확인하는 자리. 프로젝트 없이 견본 기록으로 그린다.
// /demo/mockup?case=two|fail|big|tall&theme=light|dark&body=<id>
export default async function Page({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const q = await searchParams;
  const key = q.case && q.case in DEMO_RECORDS ? (q.case as keyof typeof DEMO_RECORDS) : "two";
  const record = DEMO_RECORDS[key];
  // 출력 정보는 서버가 껍데기를 실제로 깎아 잰 값이다(프로젝트 화면과 같은 길)
  const facts = (await Promise.all(record.bodies.filter((b) => b.printable).map((b) => bodyPrintFacts(b)))).flat();
  return <DemoView caseKey={key} record={record} fit={checkShape(record)} facts={facts} theme={q.theme === "dark" ? "dark" : q.theme === "light" ? "light" : "auto"} body={q.body} live={q.live === "1"} />;
}
