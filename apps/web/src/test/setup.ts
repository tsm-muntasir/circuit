import '@testing-library/jest-dom/vitest';
import { cleanup } from '@testing-library/react';
import { afterEach } from 'vitest';
import { preloadAllPages } from '../app/pages';

// Pages load lazily in the app. Fetch them all up front so that tests render them without suspending.
await preloadAllPages();

/** jsdom has no layout engine, so charts get a size of zero; the stub only stops them failing on a missing API. */
class ResizeObserverStub {
  observe(): void {}
  unobserve(): void {}
  disconnect(): void {}
}
if (typeof globalThis.ResizeObserver === 'undefined') {
  globalThis.ResizeObserver = ResizeObserverStub as unknown as typeof ResizeObserver;
}

afterEach(() => {
  cleanup();
});
