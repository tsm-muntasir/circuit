import { z } from 'zod';

/**
 * Zod compiles each object schema into a function with `new Function`, after testing that the browser allows it.
 * The page's Content-Security-Policy does not allow it (no 'unsafe-eval'), so the test is reported as a violation
 * in Firefox even though Zod handles it. Turning the compiler off skips the test. Validation gives the same
 * answers, a little slower, on data this small.
 *
 * This file must be the first import of the entry point: the setting is read when the schemas are built.
 */
z.config({ jitless: true });
