import type { PrismaClient } from '@prisma/client';

/** Persistence port used by the readiness check. Tests substitute a fake. */
export interface HealthRepository {
  /** Resolves when the database answers. Rejects otherwise. */
  ping(): Promise<void>;
}

export class PrismaHealthRepository implements HealthRepository {
  private readonly prisma: PrismaClient;

  constructor(prisma: PrismaClient) {
    this.prisma = prisma;
  }

  async ping(): Promise<void> {
    await this.prisma.$queryRaw`SELECT 1`;
  }
}
