import type { RunKind } from '@eee/schemas';
import type { AnalysisRequest } from '../analysis/logic/catalog';

export interface RunRequestBody {
  kind: RunKind;
  name?: string;
  options: Record<string, unknown>;
}

/**
 * The saved-run request for an analysis the Designer or the Lab ran, or null for one that cannot be saved (the
 * closed-form fundamentals have no circuit). The server solves it again from the project's own copy of the circuit.
 */
export function runRequestFor(request: AnalysisRequest): RunRequestBody | null {
  switch (request.kind) {
    case 'dc':
      return { kind: 'dc', options: {} };
    case 'ac':
      return { kind: 'ac', options: { ...request.options } };
    case 'ac-sweep':
      return { kind: 'ac-sweep', options: { ...request.options } };
    case 'transient':
      return { kind: 'transient', options: { ...request.options } };
    case 'theorem': {
      const { theorem, ...options } = request.request;
      return { kind: 'theorem', name: theorem, options };
    }
    case 'method': {
      const { method, ...options } = request.request;
      return { kind: 'method', name: method, options };
    }
    case 'fundamental':
      return null;
  }
}
