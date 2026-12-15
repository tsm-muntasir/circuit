import type { Point, Rect, Size } from './geometry.ts';

/**
 * The window onto the bench. A world point `w` (millimetres) appears at `w * zoom + (x, y)` pixels from the canvas's
 * top-left corner. `zoom` is pixels per millimetre.
 */
export interface View {
  x: number;
  y: number;
  zoom: number;
}

export const MIN_ZOOM = 0.2;
export const MAX_ZOOM = 16;

export const clampZoom = (zoom: number): number => Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, zoom));

export const worldToScreen = (view: View, p: Point): Point => ({
  x: p.x * view.zoom + view.x,
  y: p.y * view.zoom + view.y,
});

export const screenToWorld = (view: View, p: Point): Point => ({
  x: (p.x - view.x) / view.zoom,
  y: (p.y - view.y) / view.zoom,
});

/** Change the zoom by a factor, keeping the world point under `anchor` (in pixels) where it is. */
export function zoomAround(view: View, factor: number, anchor: Point): View {
  const zoom = clampZoom(view.zoom * factor);
  const ratio = zoom / view.zoom;
  return {
    zoom,
    x: anchor.x - (anchor.x - view.x) * ratio,
    y: anchor.y - (anchor.y - view.y) * ratio,
  };
}

export const panBy = (view: View, dx: number, dy: number): View => ({
  ...view,
  x: view.x + dx,
  y: view.y + dy,
});

/** The view that shows `rect` whole and centred, with `padding` pixels around it. */
export function fitView(rect: Rect, canvas: Size, padding = 24): View {
  const zoom = clampZoom(
    Math.min((canvas.w - padding * 2) / rect.w, (canvas.h - padding * 2) / rect.h),
  );
  return {
    zoom,
    x: canvas.w / 2 - (rect.x + rect.w / 2) * zoom,
    y: canvas.h / 2 - (rect.y + rect.h / 2) * zoom,
  };
}

/** The world rectangle that is on screen. */
export function visibleWorld(view: View, canvas: Size): Rect {
  const a = screenToWorld(view, { x: 0, y: 0 });
  const b = screenToWorld(view, { x: canvas.w, y: canvas.h });
  return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
}
