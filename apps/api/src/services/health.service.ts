import { ENGINE_VERSION } from '@eee/circuit-engine';
import type { HealthResponse, ReadyResponse, VersionResponse } from '@eee/schemas';
import { APP_VERSION } from '../config/constants';
import type { HealthRepository } from '../repositories/health.repository';
import { AppError } from '../utils/errors';

export class HealthService {
  private readonly repository: HealthRepository;

  constructor(repository: HealthRepository) {
    this.repository = repository;
  }

  /** The process is up. Does not touch the database. */
  liveness(): HealthResponse {
    return { status: 'ok', uptimeSeconds: process.uptime() };
  }

  /** The process can serve traffic: the database answers. */
  async readiness(): Promise<ReadyResponse> {
    try {
      await this.repository.ping();
    } catch (cause) {
      throw AppError.serviceUnavailable('NOT_READY', 'The database is not reachable.', cause);
    }
    return { status: 'ready' };
  }

  version(): VersionResponse {
    return { app: APP_VERSION, engine: ENGINE_VERSION };
  }
}
