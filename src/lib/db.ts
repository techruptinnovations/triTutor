import { PrismaClient } from "@prisma/client";

const globalForPrisma = globalThis as unknown as {
  tritutorPrisma?: PrismaClient;
};

export const prisma =
  globalForPrisma.tritutorPrisma ??
  new PrismaClient({
    log: process.env.NODE_ENV === "development" ? ["warn", "error"] : ["error"]
  });

if (process.env.NODE_ENV !== "production") {
  globalForPrisma.tritutorPrisma = prisma;
}
