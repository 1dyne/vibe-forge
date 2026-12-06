import { z } from "zod";

// create_project·record_brainstorm 도구가 받는 계획의 모양 (lib/mcp-tools.ts).
const slotKeys = ["power", "wireless", "sensing", "actuation", "data_sink", "form", "runtime", "fab"] as const;
const taskKinds = ["confirm_spec", "confirm_availability", "measure", "run_firmware", "provide_info"] as const;

export const PlanSchema = z.object({
  projectName: z.string().min(1).max(80),
  oneLiner: z.string().min(1).max(240),
  reply: z.string().min(1).max(2400),
  slotUpdates: z.array(z.object({
    key: z.enum(slotKeys),
    status: z.enum(["empty", "assumed", "filled"]),
    valueText: z.string().nullable(),
    assumption: z.string().nullable(),
    acknowledged: z.boolean()
  }).strict()).max(8),
  tasks: z.array(z.object({
    kind: z.enum(taskKinds),
    title: z.string().min(1).max(100),
    plain: z.string().min(1).max(500)
  }).strict()).max(5)
}).strict();
