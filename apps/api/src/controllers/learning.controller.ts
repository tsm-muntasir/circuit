import type { PracticeAttemptRequest } from '@eee/schemas';
import type { RequestHandler } from 'express';
import type { LessonStatus } from '../domain/records';
import { currentUser } from '../middleware/auth';
import { getValidated } from '../middleware/validate';
import { toProgressDto } from '../services/dto';
import type { LearningService } from '../services/learning.service';

export interface LearningController {
  progress: RequestHandler;
  updateProgress: RequestHandler;
  attempt: RequestHandler;
  scores: RequestHandler;
}

export function createLearningController(service: LearningService): LearningController {
  return {
    progress: async (_req, res) => {
      res.json((await service.listProgress(currentUser(res))).map(toProgressDto));
    },
    updateProgress: async (_req, res) => {
      const { slug } = getValidated<{ slug: string }>(res, 'params');
      const body = getValidated<{ status: LessonStatus; lastStepIndex: number }>(res, 'body');
      res.json(
        toProgressDto(
          await service.updateProgress(currentUser(res), slug, body.status, body.lastStepIndex),
        ),
      );
    },
    attempt: async (_req, res) => {
      res.json(
        await service.attempt(currentUser(res), getValidated<PracticeAttemptRequest>(res, 'body')),
      );
    },
    scores: async (_req, res) => {
      res.json(await service.scores(currentUser(res)));
    },
  };
}
