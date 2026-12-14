import { createHash } from 'node:crypto';
import type { Logger } from '../utils/logger';

/**
 * "Has this password appeared in a known data breach?" (docs/02 section 8). It asks the Pwned Passwords range API
 * with only the first five characters of the password's SHA-1, so the password and its full hash never leave the
 * server. If the service cannot be reached, the answer is "no", because refusing every registration while a
 * third party is down would be worse than skipping one check.
 */
export interface PasswordCheck {
  /** How many times the password appears in known breaches. 0 when it does not, or when the check could not run. */
  breachCount(password: string): Promise<number>;
}

export const noPasswordCheck: PasswordCheck = { breachCount: async () => 0 };

export function createPwnedPasswordCheck(options: {
  logger: Logger;
  fetchImpl?: typeof fetch;
  baseUrl?: string;
  timeoutMs?: number;
}): PasswordCheck {
  const fetchImpl = options.fetchImpl ?? fetch;
  const baseUrl = options.baseUrl ?? 'https://api.pwnedpasswords.com/range/';
  const timeoutMs = options.timeoutMs ?? 3000;
  return {
    breachCount: async (password) => {
      const hash = createHash('sha1').update(password).digest('hex').toUpperCase();
      const prefix = hash.slice(0, 5);
      const suffix = hash.slice(5);
      try {
        const res = await fetchImpl(`${baseUrl}${prefix}`, {
          // Padding makes every answer about the same size, so its length does not reveal the match count.
          headers: { 'Add-Padding': 'true' },
          signal: AbortSignal.timeout(timeoutMs),
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        for (const line of (await res.text()).split('\n')) {
          const [candidate, count] = line.trim().split(':');
          if (candidate === suffix) return Number(count ?? 0);
        }
        return 0;
      } catch (error) {
        options.logger.warn({ err: error }, 'The breached-password check could not run');
        return 0;
      }
    },
  };
}
