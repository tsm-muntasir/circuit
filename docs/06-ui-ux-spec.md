# UI/UX Design Specification

Direction: a calm, precise engineering tool in the spirit of CAD and EDA software. Neutral surfaces, one restrained accent, strong typography, no decoration that carries no information. Dark and light themes are both first-class.

## 1. Design tokens

Defined in `apps/web/src/styles/tokens.css` as CSS custom properties and mapped to Bootstrap's `data-bs-theme`. Hex values are starting points, and contrast is verified in Phase 2.

| Token                       | Light                             | Dark                              | Use                        |
| --------------------------- | --------------------------------- | --------------------------------- | -------------------------- |
| `--surface-0`               | `#F6F7F9`                         | `#0F1216`                         | App background             |
| `--surface-1`               | `#FFFFFF`                         | `#161A20`                         | Panels                     |
| `--surface-2`               | `#EEF0F3`                         | `#1D222A`                         | Toolbars, table headers    |
| `--border`                  | `#D8DCE2`                         | `#2B323C`                         | Hairlines (1 px)           |
| `--text-1`                  | `#14181F`                         | `#E6E9EE`                         | Primary text               |
| `--text-2`                  | `#4B5563`                         | `#A3ACB9`                         | Secondary text             |
| `--accent`                  | `#1F6FEB`                         | `#4C9AFF`                         | Primary actions, selection |
| `--canvas-grid`             | `#E3E6EB`                         | `#232932`                         | Grid dots                  |
| `--wire`                    | `#1B2430`                         | `#C9D1DC`                         | Wires and symbols          |
| `--ok` / `--warn` / `--err` | `#1A7F4B` / `#B26A00` / `#C62828` | `#3FB27F` / `#E0A030` / `#F26B6B` | Status                     |

**Quantity colours** for plots and overlays (colour-blind-safe set, always paired with a line style or label so colour is never the only cue): voltage `#2B6CB0`, current `#C05621`, power `#6B46C1`, energy `#2F855A`.

| Aspect          | Spec                                                                                                                                     |
| --------------- | ---------------------------------------------------------------------------------------------------------------------------------------- |
| Typography      | UI: Inter (system fallback). Values, node names, code: JetBrains Mono. Equations: KaTeX. Base 14 px in tools, 16 px in learning content  |
| Spacing         | 4 px base unit. Panels use 12 or 16 px padding                                                                                           |
| Radius / shadow | 6 px radius. One soft shadow level for floating menus only. Panels are separated by borders, not shadows                                 |
| Motion          | 120–180 ms ease-out for panel and hover transitions. `prefers-reduced-motion` disables the current-flow animation and uses static arrows |
| Icons           | One outline icon set (Bootstrap Icons), 16 px in toolbars                                                                                |

## 2. Application shell

```
┌──────────────────────────────────────────────────────────────────────────────┐
│ ⚡ EEE Circuit Studio   [ Search… ⌘K ]   Project: RC Filter ▾   ● Saved  ☾  👤 │  top bar (48 px)
├────────┬─────────────────────────────────────────────────────────────────────┤
│ ▣ Dash │                                                                     │
│ ✎ Design                                                                     │
│ ∑ Solver│                      main workspace (route content)                │
│ ∿ Sim   │                                                                     │
│ ƒ Calc  │                                                                     │
│ ▤ Learn │                                                                     │
│ ? Prac  │                                                                     │
│ 🗀 Proj │                                                                     │
│ ⚙ Set   │                                                                     │
└────────┴─────────────────────────────────────────────────────────────────────┘
 sidebar: 220 px, collapses to 56 px icons; off-canvas drawer below 768 px
```

- Top bar: logo, global search (components, calculators, lessons, projects), current project name (editable inline), save status, theme switch (light / dark / system), profile menu.
- Save status values: `Saving…`, `Saved`, `Offline, changes kept locally`, `Conflict, reload needed`, `Unsaved`.
- The sidebar highlights the current section and has tooltips when collapsed.

## 3. Circuit Designer workspace

```
┌──────────┬──────────────────────────────────────────────────┬────────────────┐
│ LIBRARY  │ [▶ Select][✋ Pan][╱ Wire]  ⟲ ⟳  ⌕+ ⌕−  Fit  Grid  Rot Flip│ PROPERTIES     │
│ 🔍 search│ ┌──────────────────────────────────────────────┐ │ R1 · Resistor  │
│ ▾ Basic  │ │ · · · · · · · · · · · · · · · · · · · · · ·  │ │ Reference [R1] │
│   R C L  │ │ · ·   ┌─R1─┐   ┌──R2──┐ · · · · · · · · · ·   │ │ Value  [100 Ω] │
│   V I ⏚  │ │ · · ──┤    ├───┤      ├──┐ · · · · · · · ·   │ │ Tolerance [5%] │
│ ▸ Semi.  │ │ · ·  V1    ·  · · · ·   ⏚ · · · · · · · ·   │ │ Power  [0.25 W]│
│ ▸ AC     │ │ · · · · · · · · · · · · · · · · · · · · · ·  │ │ ───────────── │
│ ▸ Adv.   │ └──────────────────────────────────────────────┘ │ ANALYSIS       │
│ ★ Fav.   │                                                  │ Method [Thevenin ▾] │
│          │                                                  │ Port: pick on canvas│
│          │                                                  │ [ Solve ]  [Learn] │
├──────────┴──────────────────────────────────────────────────┴────────────────┤
│ RESULTS │ STEPS │ EQUIVALENT │ GRAPHS │ LOG (3 warnings)            ⌃ resize  │
│  Vth = 8.000 V   Rth = 4.000 Ω   ✓ Verified                                  │
└──────────────────────────────────────────────────────────────────────────────┘
```

| Area                               | Behaviour                                                                                                                                                                                                                        |
| ---------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Library (left, 240 px)             | Collapsible categories, search, drag to place, double-click or Enter to place at the viewport centre. Favourites and recently used at the top. Each entry shows the symbol and name                                              |
| Canvas                             | Dot grid, pan with space+drag or middle mouse, wheel to zoom (pinch on touchpads). Selected objects show an accent outline and handles. Terminals are visible small circles on hover. Unconnected terminals show an amber ring   |
| Wire tool                          | Click a terminal, then click another terminal or a wire to finish. Orthogonal routing preview follows the pointer. Esc cancels. A junction dot appears only where a connection exists                                            |
| Properties (right, 300 px)         | Context-sensitive: selected component, multi-selection (common fields), nothing selected (circuit settings). Values accept SI prefixes and units (`4.7k`, `10 uF`, `1meg`). Invalid input is flagged inline and is not committed |
| Analysis (right, below properties) | Pick method or theorem. Port selection by clicking two terminals or nodes on the canvas (highlighted `a` and `b`). Buttons: **Solve** (full result) and **Learn** (step-by-step mode)                                            |
| Bottom drawer                      | Tabs: Results (key values and verification badge), Steps (trace), Equivalent (rendered equivalent circuit), Graphs (plots), Log (diagnostics, clickable to select the offending object)                                          |
| Annotations                        | Toggles for node voltages, branch currents, and power overlays. Current arrows follow the passive sign convention, and the legend states it                                                                                      |
| Verification badge                 | `✓ Verified` (all checks passed, expandable to the list) or `⚠ Unverified` with the failed check named. It is never hidden                                                                                                       |

### Diagnostics in the editor

- Errors and warnings from `compile()` and the structure checks appear live (debounced 300 ms) as markers on the canvas and in the Log tab.
- Each message names the cause and a fix, for example: "V1 and V2 form a loop of voltage sources. Add a series resistance to one of them."
- Clicking a message centres and selects the object.

## 4. Other key screens

### Dashboard

A grid of cards: Quick actions (6 buttons from the PRD), Recent projects (thumbnail, name, modified), Saved simulations, Recent calculators, Learning progress (bar per subject, completed lessons), Practice scores (sparkline per topic), Favourite tools. Empty states carry a single clear action ("Create your first circuit").

### Circuit Solver (Problem Solver)

A stepped wizard: 1 Choose input (template, blank form, schematic from a project, upload image [disabled with a note], free text [later]) → 2 Review parsed circuit (values table, schematic preview) → 3 Choose unknown and method (recommended method preselected with the reason) → 4 Solution (steps, answer, verification, explanation). The student can go back at any step.

### Simulation Lab

Canvas with the same schematic (read-only editing disabled while running), transport controls (Run, Pause, Stop, Reset), speed slider, time-step and stop-time fields. The bottom drawer shows probes. Clicking a component adds its voltage, current, or power trace to the plot. Cursor readout is linked across plots.

### Calculators

Left list with category groups and search. The main area shows: formula (KaTeX), a form with labelled inputs and unit selectors, a "solve for" selector where applicable, result with steps, and a copy button. Inputs are validated on change, with messages in plain language.

### Learning Center

Subject grid, then a lesson list, then a lesson page: sticky table of contents, sections as in FR-L2, embedded interactive circuits ("Open in Designer"), notes side panel. **Step-by-step mode** is a focused view: current step prompt, an answer field with unit selector, "Check" (shows correct or incorrect, tolerance explained), "Hint", "Show step" (reveals the working), and a progress bar. Students may skip, but skipped steps are recorded.

### Projects

Folder tree on the left, list or grid view, search, sort, bulk actions, trash view, version history drawer with restore.

### Auth

Single centred card on the neutral background: login, register, forgot password, reset. Password rules shown up front. No account-existence leaks in messages.

## 5. Schematic symbols

- Two standards, switchable in Settings: **ANSI/IEEE** (zig-zag resistor) is the default, **IEC** (rectangle resistor) the alternative. Each symbol is an SVG with named terminal anchors that match the engine's terminal names.
- Symbols are drawn on a 20 px grid, with terminals on grid points, so wires always land on grid.
- Labels: reference above or left, value below or right. Labels rotate with the part but stay upright (never upside-down).
- Polarity marks (+, −) on sources, capacitors (electrolytic), and diodes are part of the symbol.

## 6. Keyboard shortcuts

| Key                | Action                               | Key             | Action                         |
| ------------------ | ------------------------------------ | --------------- | ------------------------------ |
| V                  | Select tool                          | W               | Wire tool                      |
| Space (hold)       | Pan                                  | R               | Rotate selection 90°           |
| F                  | Flip horizontally (Shift+F vertical) | Del / Backspace | Delete                         |
| Ctrl/⌘+C / X / V   | Copy / cut / paste                   | Ctrl/⌘+D        | Duplicate                      |
| Ctrl/⌘+Z / Shift+Z | Undo / redo                          | Ctrl/⌘+A        | Select all                     |
| Ctrl/⌘+S           | Save version                         | Ctrl/⌘+K        | Global search                  |
| + / − / 0          | Zoom in / out / fit                  | G               | Toggle grid snapping           |
| Arrow keys         | Nudge by one grid step (Shift: five) | Esc             | Cancel tool or clear selection |
| Enter              | Run the selected analysis            | ?               | Show shortcuts                 |

## 7. Accessibility

| Area           | Requirement                                                                                                                                                                                                                                                                                                                                         |
| -------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Keyboard       | Every control reachable and operable. Components can be placed from the library with Enter, moved with arrow keys, and wired through a keyboard flow: Tab to a terminal, Enter to start, Tab to another terminal, Enter to finish. The wire list in the Log panel also lets the user connect two terminals through a form (non-pointer alternative) |
| Screen readers | The canvas has an accessible outline view: a list of components with their connections ("R1: A to node n1, B to node n2"). Results tables are real tables. Verification and status changes are announced through `aria-live`                                                                                                                        |
| Contrast       | 4.5:1 for text, 3:1 for UI components and symbols, in both themes                                                                                                                                                                                                                                                                                   |
| Colour         | Voltage, current, and power are distinguished by label and line style as well as colour. Error and warning states carry an icon and text                                                                                                                                                                                                            |
| Maths          | KaTeX output includes MathML, and each equation has a text alternative in plain words for steps                                                                                                                                                                                                                                                     |
| Focus          | Visible focus ring (2 px accent), logical order, no keyboard traps in the canvas (Esc leaves)                                                                                                                                                                                                                                                       |
| Motion         | Reduced-motion setting respected, animation can be turned off in Settings                                                                                                                                                                                                                                                                           |
| Zoom           | Layout holds at 200% browser zoom                                                                                                                                                                                                                                                                                                                   |

## 8. Responsive behaviour

| Width        | Behaviour                                                                                                                                |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------- |
| ≥ 1280 px    | Full designer: library, canvas, properties, bottom drawer                                                                                |
| 1024–1279 px | Library collapses to icons, properties as a slide-over                                                                                   |
| 768–1023 px  | Designer works with touch (pinch, drag). Panels are overlays. A banner suggests a larger screen for editing                              |
| < 768 px     | Designer is **view and solve only** (open, zoom, inspect, run analysis). Dashboard, calculators, learning, and practice are fully usable |

## 9. States and feedback

| State                   | Treatment                                                                                          |
| ----------------------- | -------------------------------------------------------------------------------------------------- |
| Loading                 | Skeletons for lists, a progress indicator for solves longer than 300 ms                            |
| Empty                   | One sentence and one action                                                                        |
| Error                   | Plain message, cause, and next step. Technical detail in an expandable section with the request id |
| Offline                 | The designer keeps working and saves locally. A banner shows status                                |
| Destructive actions     | Confirmation naming the object. Deletes go to Trash where possible                                 |
| Long solves (transient) | Streaming progress with a cancel button                                                            |

## 10. UX copy rules

- Name the object in the message: "R3 has no value", not "A component has an error".
- Show units wherever a number appears, and use SI prefixes (`2.2 kΩ`, `15 µF`).
- Display four significant digits by default (a setting). Stored values are never rounded.
- Never say "correct" about a result without the verification badge to support it.
