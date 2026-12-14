import { PrismaClient } from "@prisma/client";

// Single shared Prisma client for the whole process.
export const prisma = new PrismaClient({
  // In production Prisma must not print errors itself: its messages quote the record being
  // saved (names, emails, descriptions). The app's error handler logs what failed instead.
  log: process.env.NODE_ENV === "production" ? [] : ["warn", "error"],
  errorFormat: process.env.NODE_ENV === "production" ? "minimal" : "pretty",
});
