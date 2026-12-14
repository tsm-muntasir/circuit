import { AppError } from '../utils/errors';

/** The 422 for a password found in a breach. `path` names the field in the request. */
export function breachedPassword(path: string): AppError {
  return AppError.validation([
    {
      path,
      message:
        'This password has appeared in a known data breach, so it is not safe to use. Choose a different one.',
    },
  ]);
}
