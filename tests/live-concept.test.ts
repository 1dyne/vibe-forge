import { describe, expect, it } from "vitest";
import { ConceptInput, buildConcept } from "../apps/web/lib/concept";
import { liveDocument, liveHtmlProblems } from "../apps/web/lib/live-concept";

// 작동 목업: 달그락이 짠 HTML·JS를 스케치로 받고, 격리된 틀에 넣을 문서로 만든다.
describe("작동 목업 (show_concept의 html)", () => {
  const html = `<div id="app"></div><script type="module">import * as THREE from 'three'; import { OrbitControls } from 'three/addons/controls/OrbitControls.js'; document.getElementById('app').textContent = THREE.REVISION;</script>`;

  it("html을 받으면 live 스케치가 된다", () => {
    const built = buildConcept(ConceptInput.parse({ title: "라이터 작동 목업", html }), "chief", "id-1", "2026-12-22T00:00:00.000Z");
    expect(built.errors).toEqual([]);
    expect(built.concept?.kind).toBe("live");
    expect(built.concept?.html).toBe(html);
  });

  it("html과 3D 도형을 함께 넣으면 받지 않는다", () => {
    const built = buildConcept(ConceptInput.parse({ title: "둘 다", html, parts: [{ name: "몸통", primitive: "box", size: [10, 10, 10], position: [0, 0, 0] }] }), "chief", "id-2", "2026-12-22T00:00:00.000Z");
    expect(built.concept).toBeUndefined();
  });

  it("바깥 주소와 네트워크 요청은 이유와 함께 돌려보낸다", () => {
    expect(liveHtmlProblems(`<script src="https://cdn.example.com/three.js"></script>`).join(" ")).toContain("import * as THREE from 'three'");
    expect(liveHtmlProblems(`<script type="module">import * as THREE from "https://esm.sh/three";</script>`)).toHaveLength(1);
    expect(liveHtmlProblems(`<script>fetch("/api/projects")</script>`).join(" ")).toContain("네트워크");
    expect(liveHtmlProblems(html)).toEqual([]);
  });

  it("틀에 넣는 문서는 바깥을 막고 three.js만 이 사이트에서 읽는다", () => {
    const doc = liveDocument(html, "https://forge.example");
    expect(doc).toContain("default-src 'none'");
    expect(doc).toContain("connect-src 'none'");
    expect(doc).toContain("script-src 'unsafe-inline' https://forge.example/vendor/three/");
    expect(doc).toContain(`"three":"https://forge.example/vendor/three/three.module.min.js"`);
    expect(doc).toContain(`"three/addons/":"https://forge.example/vendor/three/addons/"`);
    // 정책이 달그락의 코드보다 먼저 와야 한다
    expect(doc.indexOf("Content-Security-Policy")).toBeLessThan(doc.indexOf(html));
  });
});
