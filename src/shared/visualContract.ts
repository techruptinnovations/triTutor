import { z } from "zod";

export const VISUAL_EVENT_SCHEMA_VERSION = "1.0" as const;

export const VisualEventTypeEnum = z.enum([
  "heading",
  "paragraph",
  "bullet_list",
  "equation",
  "table",
  "diagram",
  "flowchart",
  "svg_diagram",
  "timeline",
  "image_reference",
  "software_illustration",
  "highlight",
  "instruction",
  "example",
  "practice_question",
  "recap",
  "study_material",
  "chapter_activity",
  "clear_board",
  "remove_block"
]);

export type VisualEventType = z.infer<typeof VisualEventTypeEnum>;

const DiagramNodeSchema = z.object({
  id: z.string(),
  label: z.string(),
  sublabel: z.string().optional(),
  highlighted: z.boolean().optional()
});

const DiagramEdgeSchema = z.object({
  from: z.string(),
  to: z.string(),
  label: z.string().optional()
});

export const VisualEventPayloadMap = {
  heading: z.object({ blockId: z.string().optional(), text: z.string(), subtitle: z.string().optional() }),
  paragraph: z.object({ blockId: z.string().optional(), text: z.string() }),
  bullet_list: z.object({
    blockId: z.string().optional(),
    title: z.string().optional(),
    items: z.array(z.string()).min(1)
  }),
  equation: z.object({
    blockId: z.string().optional(),
    expression: z.string(),
    explanation: z.string().optional()
  }),
  table: z.object({
    blockId: z.string().optional(),
    caption: z.string().optional(),
    headers: z.array(z.string()).min(1),
    rows: z.array(z.array(z.string()))
  }),
  diagram: z.object({
    blockId: z.string().optional(),
    title: z.string().optional(),
    diagramType: z.string().default("flowchart"),
    nodes: z.array(DiagramNodeSchema),
    edges: z.array(DiagramEdgeSchema).default([])
  }),
  flowchart: z.object({
    blockId: z.string().optional(),
    title: z.string().optional(),
    nodes: z.array(DiagramNodeSchema),
    edges: z.array(DiagramEdgeSchema).default([])
  }),
  svg_diagram: z.object({
    blockId: z.string().optional(),
    title: z.string().optional(),
    caption: z.string().optional(),
    svgMarkup: z.string().min(1)
  }),
  timeline: z.object({
    blockId: z.string().optional(),
    title: z.string().optional(),
    events: z.array(z.object({ label: z.string(), detail: z.string(), active: z.boolean().optional() }))
  }),
  image_reference: z.object({
    blockId: z.string().optional(),
    frameId: z.string(),
    signedUrl: z.string().optional(),
    timestampMs: z.number().int().nonnegative(),
    caption: z.string(),
    detectedSoftware: z.string().nullable().optional(),
    annotations: z.array(z.object({ label: z.string(), xPct: z.number(), yPct: z.number() })).default([])
  }),
  software_illustration: z.object({
    blockId: z.string().optional(),
    softwareName: z.string(),
    panelName: z.string().optional(),
    menuPath: z.string().optional(),
    shortcut: z.string().optional(),
    parameters: z
      .array(
        z.object({
          name: z.string(),
          value: z.string(),
          highlighted: z.boolean().optional()
        })
      )
      .default([]),
    steps: z.array(z.string()).default([]),
    isSyntheticIllustration: z.literal(true).default(true)
  }),
  highlight: z.object({
    target: z.string(),
    note: z.string().optional()
  }),
  instruction: z.object({
    blockId: z.string().optional(),
    stepNumber: z.number().int().positive().optional(),
    text: z.string(),
    shortcut: z.string().optional()
  }),
  example: z.object({
    blockId: z.string().optional(),
    title: z.string(),
    summary: z.string(),
    beforeState: z.string().optional(),
    afterState: z.string().optional()
  }),
  practice_question: z.object({
    blockId: z.string().optional(),
    questionId: z.string().optional(),
    questionType: z.enum(["mcq", "short_answer", "practical", "comprehension"]).default("short_answer"),
    prompt: z.string(),
    options: z.array(z.string()).default([])
  }),
  recap: z.object({
    blockId: z.string().optional(),
    title: z.string().default("Lesson Recap"),
    takeaways: z.array(z.string()).min(1)
  }),
  study_material: z.object({
    blockId: z.string().optional(),
    materialType: z.enum(["slides", "handout", "notes", "all"]).default("all"),
    title: z.string(),
    summary: z.string().optional(),
    sessionId: z.string().optional(),
    topicId: z.string().optional()
  }),
  chapter_activity: z.object({
    blockId: z.string().optional(),
    chapterNumber: z.number().int().positive().default(1),
    chapterTitle: z.string(),
    activityType: z.enum(["mcq_quiz", "scenario_check", "step_order", "diagnostic_mcq"]).default("mcq_quiz"),
    knowledgeRecordIds: z.array(z.string()).default([])
  }),
  clear_board: z.object({
    reason: z.string().optional()
  }),
  remove_block: z.object({
    blockId: z.string()
  })
} as const;

export const VisualEventSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("heading"), payload: VisualEventPayloadMap.heading }),
  z.object({ type: z.literal("paragraph"), payload: VisualEventPayloadMap.paragraph }),
  z.object({ type: z.literal("bullet_list"), payload: VisualEventPayloadMap.bullet_list }),
  z.object({ type: z.literal("equation"), payload: VisualEventPayloadMap.equation }),
  z.object({ type: z.literal("table"), payload: VisualEventPayloadMap.table }),
  z.object({ type: z.literal("diagram"), payload: VisualEventPayloadMap.diagram }),
  z.object({ type: z.literal("flowchart"), payload: VisualEventPayloadMap.flowchart }),
  z.object({ type: z.literal("svg_diagram"), payload: VisualEventPayloadMap.svg_diagram }),
  z.object({ type: z.literal("timeline"), payload: VisualEventPayloadMap.timeline }),
  z.object({ type: z.literal("image_reference"), payload: VisualEventPayloadMap.image_reference }),
  z.object({
    type: z.literal("software_illustration"),
    payload: VisualEventPayloadMap.software_illustration
  }),
  z.object({ type: z.literal("highlight"), payload: VisualEventPayloadMap.highlight }),
  z.object({ type: z.literal("instruction"), payload: VisualEventPayloadMap.instruction }),
  z.object({ type: z.literal("example"), payload: VisualEventPayloadMap.example }),
  z.object({ type: z.literal("practice_question"), payload: VisualEventPayloadMap.practice_question }),
  z.object({ type: z.literal("recap"), payload: VisualEventPayloadMap.recap }),
  z.object({ type: z.literal("study_material"), payload: VisualEventPayloadMap.study_material }),
  z.object({ type: z.literal("chapter_activity"), payload: VisualEventPayloadMap.chapter_activity }),
  z.object({ type: z.literal("clear_board"), payload: VisualEventPayloadMap.clear_board }),
  z.object({ type: z.literal("remove_block"), payload: VisualEventPayloadMap.remove_block })
]);

export type VisualEventInput = z.infer<typeof VisualEventSchema>;

export interface PersistedVisualEvent {
  id: string;
  sessionId: string;
  sequenceNumber: number;
  schemaVersion: string;
  eventType: VisualEventType;
  payload: VisualEventInput["payload"];
  createdAt: string;
}

export const TeachingResponseSchema = z.object({
  type: z.literal("teaching_response"),
  speech: z.object({
    text: z.string().min(1)
  }),
  visualEvents: z.array(VisualEventSchema),
  lessonState: z.object({
    phase: z.enum(["hook", "concept", "example_1", "example_2", "practice", "misconception", "recap"]),
    currentStep: z.number().int().positive(),
    totalSteps: z.number().int().positive()
  }),
  comprehensionCheck: z
    .object({
      asked: z.boolean(),
      question: z.string().optional()
    })
    .optional(),
  citedKnowledgeIds: z.array(z.string()).default([]),
  abstained: z.boolean().default(false),
  abstentionReason: z.string().optional()
});

export type TeachingResponse = z.infer<typeof TeachingResponseSchema>;

export type VoiceSessionState =
  | "idle"
  | "connecting"
  | "listening"
  | "processing"
  | "speaking"
  | "interrupted"
  | "reconnecting"
  | "ended"
  | "failed";
