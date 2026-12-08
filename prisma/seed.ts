import { prisma } from "../src/lib/db";
import { hashPassword } from "../src/server/auth";

async function seed() {
  const org = await prisma.organization.upsert({
    where: { slug: "framewise-academy" },
    update: {},
    create: { name: "Framewise Academy", slug: "framewise-academy" }
  });

  const adminPass = await hashPassword("AdminPass123!");
  const studentPass = await hashPassword("StudentPass123!");

  const admin = await prisma.user.upsert({
    where: { email: "admin@framewise.local" },
    update: {},
    create: {
      email: "admin@framewise.local",
      passwordHash: adminPass,
      firstName: "Ava",
      lastName: "Instructor"
    }
  });

  await prisma.organizationMember.upsert({
    where: { organizationId_userId: { organizationId: org.id, userId: admin.id } },
    update: {},
    create: { organizationId: org.id, userId: admin.id, role: "admin" }
  });

  const student = await prisma.user.upsert({
    where: { email: "student@framewise.local" },
    update: {},
    create: {
      email: "student@framewise.local",
      passwordHash: studentPass,
      firstName: "Sam",
      lastName: "Learner"
    }
  });

  await prisma.organizationMember.upsert({
    where: { organizationId_userId: { organizationId: org.id, userId: student.id } },
    update: {},
    create: { organizationId: org.id, userId: student.id, role: "student" }
  });

  await prisma.studentProfile.upsert({
    where: { userId: student.id },
    update: {},
    create: { userId: student.id }
  });
  await prisma.studentPreference.upsert({
    where: { userId: student.id },
    update: {},
    create: { userId: student.id }
  });

  console.log(`Seeded org=${org.id}, admin=admin@framewise.local, student=student@framewise.local`);
}

seed()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
