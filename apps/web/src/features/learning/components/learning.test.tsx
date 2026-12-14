import { walkBlocks } from '@eee/content';
import type { Block, Inline } from '@eee/content';
import { fireEvent, render, screen, within } from '@testing-library/react';
import katex from 'katex';
import { MemoryRouter } from 'react-router';
import { beforeEach, describe, expect, it } from 'vitest';
import { App } from '../../../app/App';
import { LESSONS, LESSON_PROBLEMS } from '../lessons';
import { useProgressStore } from '../store/progressStore';

function renderAt(path: string) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>,
  );
}

beforeEach(() => {
  localStorage.clear();
  useProgressStore.getState().reset();
});

function mathIn(blocks: Block[]): string[] {
  const out: string[] = [];
  const inlines = (nodes: Inline[]): void => {
    for (const node of nodes) {
      if (node.t === 'math') out.push(node.latex);
      else if (node.t === 'strong' || node.t === 'em' || node.t === 'link') inlines(node.children);
    }
  };
  walkBlocks(blocks, (block) => {
    if (block.t === 'math') out.push(block.latex);
    if (block.t === 'heading' || block.t === 'paragraph') inlines(block.children);
    if (block.t === 'list') block.items.forEach(inlines);
  });
  return out;
}

describe('the lesson files', () => {
  it('are all read without a problem, in the web build too', () => {
    expect(LESSON_PROBLEMS).toEqual([]);
    expect(LESSONS.length).toBeGreaterThanOrEqual(8);
  });

  it('contain only LaTeX that KaTeX accepts', () => {
    for (const lesson of LESSONS) {
      for (const latex of mathIn(lesson.body)) {
        expect(
          () => katex.renderToString(latex, { throwOnError: true, strict: 'ignore', trust: false }),
          `${lesson.id}: ${latex}`,
        ).not.toThrow();
      }
    }
  });
});

describe('Learning Center page', () => {
  it('lists the four subjects, each with its lessons as links', () => {
    renderAt('/learning');
    expect(screen.getByRole('heading', { level: 1, name: 'Learning Center' })).toBeInTheDocument();
    for (const subject of [
      'DC circuit fundamentals',
      'Network theorems',
      'AC circuits',
      'Transients',
    ]) {
      expect(screen.getByRole('heading', { name: subject })).toBeInTheDocument();
    }
    for (const lesson of LESSONS) {
      expect(screen.getByRole('link', { name: lesson.title })).toHaveAttribute(
        'href',
        `/learning/${lesson.id}`,
      );
    }
  });

  it('counts the lessons that have been read', () => {
    useProgressStore.getState().toggleLesson('voltage-current-resistance');
    renderAt('/learning');
    const section = screen
      .getByRole('heading', { name: 'DC circuit fundamentals' })
      .closest('section')!;
    expect(within(section).getByText('1 of 3 lessons read')).toBeInTheDocument();
    expect(within(section).getByRole('progressbar')).toHaveAttribute('aria-valuenow', '1');
  });
});

describe('Lesson page', () => {
  it('shows every lesson, with working that the engine produced and no error', () => {
    for (const lesson of LESSONS) {
      const { unmount, container } = renderAt(`/learning/${lesson.id}`);
      expect(
        screen.getByRole('heading', { level: 1, name: lesson.title }),
        lesson.id,
      ).toBeInTheDocument();
      expect(
        screen.queryByText('This example could not be solved.'),
        lesson.id,
      ).not.toBeInTheDocument();
      expect(container.querySelector('.katex-error'), lesson.id).toBeNull();
      expect(container.querySelector('.katex'), lesson.id).not.toBeNull();
      // Everything in the lesson that claims to be verified is.
      expect(screen.queryByText('Not verified'), lesson.id).not.toBeInTheDocument();
      unmount();
    }
  });

  it('draws a worked example from the solver, with its method and its working behind a disclosure', () => {
    renderAt('/learning/series-parallel-dividers');
    const examples = screen.getAllByLabelText('Worked example');
    expect(examples.length).toBeGreaterThanOrEqual(3);
    expect(within(examples[0]!).getAllByText(/Method: /).length).toBeGreaterThanOrEqual(1);
    expect(within(examples[0]!).getByText('Show the working')).toBeInTheDocument();
    expect(within(examples[0]!).getByText('Verified')).toBeInTheDocument();
  });

  it('shows a calculator run with its result and a link to open the calculator', () => {
    renderAt('/learning/voltage-current-resistance');
    const run = screen.getByLabelText("Ohm's law and power calculator");
    expect(within(run).getByText('25.53 mA')).toBeInTheDocument();
    expect(within(run).getByRole('link', { name: 'Open this calculator' })).toHaveAttribute(
      'href',
      '/calculators/ohm',
    );
  });

  it('links to practice with the topic filled in', () => {
    renderAt('/learning/superposition');
    expect(screen.getByRole('link', { name: /Practise this/ })).toHaveAttribute(
      'href',
      '/practice?template=two-source&unknown=i3',
    );
  });

  it('has a table of contents, and the previous and next lessons', () => {
    renderAt('/learning/series-parallel-dividers');
    const toc = screen.getByRole('navigation', { name: 'On this page' });
    expect(within(toc).getByRole('link', { name: 'The voltage divider' })).toHaveAttribute(
      'href',
      '#the-voltage-divider',
    );
    expect(screen.getByRole('link', { name: /Voltage, current, resistance/ })).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: /Kirchhoff's laws and nodal analysis →/ }),
    ).toBeInTheDocument();
  });

  it('marks a lesson as read and back, and remembers it', () => {
    renderAt('/learning/thevenin');
    const button = screen.getByRole('button', { name: /Mark as read/ });
    fireEvent.click(button);
    expect(screen.getByRole('button', { name: /Marked as read/ })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    expect(useProgressStore.getState().completedLessons).toEqual(['thevenin']);
    fireEvent.click(screen.getByRole('button', { name: /Marked as read/ }));
    expect(useProgressStore.getState().completedLessons).toEqual([]);
  });

  it('opens external links safely and renders no HTML from lesson text', () => {
    for (const lesson of LESSONS) {
      const { unmount, container } = renderAt(`/learning/${lesson.id}`);
      for (const link of container.querySelectorAll('a[href^="https://"]')) {
        expect(link.getAttribute('rel')).toBe('noopener noreferrer');
      }
      expect(container.querySelector('script'), lesson.id).toBeNull();
      unmount();
    }
  });

  it('an unknown lesson is the not-found page', () => {
    renderAt('/learning/nope');
    expect(screen.getByRole('heading', { name: 'Page not found' })).toBeInTheDocument();
  });
});
