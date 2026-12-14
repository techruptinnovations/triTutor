import { prisma } from "@/lib/db";
import { AuthPrincipal } from "@/server/auth";
import { topicService } from "./topic.service";

export interface FlashcardActivity {
  id: string;
  badge: string;
  front: string;
  back: string;
  shortcut: string | null;
  menuPath: string | null;
}

export interface StepChallengeActivity {
  id: string;
  title: string;
  softwareName: string | null;
  correctSteps: string[];
  shuffledSteps: string[];
}

function deterministicShuffle<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = (i * 7 + 3) % (i + 1);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  // Ensure shuffled order differs from original when length >= 2
  if (arr.length >= 2 && arr.every((v, idx) => v === items[idx])) {
    [arr[0], arr[arr.length - 1]] = [arr[arr.length - 1], arr[0]];
  }
  return arr;
}

export function buildActivitiesFromKnowledge(
  topicTitle: string,
  records: Array<{
    id: string;
    knowledgeType: string;
    title: string;
    explanation: string;
    content: string;
    softwareName: string | null;
    toolName: string | null;
    menuPath: string | null;
    keyboardShortcut: string | null;
    steps: Array<{ stepNumber: number; instruction: string }>;
  }>
): {
  flashcards: FlashcardActivity[];
  stepChallenges: StepChallengeActivity[];
} {
  const flashcards: FlashcardActivity[] = records.slice(0, 12).map((r) => ({
    id: r.id,
    badge: r.softwareName ? `${r.knowledgeType} · ${r.softwareName}` : r.knowledgeType,
    front:
      r.knowledgeType === "definition"
        ? `Define: ${r.title}`
        : r.toolName
          ? `How is "${r.toolName}" used in ${r.title}?`
          : `What is "${r.title}"?`,
    back: r.explanation || r.content,
    shortcut: r.keyboardShortcut,
    menuPath: r.menuPath
  }));

  const stepChallenges: StepChallengeActivity[] = [];
  for (const r of records) {
    if (r.steps.length >= 2) {
      const correctSteps = r.steps
        .sort((a, b) => a.stepNumber - b.stepNumber)
        .map((s) => s.instruction);
      stepChallenges.push({
        id: r.id,
        title: r.title,
        softwareName: r.softwareName,
        correctSteps,
        shuffledSteps: deterministicShuffle(correctSteps)
      });
    }
  }

  // Fallback workflow sequence from the ordered approved records if none have multi-step arrays
  if (stepChallenges.length === 0 && records.length >= 3) {
    const orderedTitles = records.slice(0, 5).map((r) => r.title);
    stepChallenges.push({
      id: `flow-${records[0].id}`,
      title: `${topicTitle} — Lesson Flow Order`,
      softwareName: records[0].softwareName,
      correctSteps: orderedTitles,
      shuffledSteps: deterministicShuffle(orderedTitles)
    });
  }

  return { flashcards, stepChallenges };
}

export const activityService = {
  async getStudentActivities(principal: AuthPrincipal, requestedTopicId?: string) {
    const topics = await topicService.listPublishedTopicsForStudent(principal);
    if (topics.length === 0) {
      return {
        topics: [],
        selectedTopic: null,
        flashcards: [],
        stepChallenges: [],
        recentAttempts: []
      };
    }

    const selectedTopic =
      (requestedTopicId ? topics.find((t) => t.id === requestedTopicId) : undefined) ?? topics[0];

    const records = await prisma.knowledgeRecord.findMany({
      where: {
        organizationId: principal.organizationId,
        reviewStatus: "approved",
        OR: [
          { topicId: selectedTopic.id },
          { lessonLinks: { some: { lesson: { topicId: selectedTopic.id } } } }
        ]
      },
      orderBy: [{ sourceStartMs: "asc" }, { createdAt: "asc" }],
      include: { steps: { orderBy: { stepNumber: "asc" } } }
    });

    const { flashcards, stepChallenges } = buildActivitiesFromKnowledge(selectedTopic.title, records);

    const lessonIds = selectedTopic.lessons.map((l) => l.id);
    const recentAttempts = lessonIds.length
      ? await prisma.assessmentAttempt.findMany({
          where: {
            studentId: principal.userId,
            assessment: { lessonId: { in: lessonIds } }
          },
          orderBy: { startedAt: "desc" },
          take: 5,
          include: { assessment: { select: { title: true, passingScore: true } } }
        })
      : [];

    return {
      topics: topics.map((t) => ({
        id: t.id,
        title: t.title,
        subject: t.subject,
        difficulty: t.difficulty,
        lessons: t.lessons.map((l) => ({ id: l.id, title: l.title }))
      })),
      selectedTopic: {
        id: selectedTopic.id,
        title: selectedTopic.title,
        subject: selectedTopic.subject,
        difficulty: selectedTopic.difficulty,
        lessonId: selectedTopic.lessons[0]?.id ?? null
      },
      flashcards,
      stepChallenges,
      recentAttempts: recentAttempts.map((a) => ({
        id: a.id,
        title: a.assessment.title,
        status: a.status,
        score: a.score,
        passed: a.passed,
        startedAt: a.startedAt.toISOString()
      }))
    };
  }
};
