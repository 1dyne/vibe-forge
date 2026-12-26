"use client";
import type { LocalProject } from "../lib/project-types";
import { projectNeeds } from "../lib/needs";
import { IconFlag } from "./icons";

/** 필요한 것: 부품 말고 컴퓨터·계정·돈이 드는 단계. 사기 전에 알아야 한다 (lib/needs.ts) */
export default function NeedsCard({ project, codeCost }: { project: LocalProject; codeCost?: string | null }) {
  const needs = projectNeeds(project, codeCost);
  if (!needs.length) return null;
  return <section className="tab-card needs" aria-label="필요한 것" data-call="needs">
    <header><IconFlag size={18} /><b>필요한 것</b><span className="count">{needs.length}가지</span></header>
    <ul className="wait-lines">{needs.map((n) => <li key={n.name}><span><b>{n.name}</b><small>{n.why}</small>{n.note && <small>{n.note}</small>}</span></li>)}</ul>
  </section>;
}
