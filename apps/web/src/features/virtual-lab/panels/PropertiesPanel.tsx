import {
  BREADBOARD_MODELS,
  WIRE_COLOURS,
  findBreadboardModel,
  findObject,
  holeLabel,
  objectDef,
  parseHoleLabel,
  seatLabel,
} from '@eee/lab-core';
import type {
  ObjectRef,
  ParamDef,
  PlacedBoard,
  PlacedInstrument,
  PlacedPart,
  Wire,
} from '@eee/lab-core';
import { formatValue, parseValue } from '@eee/circuit-engine';
import { useEffect, useId, useState } from 'react';
import type { ReactNode } from 'react';
import { useT } from '../../../i18n';
import { BOARD_NAME, CHOICE_NAME, OBJECT_NAME, PARAM_NAME, WIRE_COLOUR_WORD } from '../names';
import { ERROR_KEY, useBenchStore } from '../state/benchStore';

/** A number typed in engineering notation (4.7k, 10u), kept as text until the field is left. */
function NumberField({
  label,
  unit,
  value,
  onCommit,
  error,
  plain,
}: {
  label: string;
  unit: string;
  value: number;
  onCommit: (value: number) => string | undefined;
  error?: string | undefined;
  /** Show the number as it is, without an engineering prefix (millimetres). */
  plain?: boolean;
}) {
  const t = useT();
  const id = useId();
  const shown =
    plain === true
      ? String(Math.round(value * 100) / 100)
      : formatValue(value, '', { digits: 6 }).replace(' ', '');
  const [text, setText] = useState(shown);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  useEffect(() => {
    setText(shown);
    setProblem(undefined);
  }, [shown]);

  const commit = (): void => {
    if (text === shown) return;
    const parsed = parseValue(text, unit === '' ? {} : { unit });
    if (!parsed.ok) {
      setProblem(t('vlab.props.notNumber'));
      setText(shown);
      return;
    }
    const message = onCommit(parsed.value);
    if (message !== undefined) {
      setProblem(message);
      setText(shown);
    } else setProblem(undefined);
  };

  const shownError = problem ?? error;
  return (
    <div className="mb-2">
      <label className="form-label small" htmlFor={id}>
        {label}
        {unit !== '' && <span className="text-secondary"> ({unit})</span>}
      </label>
      <input
        id={id}
        className={`form-control form-control-sm mono${shownError === undefined ? '' : ' is-invalid'}`}
        value={text}
        inputMode="text"
        autoComplete="off"
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setText(shown);
            setProblem(undefined);
            event.currentTarget.blur();
          }
        }}
        aria-describedby={shownError === undefined ? undefined : `${id}-error`}
      />
      {shownError !== undefined && (
        <div id={`${id}-error`} className="invalid-feedback">
          {shownError}
        </div>
      )}
    </div>
  );
}

function TextField({
  label,
  value,
  onCommit,
}: {
  label: string;
  value: string;
  onCommit: (value: string) => string | undefined;
}) {
  const id = useId();
  const [text, setText] = useState(value);
  const [problem, setProblem] = useState<string | undefined>(undefined);
  useEffect(() => {
    setText(value);
    setProblem(undefined);
  }, [value]);
  const commit = (): void => {
    if (text === value) return;
    const message = onCommit(text);
    if (message !== undefined) {
      setProblem(message);
      setText(value);
    } else setProblem(undefined);
  };
  return (
    <div className="mb-2">
      <label className="form-label small" htmlFor={id}>
        {label}
      </label>
      <input
        id={id}
        className={`form-control form-control-sm${problem === undefined ? '' : ' is-invalid'}`}
        value={text}
        autoComplete="off"
        onChange={(event) => setText(event.target.value)}
        onBlur={commit}
        onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
        aria-describedby={problem === undefined ? undefined : `${id}-error`}
      />
      {problem !== undefined && (
        <div id={`${id}-error`} className="invalid-feedback">
          {problem}
        </div>
      )}
    </div>
  );
}

function ParamField({ part, param }: { part: PlacedPart; param: ParamDef }) {
  const t = useT();
  const edit = useBenchStore((s) => s.edit);
  const id = useId();
  const nameKey = PARAM_NAME[param.key];
  const label = nameKey === undefined ? param.key : t(nameKey);
  const target: ObjectRef = { kind: 'part', id: part.id };
  const set = (value: unknown): string | undefined => {
    const error = edit(
      { type: 'setParam', target, key: param.key, value },
      { group: `param:${part.id}:${param.key}` },
    );
    return error === undefined ? undefined : t(ERROR_KEY[error]);
  };
  const value = part.params[param.key];

  if (param.kind === 'number') {
    return (
      <NumberField label={label} unit={param.unit} value={Number(value)} onCommit={(v) => set(v)} />
    );
  }
  if (param.kind === 'boolean') {
    return (
      <div className="form-check mb-2">
        <input
          id={id}
          type="checkbox"
          className="form-check-input"
          checked={value === true}
          onChange={(event) => set(event.target.checked)}
        />
        <label className="form-check-label" htmlFor={id}>
          {label}
        </label>
      </div>
    );
  }
  return (
    <div className="mb-2">
      <label className="form-label small" htmlFor={id}>
        {label}
      </label>
      <select
        id={id}
        className="form-select form-select-sm"
        value={String(value)}
        onChange={(event) => set(event.target.value)}
      >
        {param.choices.map((choice) => {
          const nameKey = CHOICE_NAME[choice];
          return (
            <option key={choice} value={choice}>
              {nameKey === undefined ? choice : t(nameKey)}
            </option>
          );
        })}
      </select>
    </div>
  );
}

/** Where an object is, and a way to put it somewhere exact without a pointer. */
function PositionFields({ target, x, y }: { target: ObjectRef; x: number; y: number }) {
  const t = useT();
  const edit = useBenchStore((s) => s.edit);
  const move = (nx: number, ny: number): string | undefined => {
    const error = edit(
      { type: 'setPosition', target, x: nx, y: ny },
      { group: `position:${target.id}` },
    );
    return error === undefined ? undefined : t(ERROR_KEY[error]);
  };
  return (
    <div className="row g-2">
      <div className="col-6">
        <NumberField
          label={t('vlab.props.x')}
          unit="mm"
          plain
          value={x}
          onCommit={(v) => move(v, y)}
        />
      </div>
      <div className="col-6">
        <NumberField
          label={t('vlab.props.y')}
          unit="mm"
          plain
          value={y}
          onCommit={(v) => move(x, v)}
        />
      </div>
    </div>
  );
}

function ObjectActions() {
  const t = useT();
  const send = useBenchStore((s) => s.send);
  return (
    <div className="d-flex flex-wrap gap-2 mt-2">
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary"
        onClick={() => send({ type: 'key', key: 'r', shift: false, ctrl: false })}
      >
        <i className="bi bi-arrow-repeat" aria-hidden="true" /> {t('vlab.props.rotate')}
      </button>
      <button
        type="button"
        className="btn btn-sm btn-outline-secondary"
        onClick={() => send({ type: 'key', key: 'd', shift: false, ctrl: true })}
      >
        <i className="bi bi-copy" aria-hidden="true" /> {t('vlab.props.duplicate')}
      </button>
      <button
        type="button"
        className="btn btn-sm btn-outline-danger"
        onClick={() => send({ type: 'key', key: 'Delete', shift: false, ctrl: false })}
      >
        <i className="bi bi-trash" aria-hidden="true" /> {t('vlab.props.delete')}
      </button>
    </div>
  );
}

/** Whether a part is in a breadboard, and a way to put its first lead into a hole by name, without a pointer. */
function SeatingFields({ part }: { part: PlacedPart }) {
  const t = useT();
  const doc = useBenchStore((s) => s.history.present);
  const edit = useBenchStore((s) => s.edit);
  const def = objectDef(part.type);
  const first = def?.terminals[0];
  if (def === undefined || !def.seatable || first === undefined) return null;
  const boardId = part.seating?.boardId ?? doc.boards[0]?.id;
  const board = doc.boards.find((b) => b.id === boardId);
  const model = board === undefined ? undefined : findBreadboardModel(board.model);
  const where =
    part.seating === undefined || model === undefined
      ? undefined
      : Object.entries(part.seating.holes)
          .map(([lead, hole]) => `${lead} ${holeLabel(model, hole)}`)
          .join(', ');
  const current = part.seating?.holes[first.name];
  return (
    <div className="mb-2">
      <p className="small mb-1">
        {where === undefined ? t('vlab.seat.out') : t('vlab.seat.in', { leads: where })}
      </p>
      {model !== undefined && board !== undefined && (
        <TextField
          label={t('vlab.seat.field', { lead: first.name })}
          value={current === undefined ? '' : holeLabel(model, current)}
          onCommit={(text) => {
            const parsed = parseHoleLabel(
              model,
              text.includes(':') ? text.slice(text.indexOf(':') + 1) : text,
            );
            if (parsed === undefined) return t('vlab.seat.notHole');
            const error = edit({
              type: 'seatPart',
              partId: part.id,
              boardId: board.id,
              hole: parsed,
            });
            return error === undefined ? undefined : t(ERROR_KEY[error]);
          }}
        />
      )}
    </div>
  );
}

function PartProperties({
  object,
  kind,
}: {
  object: PlacedPart | PlacedInstrument;
  kind: 'part' | 'instrument';
}) {
  const t = useT();
  const edit = useBenchStore((s) => s.edit);
  const def = objectDef(object.type);
  if (def === undefined) return null;
  const target: ObjectRef = { kind, id: object.id };
  return (
    <>
      <h2 id="vlab-props-title" className="h6 mb-1">
        {t(OBJECT_NAME[def.type])}
      </h2>
      <p className="small text-secondary mb-2">
        {kind === 'instrument' ? t('vlab.props.mockInstrument') : t('vlab.props.mockPart')}
      </p>
      <TextField
        label={t('vlab.props.reference')}
        value={object.ref}
        onCommit={(ref) => {
          const error = edit({ type: 'setRef', target, ref });
          return error === undefined ? undefined : t(ERROR_KEY[error]);
        }}
      />
      {kind === 'part' &&
        def.params.map((param) => (
          <ParamField key={param.key} part={object as PlacedPart} param={param} />
        ))}
      <PositionFields target={target} x={object.x} y={object.y} />
      {kind === 'part' && <SeatingFields part={object as PlacedPart} />}
      <p className="small text-secondary mb-0">
        {t('vlab.props.rotation', { degrees: object.rotation })}
      </p>
      <ObjectActions />
    </>
  );
}

function BoardProperties({ board }: { board: PlacedBoard }) {
  const t = useT();
  const edit = useBenchStore((s) => s.edit);
  const id = useId();
  const target: ObjectRef = { kind: 'board', id: board.id };
  return (
    <>
      <h2 id="vlab-props-title" className="h6 mb-2">
        {t('vlab.props.board')}
      </h2>
      <div className="mb-2">
        <label className="form-label small" htmlFor={id}>
          {t('vlab.props.boardModel')}
        </label>
        <select
          id={id}
          className="form-select form-select-sm"
          value={board.model}
          onChange={(event) =>
            edit({ type: 'setBoardModel', id: board.id, model: event.target.value })
          }
        >
          {BREADBOARD_MODELS.map((m) => (
            <option key={m.id} value={m.id}>
              {BOARD_NAME[m.id] === undefined ? m.label : t(BOARD_NAME[m.id]!)}
            </option>
          ))}
        </select>
      </div>
      <PositionFields target={target} x={board.x} y={board.y} />
      <p className="small text-secondary mb-0">
        {t('vlab.props.rotation', { degrees: board.rotation })}
      </p>
      <ObjectActions />
    </>
  );
}

function WireProperties({ wire }: { wire: Wire }) {
  const t = useT();
  const doc = useBenchStore((s) => s.history.present);
  const edit = useBenchStore((s) => s.edit);
  const send = useBenchStore((s) => s.send);
  const id = useId();
  return (
    <>
      <h2 id="vlab-props-title" className="h6 mb-1">
        {t('vlab.wire.title')}
      </h2>
      <p className="small mb-2">
        {t('vlab.wire.ends', { from: seatLabel(doc, wire.a), to: seatLabel(doc, wire.b) })}
      </p>
      <div className="mb-2">
        <label className="form-label small" htmlFor={id}>
          {t('vlab.wire.colour')}
        </label>
        <select
          id={id}
          className="form-select form-select-sm"
          value={wire.colour}
          onChange={(event) =>
            edit({
              type: 'setWireColour',
              id: wire.id,
              colour: event.target.value as Wire['colour'],
            })
          }
        >
          {WIRE_COLOURS.map((colour) => (
            <option key={colour} value={colour}>
              {t(WIRE_COLOUR_WORD[colour])}
            </option>
          ))}
        </select>
      </div>
      <p className="small text-secondary mb-2">{t('vlab.wire.length', { cm: wire.length / 10 })}</p>
      <p className="small text-secondary mb-2">{t('vlab.wire.help')}</p>
      <button
        type="button"
        className="btn btn-sm btn-outline-danger"
        onClick={() => send({ type: 'key', key: 'Delete', shift: false, ctrl: false })}
      >
        <i className="bi bi-trash" aria-hidden="true" /> {t('vlab.props.delete')}
      </button>
    </>
  );
}

/** Properties of the selection, or of the bench when nothing is selected. */
export function PropertiesPanel() {
  const t = useT();
  const doc = useBenchStore((s) => s.history.present);
  const selection = useBenchStore((s) => s.ui.selection);
  const edit = useBenchStore((s) => s.edit);

  let body: ReactNode;
  if (selection.length === 1) {
    const ref = selection[0]!;
    const object = findObject(doc, ref);
    if (object !== undefined && ref.kind === 'wire')
      body = <WireProperties wire={object as Wire} />;
    else if (object !== undefined && ref.kind === 'board')
      body = <BoardProperties board={object as PlacedBoard} />;
    else if (object !== undefined)
      body = (
        <PartProperties object={object as PlacedPart} kind={ref.kind as 'part' | 'instrument'} />
      );
  } else if (selection.length > 1) {
    body = (
      <>
        <h2 id="vlab-props-title" className="h6 mb-2">
          {t('vlab.props.selected', { count: selection.length })}
        </h2>
        <ObjectActions />
      </>
    );
  }
  if (body === undefined) {
    body = (
      <>
        <h2 id="vlab-props-title" className="h6 mb-2">
          {t('vlab.props.bench')}
        </h2>
        <TextField
          label={t('vlab.props.benchName')}
          value={doc.meta.name}
          onCommit={(name) => {
            const error = edit({ type: 'rename', name });
            return error === undefined ? undefined : t(ERROR_KEY[error]);
          }}
        />
        <p className="small text-secondary mb-0">
          {t('vlab.props.benchSummary', {
            parts: doc.parts.length,
            instruments: doc.instruments.length,
          })}
        </p>
      </>
    );
  }
  return (
    <section className="panel vlab-props" aria-labelledby="vlab-props-title">
      {body}
    </section>
  );
}
