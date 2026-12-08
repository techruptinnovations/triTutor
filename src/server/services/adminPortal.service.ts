import { prisma } from "@/lib/db";
import { AuthPrincipal, assertRoles, hashPassword } from "@/server/auth";
import { BadRequestError, NotFoundError } from "@/server/errors";
import { knowledgeService } from "./knowledge.service";

export const adminPortalService = {
  async getDashboardMetrics(principal: AuthPrincipal) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const orgId = principal.organizationId;

    const [
      totalVideos,
      processingVideos,
      completedVideos,
      failedJobs,
      totalKnowledge,
      pendingKnowledge,
      approvedKnowledge,
      publishedTopics,
      activeStudents,
      totalSessions,
      openQuestions,
      usageAgg,
      recentJobs
    ] = await Promise.all([
      prisma.sourceVideo.count({ where: { organizationId: orgId, deletedAt: null } }),
      prisma.sourceVideo.count({ where: { organizationId: orgId, status: "processing", deletedAt: null } }),
      prisma.sourceVideo.count({ where: { organizationId: orgId, status: "ready", deletedAt: null } }),
      prisma.videoProcessingJob.count({ where: { organizationId: orgId, status: "failed" } }),
      prisma.knowledgeRecord.count({ where: { organizationId: orgId } }),
      prisma.knowledgeRecord.count({ where: { organizationId: orgId, reviewStatus: "pending" } }),
      prisma.knowledgeRecord.count({ where: { organizationId: orgId, reviewStatus: "approved" } }),
      prisma.topic.count({ where: { organizationId: orgId, status: "published" } }),
      prisma.organizationMember.count({
        where: { organizationId: orgId, role: "student", isActive: true }
      }),
      prisma.tutorSession.count({ where: { organizationId: orgId } }),
      prisma.teacherQuestion.count({ where: { organizationId: orgId, status: "open" } }),
      prisma.tutorModelUsage.aggregate({
        where: { organizationId: orgId },
        _sum: { estimatedCostUsd: true, inputTokens: true, outputTokens: true, audioSeconds: true }
      }),
      prisma.videoProcessingJob.findMany({
        where: { organizationId: orgId },
        orderBy: { createdAt: "desc" },
        take: 6,
        include: { sourceVideo: { select: { title: true } } }
      })
    ]);

    return {
      totalVideos,
      processingVideos,
      completedVideos,
      failedJobs,
      totalKnowledge,
      pendingKnowledge,
      approvedKnowledge,
      publishedTopics,
      activeStudents,
      totalSessions,
      openQuestions,
      aiUsage: {
        totalCostUsd: Number(usageAgg._sum.estimatedCostUsd ?? 0),
        totalTokens: Number(usageAgg._sum.inputTokens ?? 0) + Number(usageAgg._sum.outputTokens ?? 0),
        totalAudioSeconds: Number(usageAgg._sum.audioSeconds ?? 0)
      },
      recentJobs
    };
  },

  async listStudentsAndProgress(principal: AuthPrincipal) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const students = await prisma.organizationMember.findMany({
      where: { organizationId: principal.organizationId, role: "student" },
      include: {
        user: {
          select: {
            id: true,
            email: true,
            firstName: true,
            lastName: true,
            lastLoginAt: true,
            progress: true,
            tutorSessions: { orderBy: { lastActiveAt: "desc" }, take: 3 }
          }
        }
      }
    });
    return students;
  },

  async addStudentToOrganization(
    principal: AuthPrincipal,
    input: { email: string; firstName?: string; lastName?: string; password?: string }
  ) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const email = input.email.trim().toLowerCase();
    const existing = await prisma.user.findUnique({
      where: { email },
      include: { memberships: true }
    });

    if (existing) {
      const hasStaffRole = existing.memberships.some((m) => m.role !== "student");
      if (hasStaffRole) {
        throw new BadRequestError("Cannot reassign a staff account as a student.");
      }

      await prisma.$transaction(async (tx) => {
        await tx.organizationMember.updateMany({
          where: { userId: existing.id, isActive: true },
          data: { isActive: false }
        });
        await tx.organizationMember.upsert({
          where: {
            organizationId_userId: { organizationId: principal.organizationId, userId: existing.id }
          },
          update: { role: "student", isActive: true },
          create: {
            organizationId: principal.organizationId,
            userId: existing.id,
            role: "student",
            isActive: true
          }
        });
      });

      return { id: existing.id, email: existing.email, status: "moved" as const };
    }

    if (!input.password || input.password.length < 8) {
      throw new BadRequestError("Student account not found. Provide a password (8+ chars) to create it.");
    }

    const passwordHash = await hashPassword(input.password);
    const created = await prisma.$transaction(async (tx) => {
      const user = await tx.user.create({
        data: {
          email,
          passwordHash,
          firstName: input.firstName?.trim() || "Student",
          lastName: input.lastName?.trim() || "Learner"
        }
      });
      await tx.organizationMember.create({
        data: {
          organizationId: principal.organizationId,
          userId: user.id,
          role: "student",
          isActive: true
        }
      });
      await tx.studentProfile.create({ data: { userId: user.id } });
      await tx.studentPreference.create({ data: { userId: user.id } });
      return user;
    });

    return { id: created.id, email: created.email, status: "created" as const };
  },

  async listTeacherQuestions(principal: AuthPrincipal) {
    const isStaff = principal.role !== "student";
    return prisma.teacherQuestion.findMany({
      where: {
        organizationId: principal.organizationId,
        ...(isStaff ? {} : { studentId: principal.userId })
      },
      orderBy: { createdAt: "desc" },
      include: { responses: { orderBy: { createdAt: "asc" } } }
    });
  },

  async respondToTeacherQuestion(
    principal: AuthPrincipal,
    questionId: string,
    input: { answer: string; promoteToKnowledge?: boolean }
  ) {
    assertRoles(principal, ["platform_admin", "admin", "instructor"]);
    const q = await prisma.teacherQuestion.findFirst({
      where: { id: questionId, organizationId: principal.organizationId }
    });
    if (!q) throw new NotFoundError("Teacher question not found.");

    let promotedKnowledgeId: string | null = null;
    if (input.promoteToKnowledge) {
      const anyVideo = await prisma.sourceVideo.findFirst({
        where: { organizationId: principal.organizationId, deletedAt: null }
      });
      if (anyVideo) {
        const rec = await prisma.knowledgeRecord.create({
          data: {
            organizationId: principal.organizationId,
            topicId: q.topicId,
            sourceVideoId: anyVideo.id,
            knowledgeType: "faq",
            title: q.question.slice(0, 180),
            explanation: input.answer,
            content: input.answer,
            extractionModel: "instructor_answer",
            extractionConfidence: 1.0,
            reviewStatus: "approved",
            approvedById: principal.userId,
            approvedAt: new Date()
          }
        });
        promotedKnowledgeId = rec.id;
        await knowledgeService.upsertEmbeddingForRecord(rec.id, "approved").catch(() => undefined);
      }
    }

    const resp = await prisma.$transaction(async (tx) => {
      const r = await tx.teacherResponse.create({
        data: {
          teacherQuestionId: q.id,
          instructorId: principal.userId,
          answer: input.answer,
          promotedKnowledgeId
        }
      });
      await tx.teacherQuestion.update({
        where: { id: q.id },
        data: {
          status: promotedKnowledgeId ? "promoted_to_knowledge" : "answered",
          assignedInstructorId: principal.userId
        }
      });
      await tx.notification.create({
        data: {
          userId: q.studentId,
          type: "teacher_response",
          title: "Your instructor answered your question",
          body: input.answer.slice(0, 240)
        }
      });
      return r;
    });

    return resp;
  }
};
