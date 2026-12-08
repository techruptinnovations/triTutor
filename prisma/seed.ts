import { prisma } from "../src/lib/db";
import { hashPassword } from "../src/server/auth";

async function seed() {
  const org = await prisma.organization.upsert({
    where: { slug: "tritutor-academy" },
    update: {},
    create: { name: "TRI Tutor Academy", slug: "tritutor-academy" }
  });

  const adminPass = await hashPassword("AdminPass123!");
  const studentPass = await hashPassword("StudentPass123!");

  const admin = await prisma.user.upsert({
    where: { email: "admin@tritutor.local" },
    update: {},
    create: {
      email: "admin@tritutor.local",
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
    where: { email: "student@tritutor.local" },
    update: {},
    create: {
      email: "student@tritutor.local",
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

  console.log(`Seeded org=${org.id}, admin=admin@tritutor.local, student=student@tritutor.local`);
}

seed()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(() => prisma.$disconnect());
