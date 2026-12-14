import type { CreateNoteRequest, ListNotesQuery, UpdateNoteRequest } from '@eee/schemas';
import type { RequestHandler } from 'express';
import { currentUser } from '../middleware/auth';
import { getValidated } from '../middleware/validate';
import { toNoteDto } from '../services/dto';
import type { NoteService } from '../services/note.service';

export interface NoteController {
  list: RequestHandler;
  create: RequestHandler;
  update: RequestHandler;
  remove: RequestHandler;
}

export function createNoteController(service: NoteService): NoteController {
  const id = (res: Parameters<RequestHandler>[1]): string =>
    getValidated<{ id: string }>(res, 'params').id;
  return {
    list: async (_req, res) => {
      res.json(
        (await service.list(currentUser(res), getValidated<ListNotesQuery>(res, 'query'))).map(
          toNoteDto,
        ),
      );
    },
    create: async (_req, res) => {
      const note = await service.create(
        currentUser(res),
        getValidated<CreateNoteRequest>(res, 'body'),
      );
      res.status(201).json(toNoteDto(note));
    },
    update: async (_req, res) => {
      const note = await service.update(
        currentUser(res),
        id(res),
        getValidated<UpdateNoteRequest>(res, 'body'),
      );
      res.json(toNoteDto(note));
    },
    remove: async (_req, res) => {
      await service.remove(currentUser(res), id(res));
      res.status(204).end();
    },
  };
}
