import { allRefs, findObject, includesRef, objectDef, seatLabel } from '@eee/lab-core';
import type { PlacedBoard, PlacedInstrument, PlacedPart, Wire } from '@eee/lab-core';
import { useT } from '../../../i18n';
import { BOARD_NAME, OBJECT_NAME } from '../names';
import { useBenchStore } from '../state/benchStore';

/** The unit of the positions shown. A symbol that reads the same in every language. */
const MM = 'mm';
const ARROW = '→';

/**
 * Everything on the bench as a list. It is the way to find and choose an object without a pointer, and for a screen
 * reader, which cannot see the drawing.
 */
export function ObjectsPanel() {
  const t = useT();
  const doc = useBenchStore((s) => s.history.present);
  const selection = useBenchStore((s) => s.ui.selection);
  const send = useBenchStore((s) => s.send);
  const refs = allRefs(doc);

  return (
    <div className="vlab-objects">
      {refs.length === 0 ? (
        <p className="small mb-0">{t('vlab.objects.empty')}</p>
      ) : (
        <table className="table table-sm table-borderless small mb-0">
          <caption className="visually-hidden">{t('vlab.objects.caption')}</caption>
          <thead>
            <tr>
              <th scope="col">{t('vlab.objects.reference')}</th>
              <th scope="col">{t('vlab.objects.type')}</th>
              <th scope="col">{t('vlab.objects.position')}</th>
            </tr>
          </thead>
          <tbody>
            {refs.map((ref) => {
              const object = findObject(doc, ref)!;
              let reference: string;
              let name: string;
              let where: string;
              if (ref.kind === 'wire') {
                const wire = object as Wire;
                reference = wire.id;
                name = t(wire.kind === 'mm' ? 'vlab.wire.title' : 'vlab.wire.lead');
                where = `${seatLabel(doc, wire.a)} ${ARROW} ${seatLabel(doc, wire.b)}`;
              } else if (ref.kind === 'board') {
                const board = object as PlacedBoard;
                const key = BOARD_NAME[board.model];
                reference = ref.id;
                name = key === undefined ? t('vlab.props.board') : t(key);
                where = `${Math.round(board.x)}, ${Math.round(board.y)} ${MM}`;
              } else {
                const placed = object as PlacedPart | PlacedInstrument;
                const def = objectDef(placed.type);
                reference = placed.ref;
                name = def === undefined ? '' : t(OBJECT_NAME[def.type]);
                where = `${Math.round(placed.x)}, ${Math.round(placed.y)} ${MM}`;
              }
              const selected = includesRef(selection, ref);
              return (
                <tr key={`${ref.kind}:${ref.id}`} className={selected ? 'table-active' : undefined}>
                  <th scope="row">
                    <button
                      type="button"
                      className="btn btn-link btn-sm p-0"
                      aria-pressed={selected}
                      onClick={() => send({ type: 'select', refs: [ref], additive: false })}
                    >
                      {reference}
                    </button>
                  </th>
                  <td>{name}</td>
                  <td className="mono">{where}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
