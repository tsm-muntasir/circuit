import { allRefs, findObject, includesRef, objectDef } from '@eee/lab-core';
import type { PlacedBoard, PlacedInstrument, PlacedPart } from '@eee/lab-core';
import { useT } from '../../../i18n';
import { BOARD_NAME, OBJECT_NAME } from '../names';
import { useBenchStore } from '../state/benchStore';

/**
 * Everything on the bench as a list. It is the way to find and choose an object without a pointer, and for a screen
 * reader, which cannot see the drawing.
 */
/** The unit of the positions shown. A symbol that reads the same in every language. */
const MM = 'mm';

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
              const isBoard = ref.kind === 'board';
              const name = isBoard
                ? BOARD_NAME[(object as PlacedBoard).model] === undefined
                  ? t('vlab.props.board')
                  : t(BOARD_NAME[(object as PlacedBoard).model]!)
                : objectDef((object as PlacedPart | PlacedInstrument).type) === undefined
                  ? ''
                  : t(OBJECT_NAME[(object as PlacedPart).type as keyof typeof OBJECT_NAME]);
              const reference = isBoard ? ref.id : (object as PlacedPart | PlacedInstrument).ref;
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
                  <td className="mono">
                    {Math.round(object.x)}, {Math.round(object.y)} {MM}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}
