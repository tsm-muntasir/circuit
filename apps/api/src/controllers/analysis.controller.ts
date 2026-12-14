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
    validate: (_req, res) => {
      res.json(service.validate(getValidated<DocumentBody>(res, 'body').document));
    },
    dc: (_req, res) => {
      res.json(service.dc(getValidated<DocumentBody>(res, 'body').document));
    },
    ac: (_req, res) => {
      const { document, options } = getValidated<OptionsBody>(res, 'body');
      res.json(service.ac(document, options));
    },
    acSweep: (_req, res) => {
      const { document, options } = getValidated<OptionsBody>(res, 'body');
      res.json(service.acSweep(document, options));
    },
    transient: (_req, res) => {
      const { document, options } = getValidated<OptionsBody>(res, 'body');
      res.json(service.transient(document, options));
    },
    solve: (_req, res) => {
      res.json(service.solve(getValidated<unknown>(res, 'body')));
    },
    theorem: (_req, res) => {
      const { theorem } = getValidated<{ theorem: string }>(res, 'params');
      const { document, options } = getValidated<OptionsBody>(res, 'body');
      res.json(service.theorem(document, theorem, options));
    },
    method: (_req, res) => {
      const { method } = getValidated<{ method: string }>(res, 'params');
      const { document, options } = getValidated<OptionsBody>(res, 'body');
      res.json(service.method(document, method, options));
    },
    fundamental: (_req, res) => {
      const { topic } = getValidated<{ topic: string }>(res, 'params');
      const { document, options } = getValidated<{
        document?: SchematicDocument;
        options: Record<string, unknown>;
      }>(res, 'body');
      res.json(service.fundamental(topic, options, document));
    },
  };
}
