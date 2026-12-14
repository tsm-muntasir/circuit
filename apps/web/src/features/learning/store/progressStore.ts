import { create } from 'zustand';
import { persist } from 'zustand/middleware';

export interface TopicScore {
  attempts: number;
  correct: number;
}

interface ProgressState {
  /** Ids of the lessons marked as read. */
  completedLessons: string[];
  /** Practice results by topic, `template/unknown`. */
  practice: Record<string, TopicScore>;
  toggleLesson: (id: string) => void;
  recordAttempt: (topic: string, correct: boolean) => void;
  reset: () => void;
}

/**
 * Learning progress, kept in the browser until accounts exist (Phase 7). It records only what the student did, never
 * an answer, so it can safely be shown and cleared.
 */
export const useProgressStore = create<ProgressState>()(
  persist(
    (set) => ({
      completedLessons: [],
      practice: {},
      toggleLesson: (id) =>
        set((s) => ({
          completedLessons: s.completedLessons.includes(id)
            ? s.completedLessons.filter((l) => l !== id)
            : [...s.completedLessons, id],
        })),
      recordAttempt: (topic, correct) =>
        set((s) => {
          const before = s.practice[topic] ?? { attempts: 0, correct: 0 };
          return {
            practice: {
              ...s.practice,
              [topic]: {
                attempts: before.attempts + 1,
                correct: before.correct + (correct ? 1 : 0),
              },
            },
          };
        }),
      reset: () => set({ completedLessons: [], practice: {} }),
    }),
    { name: 'eee.progress.v1', version: 1 },
  ),
);
