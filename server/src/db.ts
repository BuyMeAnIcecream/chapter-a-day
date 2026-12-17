import { PrismaClient } from "@prisma/client";

/** One Prisma client, so the server keeps one database connection pool */
export const prisma = new PrismaClient();
