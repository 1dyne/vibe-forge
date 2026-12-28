import { z } from "zod";
import { MAX_FEATURES, MAX_INTERNALS, MAX_SHAPES, MAX_SPAN_MM } from "./limits";

// 형태와 정밀 목업의 입력. set_product_form·set_precise_mockup·submit_circuit·propose_design_change가 같은 것을 쓴다.

const S = MAX_SPAN_MM;
const at = z.number().min(-S).max(S), len = z.number().min(0.05).max(S), deg = z.number().min(-360).max(360);
const V3 = z.tuple([at, at, at]), Size = z.tuple([len, len, len]), Turn = z.tuple([deg, deg, deg]);
export const MeshRefSchema = z.object({ from: z.enum(["piece", "upload"]), id: z.string().trim().min(1).max(80) }).strict();
const hex = z.string().regex(/^#[0-9a-fA-F]{6}$/);
const quarter = z.union([z.literal(0), z.literal(90), z.literal(180), z.literal(270)]);

export const ShapePartSchema = z.object({
  name: z.string().min(1).max(60), primitive: z.enum(["box", "sphere", "cylinder", "cone"]).optional(), size: Size.optional(), position: V3,
  rotation: Turn.optional(), mesh: MeshRefSchema.optional(), color: hex.optional()
}).strict().superRefine((s, ctx) => {
  if (s.mesh) return;
  if (!s.primitive) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["primitive"], message: "primitive나 mesh 가운데 하나를 넣어 주세요" });
  if (!s.size) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["size"], message: "크기(size)를 넣어 주세요. mesh를 가리킬 때만 비울 수 있어요" });
});

export const productFormFields = {
  summary: z.string().min(1).max(800),
  answers: z.array(z.object({ question: z.string().min(1).max(200), answer: z.string().min(1).max(400) }).strict()).min(1).max(12),
  shape: z.array(ShapePartSchema).max(MAX_SHAPES),
  features: z.array(z.object({ name: z.string().min(1).max(60), kind: z.enum(["screen", "camera", "button", "speaker", "mic", "port", "light", "other"]), facing: z.enum(["front", "back", "top", "bottom", "left", "right"]), position: V3, size: z.tuple([len, len]), linkedRef: z.string().max(16).optional() }).strict()).max(MAX_FEATURES),
  internals: z.array(z.object({ ref: z.string().min(1).max(16), label: z.string().min(1).max(80), size: Size, position: V3, catalogId: z.string().max(60).optional(), rotation: quarter.optional(), sizeBasis: z.enum(["card", "datasheet", "measured", "assumed"]).optional(), stackedWith: z.array(z.string().max(16)).max(4).optional() }).strict()).max(MAX_INTERNALS),
  material: z.string().min(1).max(200)
};

const turn = Turn.optional(), radius = z.number().min(0).max(S).optional();
const Box = z.object({ shape: z.literal("box"), size: Size, at: V3, rotate: quarter.optional(), radius, turn }).strict();
const Cylinder = z.object({ shape: z.literal("cylinder"), diameter: len, length: len, at: V3, axis: z.enum(["x", "y", "z"]).optional(), turn }).strict();
const Solid = z.discriminatedUnion("shape", [
  Box, Cylinder,
  z.object({ shape: z.literal("hollowBox"), size: Size, at: V3, wall: len, floor: len, radius, openings: z.array(z.object({ wall: z.enum(["front", "back", "left", "right"]), offset: at, bottom: z.number().min(0).max(S), width: len, height: len }).strict()).max(8).optional(), turn }).strict(),
  z.object({ shape: z.literal("standoff"), diameter: len, hole: len, height: len, depth: len.optional(), at: V3, turn }).strict(),
  z.object({ shape: z.literal("mesh"), from: z.enum(["piece", "upload"]), id: z.string().trim().min(1).max(80), size: Size.optional(), at: V3, turn }).strict()
]);
const title = z.string().min(1).max(80), name = z.string().max(24), gap = z.number().min(0).max(S);
const Rule = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("gap"), title, a: name, b: name, axis: z.enum(["x", "y", "z"]), min: gap, max: gap.optional() }).strict(),
  z.object({ kind: z.literal("inside"), title, a: name, b: name, margin: gap.optional() }).strict(),
  z.object({ kind: z.literal("touch"), title, a: name, b: name, tolerance: z.number().min(0).max(5).optional() }).strict()
]);
export const MockupSchema = z.object({
  title, summary: z.string().min(1).max(800),
  parts: z.array(z.object({ id: z.string().regex(/^[a-z0-9][a-z0-9-]{0,23}$/), name: z.string().min(1).max(40), group: z.enum(["housing", "measured", "keepout"]), basis: z.enum(["measured", "datasheet", "assumed", "design"]), color: hex.optional(), note: z.string().max(200).optional(), explode: V3.optional(), catalogId: z.string().max(40).optional(), solids: z.array(Solid).min(1).max(12), cuts: z.array(z.discriminatedUnion("shape", [Box, Cylinder])).max(24).optional() }).strict()).min(1).max(40),
  mates: z.array(z.tuple([name, name])).max(40).optional(),
  rules: z.array(Rule).max(40).optional()
}).strict();
