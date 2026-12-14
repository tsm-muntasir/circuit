import type { PurgeCounts } from '../domain/records';
import type { Store } from '../repositories/store';
import type { Logger } from '../utils/logger';

/**
 * The scheduled clean-up (docs/04 section on retention): projects and accounts that have been in the trash for
 * `graceDays` are removed for good, and expired tokens are dropped. Run it once a night; it is safe to run at any
 * time and as often as you like, because it only removes what is already past its time.
 */
export async function runPurge(
  store: Store,
  logger: Logger,
  graceDays: number,
  now: Date = new Date(),
): Promise<PurgeCounts> {
  const counts = await store.maintenance.purge(now, graceDays);
  logger.info({ ...counts, graceDays }, 'Purge finished');
  return counts;
}
