import { documentBounds } from '@eee/circuit-engine';
import type { SchematicDocument } from '@eee/circuit-engine';
import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { SchematicLayer } from '../components/SchematicLayer';

/**
 * Standalone styles for exported images. The app's stylesheet and theme variables are not
 * available inside an exported file, so exports always use the light palette.
 */
const EXPORT_STYLE = `
.wire{fill:none;stroke:#1b2430;stroke-width:2;stroke-linejoin:round;stroke-linecap:round}
.junction{fill:#1b2430}
.designer-component{color:#1b2430}
.designer-component .sym{fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
.designer-component .sym-thick{stroke-width:3.5}
.designer-component .sym-dash{stroke-dasharray:4 3}
.designer-component .sym-dot{fill:currentColor;stroke:none}
.designer-component .sym-sign{stroke-width:1.5}
.sym-label,.sym-value,.net-label{font-family:ui-monospace,Menlo,Consolas,monospace;stroke:none;fill:#14181f}
.sym-label{font-size:12px;font-weight:600}
.sym-value{font-size:11px;fill:#4b5563}
.net-label{font-size:12px;font-weight:600;fill:#1f6feb}
.terminal{fill:#1b2430;stroke:none}
.terminal--free{fill:#fff;stroke:#b26a00;stroke-width:1.5}
`;

export interface SvgExport {
  svg: string;
  width: number;
  height: number;
}

/** Escape text for use in an XML attribute or title. */
function escapeXml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/**
 * Render the document as a standalone SVG. Built from the document model, not from a
 * screenshot of the page, so it looks the same in every browser. `undefined` for an empty drawing.
 */
export function renderSvg(doc: SchematicDocument, margin = 40): SvgExport | undefined {
  const bounds = documentBounds(doc, margin);
  if (bounds === undefined) return undefined;
  const width = Math.ceil(bounds.width);
  const height = Math.ceil(bounds.height);
  const body = renderToStaticMarkup(createElement(SchematicLayer, { doc }));
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" ` +
    `viewBox="${bounds.x} ${bounds.y} ${width} ${height}" role="img" aria-label="${escapeXml(doc.meta.name)}">` +
    `<title>${escapeXml(doc.meta.name)}</title><style>${EXPORT_STYLE}</style>` +
    `<rect x="${bounds.x}" y="${bounds.y}" width="${width}" height="${height}" fill="#ffffff"/>` +
    `${body}</svg>`;
  return { svg, width, height };
}

/** Rasterise the SVG at `scale` times its size. Resolves to `undefined` if the drawing is empty or the browser cannot render it. */
export async function renderPng(doc: SchematicDocument, scale = 2): Promise<Blob | undefined> {
  const exported = renderSvg(doc);
  if (exported === undefined) return undefined;

  const url = URL.createObjectURL(
    new Blob([exported.svg], { type: 'image/svg+xml;charset=utf-8' }),
  );
  try {
    const image = new Image();
    image.src = url;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(exported.width * scale);
    canvas.height = Math.round(exported.height * scale);
    const context = canvas.getContext('2d');
    if (context === null) return undefined;
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return await new Promise<Blob | undefined>((resolve) =>
      canvas.toBlob((blob) => resolve(blob ?? undefined), 'image/png'),
    );
  } catch {
    return undefined;
  } finally {
    URL.revokeObjectURL(url);
  }
}
