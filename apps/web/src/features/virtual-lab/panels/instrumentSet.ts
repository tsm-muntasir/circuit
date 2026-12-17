import type { PlacedInstrument } from '@eee/lab-core';
import { useT } from '../../../i18n';
import { ERROR_KEY, useBenchStore } from '../state/benchStore';

/**
 * The function an instrument's controls call to change one setting of its front panel. A change of the same setting in
 * a row is one step of undo. It returns the words of the reason when the bench refused the value.
 */
export function useSet(instrument: PlacedInstrument) {
  const t = useT();
  const edit = useBenchStore((s) => s.edit);
  return (key: string, value: number | string | boolean): string | undefined => {
    const error = edit(
      { type: 'setParam', target: { kind: 'instrument', id: instrument.id }, key, value },
      { group: `panel:${instrument.id}:${key}` },
    );
    return error === undefined ? undefined : t(ERROR_KEY[error]);
  };
}
