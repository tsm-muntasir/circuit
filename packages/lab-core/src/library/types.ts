import type { ObjectType } from '../catalogue.ts';

/**
 * The component library (docs/COMPONENT_LIBRARY.md). An entry is what a person looks for in the browser: a name on a
 * data sheet, the part it places on the bench, and everything that is known about it: its pins, its limits, what the
 * model does and does not do, and where the figures come from. An entry places one of the part types of the catalogue
 * with some settings already chosen (an LM741 is an 8-pin IC with its device set to LM741), so a saved bench never
 * depends on the library: it holds the type and the settings.
 */

export type LibraryGroup =
  | 'passive'
  | 'semiconductor'
  | 'analog-ic'
  | 'logic-ic'
  | 'digital-io'
  | 'electromechanical'
  | 'source'
  | 'instrument';

export const LIBRARY_GROUPS: readonly LibraryGroup[] = [
  'passive',
  'semiconductor',
  'analog-ic',
  'logic-ic',
  'digital-io',
  'electromechanical',
  'source',
  'instrument',
];

/** How closely the model follows the part. None of them is a manufacturer's own model. */
export type Fidelity =
  /** The part is what its name says and nothing more: a resistor is its resistance. */
  | 'ideal'
  /** The data sheet's typical figures in the engine's own devices. */
  | 'datasheet-typical'
  /** The function and the levels, with the figures of a family of parts. */
  | 'behavioural';

/** How much of the entry is built, so that nothing is claimed that is not. */
export type Completeness =
  /** Every item of the acceptance list: pins, model, settings, limits, documentation, tests. */
  | 'complete'
  /** Built and tested, with a named gap. */
  | 'partial';

export interface PinSpec {
  /** The terminal of the part on the bench. */
  terminal: string;
  /** The number printed on the package, when the package has numbered pins. */
  pin?: string;
  /** The name on the data sheet. */
  name: string;
  /** What the pin is for. */
  function: string;
}

export interface Figure {
  label: string;
  value: string;
}

export interface LibraryEntry {
  id: string;
  name: string;
  group: LibraryGroup;
  /** What a person might type to find it, besides its name. */
  tags: readonly string[];
  type: ObjectType;
  /** The settings it is placed with, over the defaults of the type. */
  preset: Readonly<Record<string, number | string | boolean>>;
  summary: string;
  /**
   * The element type of the Designer whose schematic symbol is this part's, or null where the Designer has none (an IC
   * is drawn as a picture on the bench and has no symbol yet).
   */
  symbol: string | null;
  package: string;
  pins: readonly PinSpec[];
  /** The limits of the real part, as its data sheet gives them. */
  limits: readonly Figure[];
  /** What the bench does when a rating is passed. */
  failure: { supported: boolean; text: string };
  model: {
    fidelity: Fidelity;
    summary: string;
    /** What the model leaves out of the part, or does differently. */
    simplifications: readonly string[];
    /** What the part does that the bench cannot show. */
    unsupported: readonly string[];
  };
  datasheet: {
    /** The part and the maker whose data sheet the figures are from. */
    reference: string;
    /** The figures the model is made from, or checked against. */
    figures: readonly Figure[];
  };
  completeness: Completeness;
  /** The gap, when the entry is partial. */
  gap?: string;
}

export interface LibraryFilter {
  query?: string;
  groups?: readonly LibraryGroup[];
  fidelity?: readonly Fidelity[];
  /** Only the parts that the bench can fail. */
  canFail?: boolean;
  completeness?: Completeness;
  /** Only these ids, such as the favourites. */
  ids?: readonly string[];
}
