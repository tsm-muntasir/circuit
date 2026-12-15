import {
  COMPONENT_DEFS,
  CONTROLLER_TYPES,
  currentDocument,
  formatValue,
} from '@eee/circuit-engine';
import type { ComponentType, ParamDef, SchematicComponent } from '@eee/circuit-engine';
import { useEffect, useState } from 'react';
import { useT } from '../../../i18n';
import { useDesignerStore } from '../store/designerStore';

/** Right-hand panel: properties of the selected part, or of the circuit when nothing is selected. */
export function PropertyEditor() {
  const t = useT();
  const doc = useDesignerStore((s) => currentDocument(s.session));
  const selection = useDesignerStore((s) => s.session.selection);
  const store = useDesignerStore;

  const count =
    selection.componentIds.length +
    selection.junctionIds.length +
    selection.wireIds.length +
    selection.netLabelIds.length;

  if (selection.componentIds.length === 1 && count === 1) {
    const component = doc.components[selection.componentIds[0]!];
    if (component !== undefined) return <ComponentProperties component={component} />;
  }

  return (
    <section className="panel" aria-labelledby="props-title">
      {count === 0 ? (
        <CircuitProperties />
      ) : (
        <>
          <h2 id="props-title" className="h6 mb-2">
            {t('designer.props.selected', { count })}
          </h2>
          <div className="d-flex flex-wrap gap-2">
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => store.getState().rotateSelection()}
            >
              <i className="bi bi-arrow-clockwise" aria-hidden="true" />{' '}
              {t('designer.props.rotate')}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-secondary"
              onClick={() => store.getState().flipSelection('h')}
            >
              <i className="bi bi-symmetry-vertical" aria-hidden="true" />{' '}
              {t('designer.props.flip')}
            </button>
            <button
              type="button"
              className="btn btn-sm btn-outline-danger"
              onClick={() => store.getState().deleteSelection()}
            >
              <i className="bi bi-trash" aria-hidden="true" /> {t('designer.props.delete')}
            </button>
          </div>
        </>
      )}
    </section>
  );
}

function CircuitProperties() {
  const t = useT();
  const doc = useDesignerStore((s) => currentDocument(s.session));
  const rename = useDesignerStore((s) => s.rename);
  const changeSettings = useDesignerStore((s) => s.changeSettings);
  const showGrid = useDesignerStore((s) => s.showGrid);
  const toggleGrid = useDesignerStore((s) => s.toggleGrid);
  const [name, setName] = useState(doc.meta.name);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => setName(doc.meta.name), [doc.meta.name]);

  const commit = (): void => {
    if (name === doc.meta.name) return;
    const message = rename(name);
    setError(message);
    if (message !== null) setName(doc.meta.name);
  };

  return (
    <>
      <h2 id="props-title" className="h6 mb-2">
        {t('designer.props.circuit')}
      </h2>
      <div className="mb-3">
        <label className="form-label small" htmlFor="circuit-name">
          {t('designer.props.name')}
        </label>
        <input
          id="circuit-name"
          className={`form-control form-control-sm${error === null ? '' : ' is-invalid'}`}
          value={name}
          onChange={(event) => setName(event.target.value)}
          onBlur={commit}
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          aria-describedby={error === null ? undefined : 'circuit-name-error'}
        />
        {error !== null && (
          <div id="circuit-name-error" className="invalid-feedback">
            {error}
          </div>
        )}
      </div>
      <fieldset className="mb-3">
        <legend className="form-label small">{t('designer.props.display')}</legend>
        <Check
          label={t('designer.props.showRefs')}
          checked={doc.settings.showLabels}
          onChange={(v) => changeSettings({ showLabels: v })}
        />
        <Check
          label={t('designer.props.showValues')}
          checked={doc.settings.showValues}
          onChange={(v) => changeSettings({ showValues: v })}
        />
        <Check label={t('designer.props.showGrid')} checked={showGrid} onChange={toggleGrid} />
      </fieldset>
      <div className="mb-3">
        <label className="form-label small" htmlFor="symbol-standard">
          {t('designer.props.standard')}
        </label>
        <select
          id="symbol-standard"
          className="form-select form-select-sm"
          value={doc.settings.symbolStandard}
          onChange={(event) =>
            changeSettings({ symbolStandard: event.target.value as 'ANSI' | 'IEC' })
          }
        >
          <option value="ANSI">{t('designer.props.ansi')}</option>
          <option value="IEC">{t('designer.props.iec')}</option>
        </select>
      </div>
      <p className="text-secondary small mb-0">
        {t('designer.props.summary', {
          parts: Object.keys(doc.components).length,
          wires: Object.keys(doc.wires).length,
        })}
      </p>
    </>
  );
}

function Check({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (value: boolean) => void;
}) {
  const id = `check-${label.replace(/\s+/g, '-').toLowerCase()}`;
  return (
    <div className="form-check">
      <input
        id={id}
        type="checkbox"
        className="form-check-input"
        checked={checked}
        onChange={(e) => onChange(e.target.checked)}
      />
      <label className="form-check-label" htmlFor={id}>
        {label}
      </label>
    </div>
  );
}

function ComponentProperties({ component }: { component: SchematicComponent }) {
  const t = useT();
  const def = COMPONENT_DEFS[component.type];
  const doc = useDesignerStore((s) => currentDocument(s.session));
  const setReference = useDesignerStore((s) => s.setReference);
  const rotateSelection = useDesignerStore((s) => s.rotateSelection);
  const flipSelection = useDesignerStore((s) => s.flipSelection);
  const deleteSelection = useDesignerStore((s) => s.deleteSelection);
  const [ref, setRef] = useState(component.ref);
  const [refError, setRefError] = useState<string | null>(null);

  useEffect(() => {
    setRef(component.ref);
    setRefError(null);
  }, [component.id, component.ref]);

  const commitRef = (): void => {
    if (ref === component.ref) return;
    const message = setReference(component.id, ref);
    setRefError(message);
    if (message !== null) setRef(component.ref);
  };

  const controllers = Object.values(doc.components)
    .filter((c) => CONTROLLER_TYPES.has(c.type as ComponentType) && c.id !== component.id)
    .map((c) => c.ref);

  return (
    <section className="panel" aria-labelledby="props-title">
      <h2 id="props-title" className="h6 mb-1">
        {def.label}
      </h2>
      <p className="text-secondary small mb-3">{component.ref}</p>

      <div className="mb-3">
        <label className="form-label small" htmlFor="prop-ref">
          {t('designer.props.reference')}
        </label>
        <input
          id="prop-ref"
          className={`form-control form-control-sm${refError === null ? '' : ' is-invalid'}`}
          value={ref}
          onChange={(event) => setRef(event.target.value)}
          onBlur={commitRef}
          onKeyDown={(event) => event.key === 'Enter' && event.currentTarget.blur()}
          aria-describedby={refError === null ? undefined : 'prop-ref-error'}
        />
        {refError !== null && (
          <div id="prop-ref-error" className="invalid-feedback">
            {refError}
          </div>
        )}
      </div>

      {def.params.map((param) => (
        <ParamField
          key={`${component.id}.${param.key}`}
          component={component}
          param={param}
          controllers={controllers}
        />
      ))}

      <div className="d-flex flex-wrap gap-2 mt-3">
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          onClick={() => rotateSelection()}
        >
          <i className="bi bi-arrow-clockwise" aria-hidden="true" /> {t('designer.props.rotate')}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline-secondary"
          onClick={() => flipSelection('h')}
        >
          <i className="bi bi-symmetry-vertical" aria-hidden="true" /> {t('designer.props.flip')}
        </button>
        <button
          type="button"
          className="btn btn-sm btn-outline-danger"
          onClick={() => deleteSelection()}
        >
          <i className="bi bi-trash" aria-hidden="true" /> {t('designer.props.delete')}
        </button>
      </div>
    </section>
  );
}

interface ParamFieldProps {
  component: SchematicComponent;
  param: ParamDef;
  controllers: string[];
}

function displayValue(param: ParamDef, value: unknown): string {
  if (typeof value === 'number') return formatValue(value, '', { digits: 6 }).replace(' ', '');
  return value === undefined ? '' : String(value);
}

function ParamField({ component, param, controllers }: ParamFieldProps) {
  const t = useT();
  const setParameter = useDesignerStore((s) => s.setParameter);
  const stored = component.params[param.key];
  const [text, setText] = useState(displayValue(param, stored));
  const [error, setError] = useState<string | null>(null);
  const id = `prop-${param.key}`;

  useEffect(() => {
    setText(displayValue(param, stored));
    setError(null);
  }, [param, stored]);

  const commit = (raw: unknown): void => {
    const message = setParameter(component.id, param.key, raw);
    setError(message);
    if (message !== null) setText(displayValue(param, stored));
  };

  const label = param.unit === '' ? param.label : `${param.label} (${param.unit})`;

  if (param.kind === 'boolean') {
    return (
      <div className="form-check mb-3">
        <input
          id={id}
          type="checkbox"
          className="form-check-input"
          checked={stored === true}
          onChange={(e) => commit(e.target.checked)}
        />
        <label className="form-check-label" htmlFor={id}>
          {param.label}
        </label>
      </div>
    );
  }

  if (param.kind === 'enum' || param.key === 'controller') {
    const options = param.kind === 'enum' ? [...(param.choices ?? [])] : controllers;
    return (
      <div className="mb-3">
        <label className="form-label small" htmlFor={id}>
          {param.label}
        </label>
        <select
          id={id}
          className={`form-select form-select-sm${error === null ? '' : ' is-invalid'}`}
          value={typeof stored === 'string' ? stored : ''}
          onChange={(event) => commit(event.target.value)}
          aria-describedby={error === null ? undefined : `${id}-error`}
        >
          {param.key === 'controller' && (
            <option value="">{t('designer.props.chooseElement')}</option>
          )}
          {options.map((option) => (
            <option key={option} value={option}>
              {option}
            </option>
          ))}
        </select>
        {error !== null && (
          <div id={`${id}-error`} className="invalid-feedback">
            {error}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="mb-3">
      <label className="form-label small" htmlFor={id}>
        {label}
        {param.optional && <span className="text-secondary"> {t('designer.props.optional')}</span>}
      </label>
      <input
        id={id}
        className={`form-control form-control-sm mono${error === null ? '' : ' is-invalid'}`}
        value={text}
        inputMode="text"
        autoComplete="off"
        onChange={(event) => setText(event.target.value)}
        onBlur={() => text !== displayValue(param, stored) && commit(text)}
        onKeyDown={(event) => {
          if (event.key === 'Enter') event.currentTarget.blur();
          if (event.key === 'Escape') {
            setText(displayValue(param, stored));
            setError(null);
            event.currentTarget.blur();
          }
        }}
        aria-describedby={error === null ? undefined : `${id}-error`}
      />
      {error !== null && (
        <div id={`${id}-error`} className="invalid-feedback">
          {error}
        </div>
      )}
    </div>
  );
}
