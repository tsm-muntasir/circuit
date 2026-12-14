import { compile } from '@eee/circuit-engine';
import type { CompileResult, SchematicDocument, Severity } from '@eee/circuit-engine';
import { useDeferredValue, useMemo } from 'react';
import type { Flags } from '../components/SchematicLayer';

export interface Compiled extends CompileResult {
  flags: Flags;
  /** The document this was compiled from. It lags the live document while the editor is busy. */
  source: SchematicDocument;
}

const RANK: Record<Severity, number> = { info: 0, warning: 1, error: 2 };

function raise(map: Map<string, Severity>, id: string, severity: Severity): void {
  const current = map.get(id);
  if (current === undefined || RANK[severity] > RANK[current]) map.set(id, severity);
}

/**
 * Compile the current document for live feedback. The work is deferred so typing and
 * dragging stay responsive, and `info`-level diagnostics are not drawn on the canvas.
 */
export function useCompiled(doc: SchematicDocument): Compiled {
  const deferred = useDeferredValue(doc);
  return useMemo(() => {
    const result = compile(deferred, { reportCrossings: true });
    const components = new Map<string, Severity>();
    const wires = new Map<string, Severity>();
    const junctions = new Map<string, Severity>();
    for (const diagnostic of result.diagnostics) {
      if (diagnostic.severity === 'info') continue;
      for (const id of diagnostic.componentIds ?? []) raise(components, id, diagnostic.severity);
      for (const id of diagnostic.wireIds ?? []) raise(wires, id, diagnostic.severity);
      for (const id of diagnostic.junctionIds ?? []) raise(junctions, id, diagnostic.severity);
    }
    return { ...result, flags: { components, wires, junctions }, source: deferred };
  }, [deferred]);
}
