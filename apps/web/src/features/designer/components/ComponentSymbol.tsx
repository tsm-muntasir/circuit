import type { ComponentType, ParamValue, SymbolStandard } from '@eee/circuit-engine';
import { glyphFor } from '../symbols/glyphs';

interface ComponentSymbolProps {
  type: ComponentType;
  standard: SymbolStandard;
  params?: Readonly<Record<string, ParamValue>>;
}

/** One unrotated symbol in its own coordinates (grid 20). Used by the canvas, palette and export. */
export function ComponentSymbol({ type, standard, params = {} }: ComponentSymbolProps) {
  return <g className="sym">{glyphFor(type, { standard, params })}</g>;
}
