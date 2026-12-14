import type { SchematicDocument } from '@eee/circuit-engine';
import type { RequestHandler } from 'express';
import { getValidated } from '../middleware/validate';
import type { AnalysisService } from '../services/analysis.service';

export interface AnalysisController {
  validate: RequestHandler;
  dc: RequestHandler;
  ac: RequestHandler;
  acSweep: RequestHandler;
  transient: RequestHandler;
  solve: RequestHandler;
  theorem: RequestHandler;
  method: RequestHandler;
  fundamental: RequestHandler;
}

interface DocumentBody {
  document: SchematicDocument;
}
interface OptionsBody extends DocumentBody {
  options: Record<string, unknown>;
}

/** HTTP in and out only. Analysis failures are normal 200 responses with `status` and diagnostics. */
export function createAnalysisController(service: AnalysisService): AnalysisController {
  return {
    validate: async (_req, res) => {
      res.json(await service.validate(getValidated<DocumentBody>(res, 'body').document));
    },
    dc: async (_req, res) => {
      res.json(await service.dc(getValidated<DocumentBody>(res, 'body').document));
    },
    ac: async (_req, res) => {
      const { document, options } = getValidated<OptionsBody>(res, 'body');
      res.json(await service.ac(document, options));
    },
    acSweep: async (_req, res) => {
      const { document, options } = getValidated<OptionsBody>(res, 'body');
      res.json(await service.acSweep(document, options));
    },
    transient: async (_req, res) => {
      const { document, options } = getValidated<OptionsBody>(res, 'body');
      res.json(await service.transient(document, options));
    },
    solve: async (_req, res) => {
      res.json(await service.solve(getValidated<unknown>(res, 'body')));
    },
    theorem: async (_req, res) => {
      const { theorem } = getValidated<{ theorem: string }>(res, 'params');
      const { document, options } = getValidated<OptionsBody>(res, 'body');
      res.json(await service.theorem(document, theorem, options));
    },
    method: async (_req, res) => {
      const { method } = getValidated<{ method: string }>(res, 'params');
      const { document, options } = getValidated<OptionsBody>(res, 'body');
      res.json(await service.method(document, method, options));
    },
    fundamental: async (_req, res) => {
      const { topic } = getValidated<{ topic: string }>(res, 'params');
      const { document, options } = getValidated<{
        document?: SchematicDocument;
        options: Record<string, unknown>;
      }>(res, 'body');
      res.json(await service.fundamental(topic, options, document));
    },
  };
}
