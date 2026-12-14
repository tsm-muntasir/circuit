import { currentDocument } from '@eee/circuit-engine';
import { useEffect } from 'react';
import { useDesignerStore, zoomAround } from '../store/designerStore';

function isTyping(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  return target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName);
}

interface ShortcutOptions {
  /** Fit the whole drawing in the view. Needs the canvas size, so the page provides it. */
  fit: () => void;
  /** Centre of the canvas in screen pixels, used as the zoom anchor. */
  viewCentre: () => { x: number; y: number };
}

/** Keyboard shortcuts from docs/06 section 6. Ignored while typing in a field. */
export function useDesignerShortcuts({ fit, viewCentre }: ShortcutOptions): void {
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent): void => {
      if (isTyping(event.target) || event.altKey) return;
      const state = useDesignerStore.getState();
      const mod = event.ctrlKey || event.metaKey;
      const key = event.key.toLowerCase();
      const grid = currentDocument(state.session).settings.gridSize;
      const handled = (): void => event.preventDefault();

      if (mod) {
        switch (key) {
          case 'z':
            handled();
            if (event.shiftKey) state.redo();
            else state.undo();
            return;
          case 'y':
            handled();
            state.redo();
            return;
          case 'c':
            handled();
            state.copySelection();
            return;
          case 'x':
            handled();
            state.cutSelection();
            return;
          case 'v':
            handled();
            state.paste();
            return;
          case 'a':
            handled();
            state.selectAll();
            return;
          case 'd':
            handled();
            state.copySelection();
            state.paste();
            return;
          default:
            return;
        }
      }

      switch (key) {
        case 'delete':
        case 'backspace':
          handled();
          state.deleteSelection();
          return;
        case 'r':
          handled();
          state.rotateSelection(event.shiftKey ? -1 : 1);
          return;
        case 'f':
          handled();
          state.flipSelection(event.shiftKey ? 'v' : 'h');
          return;
        case 'v':
          state.setTool('select');
          return;
        case 'w':
          state.setTool('wire');
          return;
        case 'g':
          state.toggleGrid();
          return;
        case '+':
        case '=':
          state.setViewport(zoomAround(state.viewport, 1.25, viewCentre()));
          return;
        case '-':
          state.setViewport(zoomAround(state.viewport, 0.8, viewCentre()));
          return;
        case '0':
          fit();
          return;
        case 'arrowleft':
        case 'arrowright':
        case 'arrowup':
        case 'arrowdown': {
          handled();
          const step = grid * (event.shiftKey ? 5 : 1);
          const dx = key === 'arrowleft' ? -step : key === 'arrowright' ? step : 0;
          const dy = key === 'arrowup' ? -step : key === 'arrowdown' ? step : 0;
          state.moveSelection(dx, dy);
          return;
        }
        default:
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [fit, viewCentre]);
}
