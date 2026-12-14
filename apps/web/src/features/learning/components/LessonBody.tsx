import { findCalculator } from '@eee/calculators';
import type { Block, Inline } from '@eee/content';
import { formatValue, solveProblem } from '@eee/circuit-engine';
import { Link } from 'react-router';
import { MathBlock } from '../../analysis/components/MathBlock';
import '../../problems/problems.css';
import { VerificationBadge } from '../../analysis/components/VerificationBadge';
import { StepList } from '../../problems/components/StepList';

const CALLOUT_TITLES = {
  definition: 'Definition',
  mistake: 'Common mistake',
  note: 'Note',
  application: 'Application',
} as const;

const CALLOUT_ICONS = {
  definition: 'book',
  mistake: 'exclamation-triangle',
  note: 'info-circle',
  application: 'lightbulb',
} as const;

function Inlines({ nodes }: { nodes: readonly Inline[] }) {
  return (
    <>
      {nodes.map((node, index) => {
        switch (node.t) {
          case 'text':
            return node.text;
          case 'code':
            return (
              <code key={index} className="mono">
                {node.text}
              </code>
            );
          case 'strong':
            return (
              <strong key={index}>
                <Inlines nodes={node.children} />
              </strong>
            );
          case 'em':
            return (
              <em key={index}>
                <Inlines nodes={node.children} />
              </em>
            );
          case 'math':
            return <MathBlock key={index} latex={node.latex} display={false} />;
          case 'link':
            return node.href.startsWith('/') ? (
              <Link key={index} to={node.href}>
                <Inlines nodes={node.children} />
              </Link>
            ) : (
              <a key={index} href={node.href} target="_blank" rel="noopener noreferrer">
                <Inlines nodes={node.children} />
              </a>
            );
        }
      })}
    </>
  );
}

/** A worked example: the engine solves it when the page is drawn, so its numbers cannot be wrong or out of date. */
function WorkedExample({ block }: { block: Extract<Block, { t: 'example' }> }) {
  const { template, unknown, values } = block.example;
  const result = solveProblem({ template, unknown, values });
  if (result.status !== 'ok') {
    return (
      <div className="alert alert-danger small" role="alert">
        This example could not be solved.
      </div>
    );
  }
  return (
    <aside className="lesson__example" aria-label="Worked example">
      <div className="d-flex flex-wrap align-items-center gap-2">
        <span className="badge text-bg-secondary">Worked example</span>
        <VerificationBadge report={result.verification} />
      </div>
      <p className="small mb-1 mt-2">
        <strong>{result.template.name}.</strong>{' '}
        {result.knowns
          .map((k) => `${k.label} = ${formatValue(k.quantity.value, k.quantity.unit)}`)
          .join(', ')}
        .
      </p>
      <p className="mb-1">
        Find: {result.unknown.label}.{' '}
        <strong className="mono">{formatValue(result.answer.value, result.answer.unit)}</strong>
      </p>
      <p className="small mb-1">
        <span className="fw-semibold">Method: {result.method.label}.</span> {result.method.reason}
      </p>
      <details>
        <summary className="small fw-semibold">Show the working</summary>
        <StepList steps={result.steps} />
      </details>
    </aside>
  );
}

/** A calculator run with the lesson's inputs, shown with its result. */
function CalculatorRun({ block }: { block: Extract<Block, { t: 'calculator' }> }) {
  const calculator = findCalculator(block.run.calculator);
  if (calculator === undefined) return null;
  const defaults = Object.fromEntries(
    calculator.inputs.flatMap((f) =>
      f.defaultValue === undefined ? [] : [[f.key, f.defaultValue]],
    ),
  );
  const result = calculator.calculate({ ...defaults, ...block.run.inputs });
  return (
    <aside className="lesson__example" aria-label={`${calculator.name} calculator`}>
      <div className="d-flex flex-wrap align-items-center gap-2 mb-1">
        <span className="badge text-bg-secondary">{calculator.name}</span>
        {result.ok && <VerificationBadge report={result.verification} />}
        <Link to={`/calculators/${calculator.id}`} className="small">
          Open this calculator
        </Link>
      </div>
      {!result.ok ? (
        <div className="alert alert-danger small mb-0" role="alert">
          {result.errors.map((e) => e.message).join(' ')}
        </div>
      ) : (
        <>
          <p className="small text-secondary mb-1">
            Inputs:{' '}
            {calculator.inputs
              .filter((f) => block.run.inputs[f.key] !== undefined)
              .map((f) => `${f.label} = ${block.run.inputs[f.key]}`)
              .join(', ')}
          </p>
          <table className="table table-sm small mb-0">
            <caption className="visually-hidden">Calculator results</caption>
            <tbody>
              {result.outputs.map((o) => (
                <tr key={o.key}>
                  <th scope="row">{o.label}</th>
                  <td className="mono">{o.text}</td>
                </tr>
              ))}
              {result.notes.map((n) => (
                <tr key={n.label}>
                  <th scope="row">{n.label}</th>
                  <td className="mono">{n.text}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </>
      )}
    </aside>
  );
}

function BlockView({ block }: { block: Block }) {
  switch (block.t) {
    case 'heading': {
      const Tag = `h${block.level}` as 'h2' | 'h3' | 'h4';
      return (
        <Tag id={block.id} className={block.level === 2 ? 'h5 mt-4' : 'h6 mt-3'}>
          <Inlines nodes={block.children} />
        </Tag>
      );
    }
    case 'paragraph':
      return (
        <p>
          <Inlines nodes={block.children} />
        </p>
      );
    case 'list': {
      const Tag = block.ordered ? 'ol' : 'ul';
      return (
        <Tag>
          {block.items.map((item, index) => (
            <li key={index}>
              <Inlines nodes={item} />
            </li>
          ))}
        </Tag>
      );
    }
    case 'math':
      return <MathBlock latex={block.latex} />;
    case 'callout':
      return (
        <aside className={`lesson__callout lesson__callout--${block.kind}`}>
          <div className="fw-semibold small">
            <i className={`bi bi-${CALLOUT_ICONS[block.kind]}`} aria-hidden="true" />{' '}
            {CALLOUT_TITLES[block.kind]}
          </div>
          {block.children.map((child, index) => (
            <BlockView key={index} block={child} />
          ))}
        </aside>
      );
    case 'example':
      return <WorkedExample block={block} />;
    case 'calculator':
      return <CalculatorRun block={block} />;
    case 'practice':
      return (
        <p>
          <Link
            className="btn btn-outline-primary btn-sm"
            to={`/practice?template=${encodeURIComponent(block.template)}&unknown=${encodeURIComponent(block.unknown)}`}
          >
            <i className="bi bi-pencil" aria-hidden="true" /> Practise this
          </Link>
        </p>
      );
  }
}

/** A lesson's body. It is built from React elements, never from HTML, so lesson text cannot inject markup. */
export function LessonBody({ blocks }: { blocks: readonly Block[] }) {
  return (
    <div className="lesson">
      {blocks.map((block, index) => (
        <BlockView key={index} block={block} />
      ))}
    </div>
  );
}
