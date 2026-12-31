import type { BenchDocument } from '../document.ts';
import type { Settled, SimFinding } from '../simulate.ts';
import { analogDisplay } from './analog.ts';
import type { AnalogDisplay } from './analog.ts';
import { analyzerDisplay } from './analyzer.ts';
import type { AnalyzerDisplay } from './analyzer.ts';
import { lcrDisplay } from './lcr.ts';
import type { LcrDisplay } from './lcr.ts';

export type { AnalogDisplay, AnalyzerDisplay, LcrDisplay };
export { appendState, holdAnalyzer, levelOf, wordOf, wordValue } from './analyzer.ts';
export type { AnalyzerChannel } from './analyzer.ts';
export * from './model.ts';
export { engineering, withUnit } from './format.ts';
export { analogScale, analogText, roundToDivision } from './analog.ts';
export { levelPath } from './draw.ts';

export type MeterDisplay = AnalogDisplay | LcrDisplay | AnalyzerDisplay;

/** What the Phase 5 instruments show on a settled bench, and what they have to say about how they are connected. */
export function meterDisplays(
  doc: BenchDocument,
  settled: Settled,
): { displays: Record<string, MeterDisplay>; findings: SimFinding[] } {
  const displays: Record<string, MeterDisplay> = {};
  const findings: SimFinding[] = [];
  for (const instrument of doc.instruments) {
    if (instrument.type === 'avm' || instrument.type === 'aam') {
      const wiring = settled.compiled.analogs.get(instrument.id);
      if (wiring === undefined) continue;
      const result = analogDisplay(instrument, wiring, {
        doc,
        compiled: settled.compiled,
        solved: settled.solved,
        first: settled.first,
        state: settled.state,
        nets: settled.nets,
        accuracy: doc.settings.instrumentAccuracy,
      });
      displays[instrument.id] = result.display;
      findings.push(...result.findings);
    } else if (instrument.type === 'lcr') {
      const wiring = settled.compiled.lcrs.get(instrument.id);
      if (wiring === undefined) continue;
      const result = lcrDisplay(instrument, wiring, {
        doc,
        nets: settled.nets,
        state: settled.state,
        accuracy: doc.settings.instrumentAccuracy,
      });
      displays[instrument.id] = result.display;
      findings.push(...result.findings);
    } else if (instrument.type === 'la') {
      const wiring = settled.compiled.analyzers.get(instrument.id);
      if (wiring === undefined) continue;
      const result = analyzerDisplay(instrument, wiring, doc, settled);
      displays[instrument.id] = result.display;
      findings.push(...result.findings);
    }
  }
  return { displays, findings };
}
