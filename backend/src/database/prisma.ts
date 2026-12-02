
import { PrismaMariaDb } from "@prisma/adapter-mariadb";

import { PrismaClient } from "../generated/prisma/client.js";

import { env } from "../config/env.js";
import { logger } from "../config/logger.js";

const databaseUrl = new URL(env.DATABASE_URL);

const adapter = new PrismaMariaDb({
  host: databaseUrl.hostname,

  port: Number(databaseUrl.port || 3306),

  user: decodeURIComponent(databaseUrl.username),

  password: decodeURIComponent(databaseUrl.password),

  database: decodeURIComponent(
    databaseUrl.pathname.slice(1)
  ),

  connectionLimit: 10,
});

export const prisma = new PrismaClient({
  adapter,
});

export async function connectDatabase(): Promise<void> {
  await prisma.$connect();

  await prisma.$queryRaw`SELECT 1`;

  logger.info("Database connected successfully");
}

export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();

  logger.info("Database disconnected successfully");
}

export async function checkDatabaseConnection(): Promise<void> {
  await prisma.$queryRaw`SELECT 1`;
}
