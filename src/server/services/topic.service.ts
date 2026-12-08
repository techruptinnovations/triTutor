import { Prisma } from "@prisma/client";
import { prisma } from "@/lib/db";
import { AuthPrincipal, assertRoles } from "@/server/auth";
import { BadRequestError, ConflictError, NotFoundError } from "@/server/errors";

export const topicService = {
  async createTopic(
    principal: AuthPrincipal,
    input: {
      title: string;
      description?: string;
      subject: string;
      difficulty?: string;
      estimatedDurationMin?: number;
      supportedLanguages?: string[];
      learningObjectives?: string[];
      prerequisites?: string[];
      knowledgeRecordIds?: string[];
    }
  ) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const slug = `${input.title
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-|-$/g, "")}-${Date.now().toString().slice(-4)}`;

    const existing = await prisma.topic.findUnique({
      where: { organizationId_slug: { organizationId: principal.organizationId, slug } }
    });
    if (existing) throw new ConflictError("Topic slug already exists.");

    return prisma.$transaction(async (tx) => {
      const topic = await tx.topic.create({
        data: {
          organizationId: principal.organizationId,
          createdById: principal.userId,
          title: input.title.trim(),
          slug,
          description: input.description?.trim() || "",
          subject: input.subject.trim(),
          difficulty: input.difficulty || "beginner",
          estimatedDurationMin: input.estimatedDurationMin ?? 20,
          supportedLanguages: input.supportedLanguages?.length ? input.supportedLanguages : ["en"],
          learningObjectives: (input.learningObjectives ?? []) as Prisma.InputJsonValue,
          prerequisites: (input.prerequisites ?? []) as Prisma.InputJsonValue,
          status: "draft"
        }
      });

      const lesson = await tx.lesson.create({
        data: {
          organizationId: principal.organizationId,
          topicId: topic.id,
          title: `${topic.title} — Guided Lesson`,
          description: topic.description,
          difficulty: topic.difficulty,
          estimatedDurationMin: topic.estimatedDurationMin,
          supportedLanguages: topic.supportedLanguages
        }
      });

      if (input.knowledgeRecordIds?.length) {
        await tx.knowledgeRecord.updateMany({
          where: {
            id: { in: input.knowledgeRecordIds },
            organizationId: principal.organizationId
          },
          data: { topicId: topic.id }
        });
        for (let i = 0; i < input.knowledgeRecordIds.length; i++) {
          await tx.lessonKnowledgeLink.create({
            data: {
              lessonId: lesson.id,
              knowledgeRecordId: input.knowledgeRecordIds[i],
              sequenceOrder: i + 1
            }
          });
        }
      }

      // Generate structured pedagogical outlines (Hook -> Concept -> Examples -> Practice -> Recap)
      await tx.lessonOutline.createMany({
        data: [
          {
            lessonId: lesson.id,
            phase: "hook",
            title: "Welcome & Goal Orientation",
            promptSummary: `Greet student, introduce ${topic.title}, and ask existing familiarity.`,
            sequenceOrder: 1
          },
          {
            lessonId: lesson.id,
            phase: "concept",
            title: "Core Concept Breakdown",
            promptSummary: "Teach one verified core idea at a time on the whiteboard.",
            sequenceOrder: 2
          },
          {
            lessonId: lesson.id,
            phase: "example_1",
            title: "Worked Walkthrough Example",
            promptSummary: "Demonstrate step-by-step workflow & exact parameters from approved records.",
            sequenceOrder: 3
          },
          {
            lessonId: lesson.id,
            phase: "practice",
            title: "Guided Understanding Check",
            promptSummary: "Pose an interactive check or exercise grounded in approved knowledge.",
            sequenceOrder: 4
          },
          {
            lessonId: lesson.id,
            phase: "recap",
            title: "Summary & Next Steps",
            promptSummary: "Summarize takeaways and save learning progress.",
            sequenceOrder: 5
          }
        ]
      });

      return { topic, defaultLesson: lesson };
    });
  },

  async listTopicsAdmin(principal: AuthPrincipal) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    return prisma.topic.findMany({
      where: { organizationId: principal.organizationId },
      orderBy: { createdAt: "desc" },
      include: {
        _count: { select: { lessons: true, subKnowledge: true, sessions: true } }
      }
    });
  },

  async publishTopic(principal: AuthPrincipal, topicId: string) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const topic = await prisma.topic.findFirst({
      where: { id: topicId, organizationId: principal.organizationId }
    });
    if (!topic) throw new NotFoundError("Topic not found.");

    const approvedCount = await prisma.knowledgeRecord.count({
      where: {
        organizationId: principal.organizationId,
        topicId: topic.id,
        reviewStatus: "approved"
      }
    });
    if (approvedCount === 0) {
      throw new BadRequestError(
        "Cannot publish topic before at least one linked knowledge record is reviewed and approved."
      );
    }

    return prisma.$transaction(async (tx) => {
      await tx.lesson.updateMany({
        where: { topicId: topic.id, organizationId: principal.organizationId },
        data: { isPublished: true, publishedAt: new Date() }
      });
      return tx.topic.update({
        where: { id: topic.id },
        data: { status: "published", publishedAt: new Date() }
      });
    });
  },

  async listPublishedTopicsForStudent(
    principal: AuthPrincipal,
    filters?: { search?: string; subject?: string; difficulty?: string; language?: string }
  ) {
    const enrolled = await prisma.enrollment.findMany({
      where: { organizationId: principal.organizationId, userId: principal.userId, status: "active" },
      select: { topicId: true }
    });
    const enrolledTopicIds = enrolled.map((e) => e.topicId);

    // If explicit enrollments exist, filter strictly to enrolled topics; otherwise organization-wide published catalog
    const hasExplicitEnrollments = enrolledTopicIds.length > 0;

    return prisma.topic.findMany({
      where: {
        organizationId: principal.organizationId,
        status: "published",
        ...(hasExplicitEnrollments ? { id: { in: enrolledTopicIds } } : {}),
        ...(filters?.subject ? { subject: filters.subject } : {}),
        ...(filters?.difficulty ? { difficulty: filters.difficulty } : {}),
        ...(filters?.language ? { supportedLanguages: { has: filters.language } } : {}),
        ...(filters?.search
          ? {
              OR: [
                { title: { contains: filters.search, mode: "insensitive" } },
                { description: { contains: filters.search, mode: "insensitive" } },
                { subject: { contains: filters.search, mode: "insensitive" } }
              ]
            }
          : {})
      },
      orderBy: { publishedAt: "desc" },
      include: {
        lessons: { where: { isPublished: true }, orderBy: { sequenceOrder: "asc" } }
      }
    });
  },

  async getStudentTopicDetail(principal: AuthPrincipal, topicId: string) {
    const topic = await prisma.topic.findFirst({
      where: {
        id: topicId,
        organizationId: principal.organizationId,
        status: "published"
      },
      include: {
        lessons: {
          where: { isPublished: true },
          orderBy: { sequenceOrder: "asc" },
          include: { outlines: { orderBy: { sequenceOrder: "asc" } } }
        }
      }
    });
    if (!topic) throw new NotFoundError("Published topic not found.");
    return topic;
  }
};
