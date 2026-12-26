import type { PrismaClient } from "@prisma/client";
import { createPrismaClient } from "./prisma-client";

declare global {
  var prisma: PrismaClient | undefined;
}

export const prisma = global.prisma ?? createPrismaClient(process.env.DATABASE_URL);

if (process.env.NODE_ENV !== "production") {
  global.prisma = prisma;
}
