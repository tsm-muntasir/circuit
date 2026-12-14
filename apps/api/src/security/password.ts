import { argon2, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * Password hashing with Argon2id from Node's own crypto module (Node 24.7 and later), so no native package is
 * needed. Parameters are the OWASP recommendation: 19 MiB of memory, 2 passes, 1 lane.
 *
 * Hashes are stored as PHC strings, `$argon2id$v=19$m=19456,t=2,p=1$<salt>$<hash>`, so the parameters travel with
 * the hash and can be raised later: `needsRehash` says when a stored hash uses weaker ones.
 */

export interface Argon2Parameters {
  /** Memory in KiB. */
  memory: number;
  passes: number;
  parallelism: number;
}

export const ARGON2_PARAMETERS: Readonly<Argon2Parameters> = {
  memory: 19_456,
  passes: 2,
  parallelism: 1,
};
const SALT_BYTES = 16;
const TAG_BYTES = 32;

function derive(
  password: string,
  salt: Buffer,
  params: Argon2Parameters,
  tagLength: number,
): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    argon2(
      'argon2id',
      {
        message: password,
        nonce: salt,
        parallelism: params.parallelism,
        tagLength,
        memory: params.memory,
        passes: params.passes,
      },
      (error, key) => (error === null ? resolve(key) : reject(error)),
    );
  });
}

const b64 = (buffer: Buffer): string => buffer.toString('base64').replace(/=+$/, '');

export async function hashPassword(
  password: string,
  params: Argon2Parameters = ARGON2_PARAMETERS,
): Promise<string> {
  const salt = randomBytes(SALT_BYTES);
  const tag = await derive(password, salt, params, TAG_BYTES);
  return `$argon2id$v=19$m=${params.memory},t=${params.passes},p=${params.parallelism}$${b64(salt)}$${b64(tag)}`;
}

interface ParsedHash {
  params: Argon2Parameters;
  salt: Buffer;
  tag: Buffer;
}

const PHC =
  /^\$argon2id\$v=19\$m=(\d{1,7}),t=(\d{1,3}),p=(\d{1,2})\$([A-Za-z0-9+/]{11,})\$([A-Za-z0-9+/]{16,})$/;

function parse(stored: string): ParsedHash | undefined {
  const match = PHC.exec(stored);
  if (match === null) return undefined;
  const params = {
    memory: Number(match[1]),
    passes: Number(match[2]),
    parallelism: Number(match[3]),
  };
  // Refuse parameters that would make one verification cost far more than intended (a planted hash).
  if (
    params.memory < 8 * params.parallelism ||
    params.memory > 262_144 ||
    params.passes < 1 ||
    params.passes > 10 ||
    params.parallelism < 1
  ) {
    return undefined;
  }
  return { params, salt: Buffer.from(match[4]!, 'base64'), tag: Buffer.from(match[5]!, 'base64') };
}

/** True when the password matches the stored hash. A malformed hash never matches. Comparison is constant-time. */
export async function verifyPassword(password: string, stored: string): Promise<boolean> {
  const parsed = parse(stored);
  if (parsed === undefined) return false;
  const tag = await derive(password, parsed.salt, parsed.params, parsed.tag.length);
  return tag.length === parsed.tag.length && timingSafeEqual(tag, parsed.tag);
}

/** True when the stored hash was made with weaker parameters than the current ones. */
export function needsRehash(stored: string, params: Argon2Parameters = ARGON2_PARAMETERS): boolean {
  const parsed = parse(stored);
  if (parsed === undefined) return true;
  return (
    parsed.params.memory < params.memory ||
    parsed.params.passes < params.passes ||
    parsed.params.parallelism !== params.parallelism
  );
}

let dummy: Promise<string> | undefined;

/**
 * A hash of a random password. Login checks an unknown e-mail against it, so an unknown and a known account take
 * the same time to answer and the response time does not tell an attacker which addresses have accounts.
 */
export function dummyHash(): Promise<string> {
  dummy ??= hashPassword(randomBytes(24).toString('base64'));
  return dummy;
}
