import { markPractice } from '@eee/circuit-engine';
import type { PracticeAttemptRequest, PracticeTopicScore } from '@eee/schemas';
import type { LessonProgressRecord, LessonStatus, UserRecord } from '../domain/records';
import type { Store } from '../repositories/store';
import { AppError } from '../utils/errors';

export interface AttemptResult {
  status: 'correct' | 'incorrect' | 'unreadable';
  kind?: string;
  message: string;
  /** Whether this was the first attempt at this problem, which is the one that counts toward the score. */
  counted: boolean;
}

/**
 * Lesson progress and practice marking on the server (docs/05 section 3.7). The server marks by solving the
 * problem's circuit, exactly as the browser does, so a client cannot claim an answer was right.
 */
export class LearningService {
  private readonly store: Store;
  private readonly now: () => Date;

  constructor(store: Store, now: () => Date = () => new Date()) {
    this.store = store;
    this.now = now;
  }

  listProgress(user: UserRecord): Promise<LessonProgressRecord[]> {
    return this.store.learning.listProgress(user.id);
  }

  async updateProgress(
    user: UserRecord,
    lessonSlug: string,
    status: LessonStatus,
    lastStepIndex: number,
  ): Promise<LessonProgressRecord> {
    const existing = (await this.store.learning.listProgress(user.id)).find(
      (p) => p.lessonSlug === lessonSlug,
    );
    // The first completion is kept, so reading a lesson again does not move its completion date.
    const completedAt = status === 'completed' ? (existing?.completedAt ?? this.now()) : null;
    return this.store.learning.upsertProgress(user.id, lessonSlug, {
      status,
      lastStepIndex,
      completedAt,
    });
  }

  async attempt(user: UserRecord, request: PracticeAttemptRequest): Promise<AttemptResult> {
    const ref = { template: request.template, unknown: request.unknown, seed: request.seed };
    const marked = markPractice(ref, request.answer);
    if (marked === undefined) throw AppError.notFound('There is no such practice problem.');
    const { marking } = marked;
    if (marking.status === 'unreadable')
      return { status: 'unreadable', message: marking.message, counted: false };

    const problemId = `${request.template}/${request.unknown}`;
    const previous = await this.store.learning.countAttempts(user.id, problemId, request.seed);
    const correct = marking.status === 'correct';
    await this.store.learning.recordAttempt({
      userId: user.id,
      problemId,
      variantSeed: request.seed,
      answer: { text: request.answer },
      isCorrect: correct,
      score: correct ? 1 : 0,
    });
    return {
      status: marking.status,
      ...(marking.status === 'incorrect' && { kind: marking.kind }),
      message: marking.message,
      counted: previous === 0,
    };
  }

  /** Per topic: problems attempted, and how many were right the first time. Later attempts at one problem do not count. */
  async scores(user: UserRecord): Promise<PracticeTopicScore[]> {
    const attempts = await this.store.learning.listAttempts(user.id);
    const first = new Map<string, boolean>();
    for (const attempt of [...attempts].sort(
      (a, b) => a.createdAt.getTime() - b.createdAt.getTime(),
    )) {
      const key = `${attempt.problemId}#${attempt.variantSeed}`;
      if (!first.has(key)) first.set(key, attempt.isCorrect);
    }
    const byTopic = new Map<string, PracticeTopicScore>();
    for (const [key, correct] of first) {
      const topic = key.slice(0, key.lastIndexOf('#'));
      const score = byTopic.get(topic) ?? { topic, attempts: 0, correct: 0 };
      score.attempts += 1;
      if (correct) score.correct += 1;
      byTopic.set(topic, score);
    }
    return [...byTopic.values()].sort((a, b) => a.topic.localeCompare(b.topic));
  }
}
