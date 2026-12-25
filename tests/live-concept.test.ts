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
    expect(liveHtmlProblems(`<script src="https://cdn.example.com/chart.js"></script>`).join(" ")).toContain("바깥 스크립트");
    expect(liveHtmlProblems(`<script type="module">import confetti from "https://esm.sh/canvas-confetti";</script>`)).toHaveLength(1);
    expect(liveHtmlProblems(`<script>fetch("/api/projects")</script>`).join(" ")).toContain("네트워크");
    expect(liveHtmlProblems(html)).toEqual([]);
  });

  it("아티팩트로 만들던 온전한 문서와 CDN의 three.js를 그대로 받는다", () => {
    const artifact = `<!DOCTYPE html><html lang="ko"><head><title>목업</title><link href="https://fonts.googleapis.com/css2?family=Noto+Sans+KR" rel="stylesheet"></head><body><script type="importmap">{"imports":{"three":"https://cdn.jsdelivr.net/npm/three@0.160.0/build/three.module.js","three/addons/":"https://cdn.jsdelivr.net/npm/three@0.160.0/examples/jsm/"}}</script><script type="module">import * as THREE from 'three'; import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';</script></body></html>`;
    expect(liveHtmlProblems(artifact)).toEqual([]);
    const doc = liveDocument(artifact, "https://forge.example");
    expect(doc).toContain(`"three":"https://forge.example/vendor/three/three.module.min.js"`);
    expect(doc).toContain(`"three/addons/":"https://forge.example/vendor/three/addons/"`);
    expect(doc).not.toContain("jsdelivr");
    // 문서를 다시 감싸지 않고, 정책을 <head> 맨 앞에 넣는다
    expect(doc.match(/<html/g)).toHaveLength(1);
    expect(doc.indexOf("Content-Security-Policy")).toBeLessThan(doc.indexOf("<title>"));
    // 문서가 가져온 importmap 하나만 남는다
    expect(doc.match(/importmap/g)).toHaveLength(1);
    expect(liveDocument(`<script type="module">import * as THREE from "https://unpkg.com/three@0.160.0/build/three.module.js";</script>`, "https://forge.example")).toContain(`from "https://forge.example/vendor/three/three.module.min.js"`);
  });

  it("지킬 설계 의도(keeps)를 스케치에 남긴다", () => {
    const built = buildConcept(ConceptInput.parse({ title: "라이터", html, keeps: ["뚜껑은 오른쪽 경첩으로 열려요", "불꽃은 글루건 심으로 만들어요"] }), "chief", "id-3", "2026-12-22T00:00:00.000Z");
    expect(built.concept?.keeps).toEqual(["뚜껑은 오른쪽 경첩으로 열려요", "불꽃은 글루건 심으로 만들어요"]);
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
