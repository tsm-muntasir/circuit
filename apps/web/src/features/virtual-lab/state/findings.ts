import { resolveNets, structuralFindings } from '@eee/lab-core';
import type { BenchDocument, Finding, NetResolution, SimFinding } from '@eee/lab-core';
import { useMemo } from 'react';
import { useBenchStore } from './benchStore';

export interface BenchFindings {
  doc: BenchDocument;
  nets: NetResolution;
  /** What is wrong, or worth knowing, with the wiring and with the solved circuit. Empty while it is hidden. */
  findings: (Finding | SimFinding)[];
  /** In assessment mode the checks are not shown until the experiment is handed in. */
  hidden: boolean;
}

/** The nets and the findings of the bench on show: the one source for the canvas, the status strip and the lists. */
export function useFindings(): BenchFindings {
  const doc = useBenchStore((s) => s.history.present);
  const solution = useBenchStore((s) => s.solution);
  const nets = useMemo(() => resolveNets(doc), [doc]);
  const hidden =
    doc.settings.mode === 'assessment' &&
    doc.experiment !== undefined &&
    doc.experiment.submission === undefined;
  const findings = useMemo(
    () => (hidden ? [] : [...structuralFindings(doc, nets), ...(solution?.findings ?? [])]),
    [doc, nets, solution, hidden],
  );
  return { doc, nets, findings, hidden };
}
