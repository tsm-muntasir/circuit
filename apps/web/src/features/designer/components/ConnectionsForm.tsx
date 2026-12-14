import {
  COMPONENT_DEFS,
  currentDocument,
  endpointPosition,
  routeOrthogonal,
} from '@eee/circuit-engine';
import type { Endpoint, SchematicDocument } from '@eee/circuit-engine';
import { type FormEvent, useId, useMemo, useState } from 'react';
import { useDesignerStore } from '../store/designerStore';

interface TerminalOption {
  value: string;
  label: string;
  endpoint: Endpoint;
}

function terminalOptions(
  doc: SchematicDocument,
  terminalNodes: Readonly<Record<string, string>>,
): TerminalOption[] {
  return Object.values(doc.components)
    .sort((a, b) => a.ref.localeCompare(b.ref, undefined, { numeric: true }))
    .flatMap((part) =>
      COMPONENT_DEFS[part.type].terminals.map((terminal) => {
        const node = terminalNodes[`${part.id}.${terminal}`];
        return {
          value: `${part.id}.${terminal}`,
          label: `${part.ref} ${terminal}${node === undefined ? '' : ` (node ${node})`}`,
          endpoint: { kind: 'terminal' as const, componentId: part.id, terminal },
        };
      }),
    );
}

function describe(doc: SchematicDocument, endpoint: Endpoint): string {
  if (endpoint.kind === 'junction') return 'a junction';
  const part = doc.components[endpoint.componentId];
  return part === undefined ? 'a removed part' : `${part.ref} ${endpoint.terminal}`;
}

/**
 * Wiring without a pointer (NFR-10): pick two terminals and connect them, and see and remove the existing wires.
 * The wire is drawn with right-angle bends, as the canvas draws it. The same rules apply as on the canvas (a
 * terminal cannot be wired to itself, for example), and a refused wire shows the same message.
 */
export function ConnectionsForm({
  terminalNodes,
}: {
  terminalNodes: Readonly<Record<string, string>>;
}) {
  const baseId = useId();
  const doc = useDesignerStore((s) => currentDocument(s.session));
  const options = useMemo(() => terminalOptions(doc, terminalNodes), [doc, terminalNodes]);
  // The drop-downs hold a choice for every terminal, a thousand with five hundred parts. Their markup is rebuilt only
  // when the text of a choice changes, not on every edit that leaves the terminals as they were.
  const signature = options.map((o) => `${o.value}=${o.label}`).join('|');
  const choices = useMemo(
    () =>
      options.map((o) => (
        <option key={o.value} value={o.value}>
          {o.label}
        </option>
      )),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [signature],
  );
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [message, setMessage] = useState('');
  const wires = Object.values(doc.wires);

  if (options.length < 2) return null;

  const connect = (event: FormEvent): void => {
    event.preventDefault();
    const a = options.find((o) => o.value === from);
    const b = options.find((o) => o.value === to);
    if (a === undefined || b === undefined) {
      setMessage('Choose both terminals first.');
      return;
    }
    const state = useDesignerStore.getState();
    const start = endpointPosition(doc, a.endpoint);
    const end = endpointPosition(doc, b.endpoint);
    const bends =
      start === undefined || end === undefined
        ? []
        : routeOrthogonal(start, end, Math.abs(end.x - start.x) >= Math.abs(end.y - start.y));
    const before = Object.keys(currentDocument(state.session).wires).length;
    state.completeWire({ endpoint: a.endpoint }, { endpoint: b.endpoint }, bends);
    const after = useDesignerStore.getState().session;
    if (Object.keys(currentDocument(after).wires).length > before) {
      setMessage(`Connected ${a.label} to ${b.label}.`);
      setFrom('');
      setTo('');
    } else {
      setMessage(after.error ?? 'That connection was not made.');
    }
  };

  const remove = (wireId: string, name: string): void => {
    const state = useDesignerStore.getState();
    state.setSelection({ wireIds: [wireId] });
    state.deleteSelection();
    setMessage(`Removed the wire ${name}.`);
  };

  return (
    <div className="mt-3">
      <form onSubmit={connect} aria-labelledby={`${baseId}-title`}>
        <h3 id={`${baseId}-title`} className="h6">
          Connect two terminals
        </h3>
        <div className="d-flex flex-wrap align-items-end gap-2">
          <div>
            <label className="form-label small mb-1" htmlFor={`${baseId}-from`}>
              From
            </label>
            <select
              id={`${baseId}-from`}
              className="form-select form-select-sm"
              value={from}
              onChange={(event) => setFrom(event.target.value)}
            >
              <option value="">Choose a terminal</option>
              {choices}
            </select>
          </div>
          <div>
            <label className="form-label small mb-1" htmlFor={`${baseId}-to`}>
              To
            </label>
            <select
              id={`${baseId}-to`}
              className="form-select form-select-sm"
              value={to}
              onChange={(event) => setTo(event.target.value)}
            >
              <option value="">Choose a terminal</option>
              {choices}
            </select>
          </div>
          <button type="submit" className="btn btn-sm btn-outline-primary">
            Connect
          </button>
        </div>
      </form>
      <p className="small mb-2 mt-1" role="status" aria-live="polite">
        {message}
      </p>
      {wires.length > 0 && (
        <>
          <h3 className="h6">Wires</h3>
          <ul className="list-unstyled small mb-0">
            {wires.map((wire) => {
              const name = `${describe(doc, wire.from)} to ${describe(doc, wire.to)}`;
              return (
                <li key={wire.id} className="d-flex align-items-center gap-2 mb-1">
                  <span className="mono">{name}</span>
                  <button
                    type="button"
                    className="btn btn-sm btn-link p-0"
                    aria-label={`Remove the wire ${name}`}
                    onClick={() => remove(wire.id, name)}
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        </>
      )}
    </div>
  );
}
