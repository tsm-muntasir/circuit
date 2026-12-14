import { PrismaClient } from '@prisma/client';

/** Create the Prisma client. The URL is passed explicitly so nothing depends on ambient env. */
export function createPrismaClient(databaseUrl: string): PrismaClient {
  return new PrismaClient({ datasourceUrl: databaseUrl });
}
