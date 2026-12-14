import katex from 'katex';
import 'katex/dist/katex.min.css';
import { useMemo } from 'react';

interface MathBlockProps {
  latex: string;
  /** Display style (centred, large) or inline. */
  display?: boolean;
}

/**
 * Typeset LaTeX with KaTeX. The LaTeX comes from the solver, but it can contain names the user
 * typed (references, net labels), so KaTeX runs with `trust` off. That keeps commands such as
 * \href and \includegraphics disabled, and unknown commands render as plain text instead of throwing.
 */
export function MathBlock({ latex, display = true }: MathBlockProps) {
  const html = useMemo(
    () =>
      katex.renderToString(latex, {
        displayMode: display,
        throwOnError: false,
        strict: 'ignore',
        trust: false,
        output: 'htmlAndMathml',
      }),
    [latex, display],
  );
  return (
    <span
      className={display ? 'math math--display' : 'math'}
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}
