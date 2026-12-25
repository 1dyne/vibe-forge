"use client";
import { MockupView, type MockupViewProps } from "../../mockup-view";
import { DEMO_LIVE } from "./records";

export default function DemoView({ caseKey, record, fit, facts, theme, body, live }: Pick<MockupViewProps, "record" | "fit" | "facts" | "theme"> & { caseKey: string; body?: string; live: boolean }) {
  const dark = theme === "dark";
  return <main data-case={caseKey} style={{ minHeight: "100dvh", padding: 12, background: dark ? "#0E1211" : "#EDEEF0" }}>
    <div style={{ maxWidth: 900, margin: "0 auto" }}>
      <MockupView record={record} fit={fit} facts={facts} theme={theme} initialBodyId={body} live={live ? { title: "작동 목업", html: DEMO_LIVE } : null} />
    </div>
  </main>;
}
