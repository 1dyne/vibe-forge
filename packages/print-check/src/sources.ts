// Pages opened in the source-verification pass of 2026-12-01 (fetched with curl through the session proxy and read
// as text). Each constant quotes the figure the rules use. Do not add a source here that was not opened.

const ON = "accessed 2026-12-01";

export const SRC = {
  hubsFdm: `Hubs / Protolabs Network, "How to design parts for FDM 3D printing", https://www.hubs.com/knowledge-base/how-design-parts-fdm-3d-printing/ (${ON})`,
  hubsSnap: `Hubs / Protolabs Network, "How to design snap-fit joints for 3D printing", https://www.hubs.com/knowledge-base/how-design-snap-fit-joints-3d-printing/ (${ON})`,
  hubsHinge: `Hubs / Protolabs Network, "How to design living hinges for 3D printing", https://www.hubs.com/knowledge-base/how-design-living-hinges-3d-printing/ (${ON})`,
  hubsEnclosure: `Hubs / Protolabs Network, "Enclosure design for 3D printing: step-by-step guide", https://www.hubs.com/knowledge-base/enclosure-design-3d-printing-step-step-guide/ (${ON})`,
  prusa: `Prusa Knowledge Base, "Modeling with 3D printing in mind", https://help.prusa3d.com/article/modeling-with-3d-printing-in-mind_164135 (${ON})`,
  protolabsFdm: `Protolabs, "FDM Design Guidelines and Capabilities", https://www.protolabs.com/services/3d-printing/fused-deposition-modeling/ (${ON})`,
  formlabs: `Formlabs, "Form 4 design guide", https://formlabs.com/white-papers/form-4-design-guide/ (${ON})`,
  cura: "Ultimaker Cura resources/definitions/fdmprinter.def.json at commit 1a221ec29a86960d16a412940becc1f63534c41f (github.com/Ultimaker/Cura, accessed 2026-11-29)"
} as const;
