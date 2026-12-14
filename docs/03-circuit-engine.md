# Circuit Engine: Architecture, Data Model, and Connectivity

The engine is `packages/circuit-engine`. It is pure TypeScript with no DOM, React, Express, or Node imports. Types shown below are design-level. The engine owns these types as plain TypeScript (ADR-011). `packages/schemas` provides the matching Zod validators for API boundaries.

## 1. Pipeline

```mermaid
flowchart LR
    SD[SchematicDocument<br/>what the user drew] --> C[compile<br/>connectivity + validation]
    C -->|diagnostics| UI1[Editor markers]
    C --> CK[Circuit<br/>netlist]
    CK --> S[structural checks<br/>ground, loops, cut-sets]
    S -->|diagnostics| UI1
    S --> A[assemble MNA<br/>real or complex]
    A --> LU[LU solve<br/>equilibrate, pivot, refine]
    LU --> R[raw solution]
    R --> V[verify<br/>KCL, KVL, power, residual]
    R --> T[trace builder<br/>steps + LaTeX values]
    V --> OUT[Result: values + trace + verification]
    T --> OUT
```

Module layout:

```
packages/circuit-engine/src/
├─ units/            parseValue("4.7k") → 4700, formatValue, Quantity, SI prefixes
├─ complex/          Complex type and arithmetic (add, mul, div, conj, abs, arg, polar)
├─ model/            Element definitions, terminal tables, parameter validation
├─ compile/          SchematicDocument → Circuit (union-find), diagnostics
├─ structure/        Graph checks: ground, islands, V-loops, I-cutsets, DC paths
├─ linalg/           LinearSolver interface, DenseLU (real and complex), equilibration, condition estimate
├─ mna/              Stamp functions per element, assembler (DC, AC, companion models)
├─ analysis/         dc.ts, ac.ts, acSweep.ts, transient.ts, equivalentResistance.ts
├─ methods/          nodal.ts, mesh.ts, loop.ts, branch.ts, supernode.ts, supermesh.ts, seriesParallel.ts
├─ theorems/         thevenin.ts, norton.ts, superposition.ts, maxPower.ts, sourceTransform.ts,
│                    millman.ts, reciprocity.ts, compensation.ts, substitution.ts
├─ fundamentals/     ohm.ts, kcl.ts, kvl.ts, dividers.ts, power.ts, energy.ts
├─ verify/           checks.ts (KCL, KVL, power, residual, identities), tolerances.ts
├─ trace/            Step types, builders, LaTeX helpers
├─ diagnostics/      Diagnostic codes and messages
└─ index.ts          Public API (only these exports are used by apps)
```

## 2. Conventions (fixed across the whole codebase)

| Topic                   | Convention                                                                                                                                                                                                              |
| ----------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Units                   | SI internally (V, A, Ω, F, H, Hz, s, W). Formatting and prefixes only at the UI edge                                                                                                                                    |
| Passive sign convention | Element voltage `v = V(terminal 1) − V(terminal 2)`. Element current `i` flows into terminal 1 and out of terminal 2. Absorbed power `p = v·i`. A negative `p` means the element is supplying power                     |
| Voltage source `P`, `N` | Enforces `V(P) − V(N) = E`. The reported current flows from `P` through the source to `N`, so a source delivering power has a negative current and negative absorbed power. The UI also shows "delivered power" as `−p` |
| Current source `A`, `B` | Drives current `I` from `A` through the source to `B` (the arrow points toward `B`)                                                                                                                                     |
| Reference node          | Node `"0"`. All ground symbols are the same node                                                                                                                                                                        |
| AC amplitudes           | Stored as **peak**. The UI can display RMS. Complex power uses RMS: `S = V_rms · conj(I_rms)`, `P = Re S`, `Q = Im S`. Inductors absorb `Q > 0`, capacitors `Q < 0`                                                     |
| Phase reference         | `v(t) = V_peak · cos(ωt + φ)`, φ in degrees in the UI, radians internally                                                                                                                                               |
| Complex numbers         | `{ re, im }` objects. Real-only paths use plain numbers and are not routed through complex code                                                                                                                         |
| Determinism             | Node numbering and equation ordering are derived from sorted ids, so the same document always yields the same netlist, matrix, and trace                                                                                |

## 3. Data model

### 3.1 SchematicDocument (editor output, stored in the database)

Collections are keyed by id (not arrays). That makes edits O(1) and keeps Immer patches small.

```ts
interface SchematicDocument {
  schemaVersion: number; // starts at 1; migrations are pure functions
  id: string;
  meta: { name: string; createdAt: string; modifiedAt: string };
  settings: {
    gridSize: number;
    symbolStandard: 'ANSI' | 'IEC';
    showLabels: boolean;
    showValues: boolean;
  };
  components: Record<ComponentId, SchematicComponent>;
  junctions: Record<JunctionId, { position: Point }>;
  wires: Record<WireId, { from: Endpoint; to: Endpoint; waypoints: Point[] }>;
  netLabels: Record<NetLabelId, { name: string; position: Point; attachedTo: Endpoint }>;
  ports: Record<PortId, { name: string; positive: Endpoint; negative: Endpoint }>; // analysis ports
  annotations: Record<string, TextAnnotation>;
}

type Endpoint =
  | { kind: 'terminal'; componentId: ComponentId; terminal: string }
  | { kind: 'junction'; junctionId: JunctionId };

interface SchematicComponent {
  id: ComponentId;
  type: ComponentType; // 'resistor' | 'capacitor' | ...
  ref: string; // "R1", unique within the document
  position: Point; // grid-aligned
  rotation: 0 | 90 | 180 | 270;
  flip: { h: boolean; v: boolean };
  params: Record<string, number | string | boolean>; // values in SI, or "4.7k" strings before parsing
}
```

**Rules that make crossings safe**

- A wire connects only the two endpoints it names. Geometry is for drawing, never for connectivity.
- Two wires that cross share no endpoint, so they are not connected. This is the default behaviour, and the UI draws a hop-over or nothing, never a dot.
- To connect a wire to the middle of another wire, the editor splits the target wire into two wires at a new `junction` and attaches the new wire to that junction. The junction is drawn as a filled dot.
- Moving a junction or a terminal moves every wire endpoint attached to it. Wires follow components because they reference them by id.

### 3.2 Circuit (engine input)

```ts
interface Circuit {
  id: string;
  ground: NodeId; // always "0" after compile
  nodes: NodeId[]; // "0", "n1", "n2", ... deterministic
  elements: Element[];
  ports: { id: string; name: string; positive: NodeId; negative: NodeId }[];
  sourceMap: Record<ElementId, ComponentId>; // lets results highlight the schematic
}

interface Element {
  id: ElementId; // equals the component ref ("R1")
  type: ElementType;
  nodes: Record<string, NodeId>; // terminal name → node
  params: Record<string, number>; // SI units, validated
  control?:
    | { kind: 'voltage'; positive: NodeId; negative: NodeId } // VCVS, VCCS
    | { kind: 'current'; elementId: ElementId }; // CCVS, CCCS
}
```

Example: voltage divider (`V1 = 10 V`, `R1 = 1 kΩ`, `R2 = 2 kΩ`)

```json
{
  "ground": "0",
  "nodes": ["0", "n1", "n2"],
  "elements": [
    {
      "id": "V1",
      "type": "dc_voltage",
      "nodes": { "P": "n1", "N": "0" },
      "params": { "voltage": 10 }
    },
    {
      "id": "R1",
      "type": "resistor",
      "nodes": { "A": "n1", "B": "n2" },
      "params": { "resistance": 1000 }
    },
    {
      "id": "R2",
      "type": "resistor",
      "nodes": { "A": "n2", "B": "0" },
      "params": { "resistance": 2000 }
    }
  ],
  "ports": []
}
```

Expected result: `V(n2) = 6.6667 V`, `I(R1) = 3.3333 mA`. This circuit is test case #1 in the golden corpus.

## 4. Element catalog

Terminals are named. The designer's symbol anchors use these exact names. "Tier" refers to the engine tiers in the PRD (section 5.2).

| Type                   | Terminals                 | Parameters                                   | Engine model                                                                                                | Tier / Rel |
| ---------------------- | ------------------------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------------- | ---------- |
| `resistor`             | A, B                      | resistance, tolerance, powerRating           | conductance stamp                                                                                           | T1 / 0.1   |
| `capacitor`            | A, B                      | capacitance, initialVoltage, voltageRating   | DC: open. AC: `jωC`. Transient: trapezoidal companion                                                       | T1 / 0.2   |
| `inductor`             | A, B                      | inductance, initialCurrent, currentRating    | DC: short (0 V branch). AC: `jωL`. Transient: companion                                                     | T1 / 0.2   |
| `dc_voltage`           | P, N                      | voltage                                      | voltage branch                                                                                              | T1 / 0.1   |
| `dc_current`           | A, B                      | current                                      | current injection                                                                                           | T1 / 0.1   |
| `ac_voltage`           | P, N                      | amplitude (peak), frequency, phase, dcOffset | phasor branch / time function                                                                               | T1 / 0.2   |
| `ac_current`           | A, B                      | amplitude, frequency, phase, dcOffset        | phasor injection / time function                                                                            | T1 / 0.2   |
| `ground`               | G                         | none                                         | merges into node 0                                                                                          | T1 / 0.1   |
| `open`                 | A, B                      | none                                         | no element; marks terminals as intentionally open                                                           | T1 / 0.1   |
| `short`                | A, B                      | none                                         | 0 V branch (current is measurable, ports can use it as an ammeter)                                          | T1 / 0.1   |
| `switch`               | A, B                      | state, schedule                              | closed = 0 V branch, open = no element (exact, no Ron/Roff approximation)                                   | T1 / 0.2   |
| `vcvs`                 | P, N, CP, CN              | gain μ                                       | `V(P)−V(N) = μ(V(CP)−V(CN))`                                                                                | T1 / 0.1   |
| `vccs`                 | P, N, CP, CN              | transconductance gm                          | current `gm·(V(CP)−V(CN))` from P to N                                                                      | T1 / 0.1   |
| `ccvs`                 | P, N                      | controller (element id), transresistance r   | `V(P)−V(N) = r·i_ctrl`                                                                                      | T1 / 0.1   |
| `cccs`                 | A, B                      | controller, gain β                           | current `β·i_ctrl` from A to B                                                                              | T1 / 0.1   |
| `opamp_ideal`          | INP, INN, OUT             | none                                         | nullor: `V(INP)=V(INN)`, output current free. Output is referenced to ground; supply rails are not modelled | T1 / 0.1   |
| `amplifier_ideal`      | IN, OUT                   | gain, optional Rin, Rout                     | VCVS referenced to ground                                                                                   | T1 / 0.2   |
| `transformer_ideal`    | P1, P2, S1, S2            | turnsRatio n                                 | `v1 = n·v2`, `i2 = −n·i1`                                                                                   | T1 / 0.2   |
| `coupled_inductors`    | A1, B1, A2, B2            | L1, L2, k (\|k\| ≤ 1)                        | `M = k√(L1·L2)`; DC: two shorts                                                                             | T1 / 0.2   |
| `diode`                | A, K                      | Is, n, (Rs)                                  | Shockley, Newton-Raphson with limiting                                                                      | T2 / 0.5   |
| `zener`                | A, K                      | Vz, Rz, Is                                   | piecewise + exponential                                                                                     | T2 / 0.5   |
| `led`                  | A, K                      | colour preset, Is, n                         | Shockley with preset                                                                                        | T2 / 0.5   |
| `bjt_npn`, `bjt_pnp`   | C, B, E                   | Is, βF, βR (Ebers-Moll)                      | Ebers-Moll, then Gummel-Poon if needed                                                                      | T2 / 0.5   |
| `mosfet_n`, `mosfet_p` | D, G, S                   | Vth, Kp, λ                                   | level-1 (square law)                                                                                        | T2 / 0.5   |
| `relay`                | COILP, COILN, COM, NO, NC | coil R, L, pickup/dropout                    | coil as R+L, contacts as switch driven by coil current                                                      | T3         |

Elements marked T2 and T3 can be placed in the editor from Phase 3. Until their release the engine returns `E_UNSUPPORTED_ELEMENT` naming the element and the release that adds it.

## 5. Connectivity: compile()

`compile(doc): { circuit?: Circuit; diagnostics: Diagnostic[] }` is a pure function.

1. **Terminal registry.** For every component, create `componentId.terminal` entries from the catalog (after rotate/flip the names stay the same, only positions change).
2. **Union-find** over terminals and junctions.
3. **Wires.** `union(wire.from, wire.to)` for each wire. Nothing else creates a connection by geometry.
4. **Net labels.** All labels with the same name are unioned through their attached endpoints.
5. **Grounds.** All `ground` terminals are unioned together and become node `"0"`.
6. **Node ids.** Each remaining set becomes a node. Names `n1..nk` are assigned by sorting sets by their smallest terminal id, so numbering is stable.
7. **Elements.** Convert each component. Parse values (`"4.7k"` → 4700), range-check, drop `open` and `ground`, convert `short` to a 0 V source, resolve controller references.
8. **Ports.** Resolve endpoints to nodes.
9. **Diagnostics** (stable codes, with the ids of the schematic objects involved):

| Code                       | Severity | Condition                                                                                                                         |
| -------------------------- | -------- | --------------------------------------------------------------------------------------------------------------------------------- |
| `W_UNCONNECTED_TERMINAL`   | warning  | Terminal in a set of size 1 with no wire, and not an `open` marker                                                                |
| `W_DANGLING_NET`           | warning  | A net with one terminal only                                                                                                      |
| `W_NEAR_MISS`              | warning  | A wire end or junction lies within one grid cell of a terminal but is not connected to it                                         |
| `I_CROSSING_NOT_CONNECTED` | info     | Two wires cross geometrically without a junction (optional overlay, off by default)                                               |
| `E_INVALID_DOCUMENT`       | error    | A wire, label or port refers to something that does not exist, or a component has an unknown type (usually from an imported file) |
| `E_INVALID_VALUE`          | error    | Parameter missing, non-finite, outside range (e.g. `R ≤ 0`, `C ≤ 0`, `                                                            | k   | > 1`) |
| `E_DUPLICATE_REF`          | error    | Two components share a reference designator                                                                                       |
| `E_UNKNOWN_CONTROLLER`     | error    | A dependent source names an element that does not exist or has no accessible current                                              |
| `E_SHORTED_SOURCE`         | error    | Both terminals of a voltage source, VCVS, or op-amp output land on the same node                                                  |
| `W_SHORTED_ELEMENT`        | warning  | Both terminals of a passive element on the same node                                                                              |
| `E_NO_GROUND`              | error    | No ground and no reference node given for analysis                                                                                |
| `E_UNSUPPORTED_ELEMENT`    | error    | Element tier not yet implemented                                                                                                  |

**Compile tests (Phase 3):** crossing wires; T-junction; junction on the middle of a wire after splitting; two separate nets with the same label; ground merging; rotate/flip leaves connectivity unchanged; reordering the input keys gives an identical `Circuit`.

## 6. Structural checks (before any matrix is built)

These produce readable causes. A raw "singular matrix" message is the last resort.

| Code                 | Detected by                                                                                                                                 | Meaning                                                                                                                                                                                                  |
| -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `E_FLOATING_NETWORK` | Connected components of the element graph. Any component not containing node 0                                                              | Part of the circuit has no reference. With `allowFloatingIslands`, the engine picks a node in the island as a local reference, warns, and solves (currents are unaffected, island voltages are relative) |
| `E_NO_DC_PATH`       | Graph with capacitors and current sources removed (DC)                                                                                      | A node connects to the rest only through capacitors or current sources, so its DC voltage is undefined                                                                                                   |
| `E_VSOURCE_LOOP`     | Union-find over voltage-type branches (V sources, shorts, closed switches, DC inductors, VCVS outputs, op-amp outputs vs. other V-branches) | Voltage-source loop. Either KVL is violated (inconsistent) or the branch currents are indeterminate                                                                                                      |
| `E_ISOURCE_CUTSET`   | Node or node set whose only connections are current sources                                                                                 | Current sources into a node with no other path. KCL is violated or voltage is indeterminate                                                                                                              |
| `E_ZERO_DETERMINANT` | Pivot below threshold during LU, mapped back to the unknown (a node or a branch current)                                                    | Remaining singularity, reported with the unknown's name                                                                                                                                                  |
| `W_ILL_CONDITIONED`  | Condition estimate ≥ 1e10                                                                                                                   | Results are produced, shown as **unverified**                                                                                                                                                            |

## 7. Numerical core

**MNA unknown vector** `x = [v₁ … vₙ | i₁ … iₘ]`: node voltages (excluding ground) followed by branch currents of elements that need them (voltage sources, DC inductors, shorts, closed switches, VCVS, CCVS, op-amp outputs, ideal transformers, coupled inductors, controllers whose current is referenced).

System `A x = b`. Stamps (rows are KCL for nodes, then branch equations):

| Element                                                                          | Stamp                                                                                                                                                                |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Resistor `g = 1/R`, nodes a, b                                                   | `A[a,a]+=g; A[b,b]+=g; A[a,b]−=g; A[b,a]−=g`                                                                                                                         |
| Current source `I` from A to B                                                   | `b[A]−=I; b[B]+=I`                                                                                                                                                   |
| Voltage source `E`, branch k                                                     | `A[P,k]+=1; A[N,k]−=1; A[k,P]+=1; A[k,N]−=1; b[k]=E`                                                                                                                 |
| VCVS μ, branch k                                                                 | voltage-source stamp with `b[k]=0`, plus `A[k,CP]−=μ; A[k,CN]+=μ`                                                                                                    |
| VCCS gm                                                                          | `A[P,CP]+=gm; A[P,CN]−=gm; A[N,CP]−=gm; A[N,CN]+=gm`                                                                                                                 |
| CCVS r (controller current `i_c` has index c)                                    | voltage-source stamp plus `A[k,c]−=r`                                                                                                                                |
| CCCS β                                                                           | `A[A,c]+=β; A[B,c]−=β`                                                                                                                                               |
| Op-amp ideal, branch k                                                           | `A[OUT,k]+=1; A[k,INP]+=1; A[k,INN]−=1`                                                                                                                              |
| Ideal transformer, turns ratio `n = N1/N2`, branch k = primary current (into P1) | `A[P1,k]+=1; A[P2,k]−=1; A[S1,k]−=n; A[S2,k]+=n; A[k,P1]+=1; A[k,P2]−=1; A[k,S1]−=n; A[k,S2]+=n`. This enforces `v1 = n·v2` and `i2 = −n·i1`, so `v1·i1 + v2·i2 = 0` |
| AC: inductor `jωL`, branch k                                                     | voltage branch with `A[k,k] −= jωL`                                                                                                                                  |
| AC: capacitor                                                                    | conductance stamp with `g = jωC`                                                                                                                                     |
| AC: coupled inductors                                                            | rows `V1 − jωL1·i1 − jωM·i2 = 0`, `V2 − jωM·i1 − jωL2·i2 = 0`                                                                                                        |

If a CCVS/CCCS controller is a resistor, its current is `(V(a)−V(b))/R`, a linear expression in node voltages, so no extra unknown is added. Controllers must be an element with a linear current expression, and anything else gives `E_UNKNOWN_CONTROLLER`.

**Linear solver:** dense LU with partial pivoting on a row- and column-equilibrated matrix (scaling by powers of two so no rounding is introduced). After the solve: one step of iterative refinement, then the residual `‖Ax−b‖∞ / (‖A‖∞‖x‖∞ + ‖b‖∞)` and an estimate of the 1-norm condition number. The solver interface is `LinearSolver<T>` (`factor`, `solve`, `condEstimate`) so a sparse implementation can replace the dense one without touching callers. For fixed-step linear transient runs the matrix is factored once and reused every step.

**Transient:** trapezoidal companion models.

- Capacitor: conductance `2C/h`, history current `(2C/h)·vₙ + iₙ`.
- Inductor: branch row `v − (2L/h)·i = −(2L/h)·iₙ − vₙ`.
- After a discontinuity (switch event, source step) take one backward-Euler step to avoid trapezoidal ringing.
- Initial state: DC operating point with initial conditions applied, or the user's explicit initial values.
- Switch events change the topology, so structural checks and factorisation run again at each event.
- Verification: energy balance over the run, `E_sources = E_dissipated + ΔE_stored`, within a tolerance proportional to `h²`. Closed-form RC, RL, and RLC step responses are the accuracy reference.

**Nonlinear (T2, v0.5):** Newton-Raphson on the MNA residual, with junction voltage limiting (as in SPICE `pnjlim`), source stepping and `gmin` stepping as fallbacks, and a reported iteration count. Non-convergence returns `E_NO_CONVERGENCE` with the last iterate. It is never presented as a solution. Added `gmin` values are listed in the result when used.

## 8. Fundamental solvers

| Solver                              | Method                                                                                                                                                                                                                  | Output                     |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------- |
| Ohm's law                           | Given any two of V, I, R (or P), compute the rest                                                                                                                                                                       | Steps, unit-checked        |
| KCL / KVL                           | From a solved circuit: tabulate currents at a chosen node, or voltages around a chosen loop, and show the sum                                                                                                           | Sum with residual          |
| Series / parallel / series-parallel | Graph reduction between two nodes: merge degree-2 nodes (series) and parallel edges repeatedly, recording each reduction. If stuck (bridge), offer Y-Δ transformation steps or fall back to nodal equations, and say so | Reduction sequence, `R_eq` |
| Dividers                            | Identify the divider structure (series string with a known voltage, or parallel branches with a known current) and apply the rule                                                                                       | Formula with values        |
| Power and energy                    | `p = vi` per element, totals, `w = ∫p dt` (closed form for DC, numeric for transient)                                                                                                                                   | Table, balance check       |

Every reduction result is compared with an MNA solve of the same circuit.

## 9. Method solvers

MNA is the numerical authority. Each named method generates its own equations for display and, for the result, is **cross-checked against MNA**. A disagreement beyond tolerance is an internal error reported as `E_METHOD_MISMATCH` with both results, never silently resolved.

| Method                | How it works                                                                                                                                                                                                                                   | Limits and notes                                                 |
| --------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| Nodal                 | Select reference, write KCL at each non-reference node as `G v = i`. Dependent sources add constraint equations                                                                                                                                | Shows the matrix form                                            |
| Supernode             | When a voltage source joins two non-reference nodes, merge their KCL equations and add `v_a − v_b = E`                                                                                                                                         | Trace names the supernode                                        |
| Mesh                  | Needs a **planar drawing**. The meshes are the faces of the schematic as drawn, from a half-edge structure built from wire geometry. If wires cross (non-connecting) the drawing is not planar, and the app says so and suggests loop analysis | Each mesh gets a clockwise current; KVL per mesh                 |
| Supermesh             | A current source shared by two meshes: combine the two KVL equations around the outer loop, add `I_a − I_b = I_s`. A current source on an outer edge of one mesh fixes that mesh current                                                       |                                                                  |
| Loop                  | A fundamental cycle basis from a spanning tree (each link defines a loop). Works for non-planar circuits                                                                                                                                       |                                                                  |
| Branch current        | One unknown per branch: `n−1` KCL plus `b−n+1` KVL equations                                                                                                                                                                                   | Shown for small circuits                                         |
| Equivalent resistance | Series-parallel reduction when possible; otherwise a test source at the port. Reports both when both are available, and checks they agree                                                                                                      | Works with dependent sources only through the test-source method |

## 10. Theorem solvers

Every solver returns the same structure, matching section 5.3 of the PRD:

```ts
interface TheoremResult {
  theorem: TheoremId;
  applicability: { applicable: boolean; reasons: string[] }; // checked first
  theory: { explanationKey: string; formulaLatex: string[] };
  interpretation: Step[]; // how it applies to this circuit
  steps: Step[]; // the working
  equivalent?: Circuit; // data for the equivalent diagram
  answer: Record<string, Quantity>;
  verification: VerificationReport;
}
```

| Theorem                    | Procedure                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                | Applicability check                                                                                                                                                                                                                                                    | Verification                                                                                                                                                              |
| -------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **Thevenin**               | 1. The user picks the port (a, b), or a load element that is removed. 2. `V_th = V(a) − V(b)` with the port open. 3. `R_th`: **no dependent sources**: deactivate independent sources (V → short, I → open) and find `R_eq` at the port. **With dependent sources**: deactivate only independent sources, apply a test source and compute `R_th = V_test / I_test`. Where `I_sc` is finite, also compute `V_oc / I_sc` and compare. 4. Build `V_th` in series with `R_th`. 5. If a load is reconnected, `I_L = V_th/(R_th + R_L)`, `V_L = I_L R_L`. AC: same with phasors, giving `Z_th` | Linear and bilateral elements only (no diodes or transistors). Port nodes must be distinct. Handles `R_th = 0` (ideal voltage equivalent), `R_th → ∞` (no Thevenin form, Norton only) and negative `R_th` (reported, with a note that it comes from dependent sources) | The full circuit is solved with the load. The equivalent is solved with the same load. Compare `V_L`, `I_L`. Repeat for open, short, and two other loads                  |
| **Norton**                 | `I_n` = current through a short applied at the port. `R_n` as for `R_th`. `I_L = I_n·R_n/(R_n + R_L)`                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    | As Thevenin. `R_n → 0` has no Norton form                                                                                                                                                                                                                              | Same equivalence check, plus `V_th = I_n R_th`, `R_th = R_n`                                                                                                              |
| **Superposition**          | For each independent source k: deactivate all other independent sources, keep dependent sources, solve, then sum the partial results                                                                                                                                                                                                                                                                                                                                                                                                                                                     | Linear elements only                                                                                                                                                                                                                                                   | Sum equals the full solution for every node voltage and branch current. Trace states that **power does not superpose**, and shows `ΣP_k ≠ P`                              |
| **Maximum power transfer** | DC: `R_L = R_th`, `P_max = V_th²/(4 R_th)`. AC: `Z_L = Z_th*`, `P_max =                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                  | V_th,rms                                                                                                                                                                                                                                                               | ²/(4 Re Z_th)`, or `                                                                                                                                                      | Z_L | =   | Z_th | `when the load is restricted to be resistive. Generates`P(R_L)` | Requires `R_th > 0` (otherwise no maximum) | Evaluate `P` at `R_L(1±δ)`, both lower. Compare against power in the full circuit with the load. The result states that 50% efficiency applies to the Thevenin equivalent, not necessarily to the original circuit |
| **Source transformation**  | Pattern search: a voltage source in series with R becomes a current source `I = V/R` in parallel with R (arrow towards the source's + side), and the reverse. Applies step by step on a chosen source                                                                                                                                                                                                                                                                                                                                                                                    | The resistor must be directly in series or parallel with the source and `0 < R < ∞`. Dependent sources are allowed only if the controlling variable is outside the transformed pair                                                                                    | Solve before and after. Voltages and currents outside the transformed pair are identical. The trace notes that power in the source and R inside the pair is not preserved |
| **Millman**                | Parallel branches between two nodes, each with `E_k` in series with `R_k` (or a current source `I_k`): `V = (Σ E_k/R_k + Σ I_k) / Σ(1/R_k)`, `R_m = 1/Σ(1/R_k)`                                                                                                                                                                                                                                                                                                                                                                                                                          | All branches share the same two nodes. A branch with `R_k = 0` is a voltage source across the node pair and is handled as a special case                                                                                                                               | The result matches the MNA voltage across the node pair                                                                                                                   |
| **Reciprocity**            | Single independent source. Excitation in branch p gives response in branch q. Swap and compare the transfer ratio `V_p/I_q`                                                                                                                                                                                                                                                                                                                                                                                                                                                              | Exactly one independent source. No dependent sources, no op-amps, no nonlinear elements (these are non-reciprocal). Coupled inductors must have symmetric mutual inductance                                                                                            | Both ratios agree within tolerance                                                                                                                                        |
| **Compensation**           | A branch resistor `R` carrying `I` changes to `R + ΔR`. The change equals an added source `ΔR·I`, opposing `I`, with all independent sources zeroed. The incremental currents are found and added to the original solution                                                                                                                                                                                                                                                                                                                                                               | Linear network. `R + ΔR + R_th,branch ≠ 0`                                                                                                                                                                                                                             | The result equals a direct re-solve of the circuit with `R + ΔR`                                                                                                          |
| **Substitution**           | Replace a branch whose voltage `v_b` or current `i_b` is known with an independent source of that value. All other voltages and currents stay unchanged                                                                                                                                                                                                                                                                                                                                                                                                                                  | The substituted circuit must have a unique solution (e.g. not create a V-loop)                                                                                                                                                                                         | Re-solve and compare every other quantity                                                                                                                                 |

All theorem identities are checked numerically (`V_th = I_n·R_th`, `R_th = R_n`, `P = VI`) and listed in the verification report.

## 11. Solution trace

```ts
interface Step {
  id: string;
  kind:
    'identify' | 'transform' | 'equation' | 'solve' | 'substitute' | 'result' | 'check' | 'note';
  titleKey: string; // i18n key
  params: Record<string, Quantity | string>; // values interpolated into the text
  latex?: string[]; // built from params by LaTeX helpers
  highlight?: { elementIds?: ElementId[]; nodeIds?: NodeId[] }; // lights up the diagram
  circuit?: Circuit; // intermediate circuit to draw (e.g. load removed)
  answer?: { quantity: Quantity; relTol: number }; // used by learning mode to mark student input
  hintKey?: string;
}
type Quantity = { value: number | Complex; unit: string };
```

The UI reads steps in order. Learning mode hides everything except `titleKey`, then asks for `answer`, compares, and reveals the rest.

## 12. Verification

A result is `verified: true` only when every check passes.

| Check                  | Definition                                                                                                                                                                                                                                                                                                                               | Default tolerance                               |
| ---------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------------------- |
| KCL                    | For each node, `                                                                                                                                                                                                                                                                                                                         | Σ I_leaving                                     | ≤ τ · Σ | I_k | ` where the sum is over the node's branches                  | τ = 1e-9 (absolute floor 1e-15 A) |
| KVL                    | Element voltages are **recomputed from each element's constitutive relation** (`iR`, `L di/dt` in steady state, source value), not from node differences. These are compared with node-voltage differences, and the sum around each fundamental loop is checked. Taking differences of node voltages would make KVL true by construction | τ = 1e-9 relative to the loop's largest voltage |
| Power balance          | `                                                                                                                                                                                                                                                                                                                                        | Σ p_k                                           | ≤ τ · Σ | p_k | ` (AC: real and imaginary parts of complex power separately) | τ = 1e-9                          |
| Linear-system residual | As in section 7, after refinement                                                                                                                                                                                                                                                                                                        | ≤ 1e-12                                         |
| Condition              | `κ` below the warning limit                                                                                                                                                                                                                                                                                                              | κ < 1e10                                        |
| Method cross-check     | Result of a named method vs. MNA                                                                                                                                                                                                                                                                                                         | τ = 1e-9                                        |
| Theorem identities     | See section 10                                                                                                                                                                                                                                                                                                                           | τ = 1e-9                                        |
| Transient energy       | Energy balance over the run                                                                                                                                                                                                                                                                                                              | Proportional to `h²`, documented per run        |

Tolerances use `|error| ≤ atol + rtol·scale` with the scale taken from the quantities in the check. No test or runtime check requires exact floating-point equality.

## 13. AI explanations (kept apart from numbers)

- The numerical solver never calls an LLM. The LLM never calls the solver.
- When the optional "Explain" feature is on, the server sends the **trace only**. The instruction is: restate the steps in plain language using only the values supplied, and do not calculate.
- The response is checked before display. Every numeric literal in the text is extracted and must match, after unit normalisation and rounding to the displayed significant digits, a `Quantity` in the trace. Allowed extras are step numbers and the constants in the formulas. If any number fails the check, the explanation is discarded and the templated (non-AI) text is shown.
- The UI labels the text "AI-generated explanation. The numerical results above come from the solver."
- Free-text problem input (FR-P3) may only produce a **draft circuit and unknown** that the user confirms in a form. The solver only runs on confirmed structured input.

## 14. Public API (what apps may import)

```ts
compile(doc: SchematicDocument): CompileResult
checkStructure(circuit: Circuit, mode: 'dc' | 'ac' | 'transient'): Diagnostic[]
solveDC(circuit, opts?): DCResult
solveAC(circuit, { frequency }): ACResult
sweepAC(circuit, { start, stop, points, scale, output }): SweepResult
simulateTransient(circuit, opts): AsyncIterable<TransientChunk>
solveMethod(circuit, method: MethodId, opts): MethodResult
solveTheorem(circuit, theorem: TheoremId, opts): TheoremResult
equivalentResistance(circuit, port): EquivalentResult
verify(result): VerificationReport
parseValue(text, { unit? }): { ok: true; value } | { ok: false; error }   formatValue(n, unit, { digits? }): string
ENGINE_VERSION: string
```

## 15. Phase 3 changes to this design

Implemented in `packages/circuit-engine`; see `09-phase-3-designer.md`.

| Topic                      | Design said                                                       | As built                                                                                                                              |
| -------------------------- | ----------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Voltage-controlled sources | `control: { kind: 'voltage', positive, negative }` on the element | The control port is the terminals `CP` and `CN`, which appear in `nodes`. Only CCVS and CCCS have `control` (`kind: 'current'`)       |
| Short circuit              | Converted to a 0 V source                                         | Stays an element of type `short`, which the solver treats as a 0 V branch, so its current can be reported                             |
| Diagnostics                | Codes as listed                                                   | Adds `E_INVALID_DOCUMENT`. `Diagnostic` also carries `wireIds` and `junctionIds` so the editor can highlight them                     |
| Node numbering             | By smallest terminal id                                           | By smallest `(reference, terminal)` in natural order, so `n1` holds `R1.A` and numbering follows what the user sees                   |
| Component origin           | Not specified                                                     | Every part is centred on its origin. Voltage-controlled sources have the output on the vertical axis and the control port on the left |
| Parameters                 | "Missing parameter" is an error                                   | Required parameters must be present. Optional ones (tolerance, power rating) may be absent. Text values such as `"4.7k"` are parsed   |

## 16. Phase 4 changes to this design

Implemented in `packages/circuit-engine`; see `10-phase-4-analysis.md`.

| Topic                         | Design said                                                                 | As built                                                                                                                                                                                                                                                |
| ----------------------------- | --------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| KVL check                     | Recompute element voltages from constitutive relations and sum around loops | Node voltages make loop sums zero by construction, so a loop sum proves nothing. The check is **"constraints"**: every voltage-defined part (sources, shorts, inductors at DC, VCVS, CCVS, amplifier, op-amp inputs) has exactly the voltage it defines |
| Condition limit               | Unverified at 1e10                                                          | 1e12, measured on the **scaled** matrix. The raw MNA matrix mixes siemens with plus-or-minus one, so its raw condition number says little                                                                                                               |
| Noise floor                   | 1e-15 A absolute                                                            | The larger of 1e-15 A and 1e-12 of the largest current in the circuit. A node whose currents are all below that carries rounding noise                                                                                                                  |
| Step text                     | `titleKey` and parameters for i18n                                          | English `title` and `text` fields. A translation layer comes later                                                                                                                                                                                      |
| Theorem outcome               | One result type                                                             | `ok`, `not_applicable` (the theorem does not hold, with reasons) or `failed` (it applies but the numbers could not be found). A refused result carries no numbers                                                                                       |
| Result of an unverified solve | Show as unverified                                                          | Also carries a `W_ILL_CONDITIONED` diagnostic naming the failed checks                                                                                                                                                                                  |
| Ground KCL                    | Check every node                                                            | Ground is skipped. Its equation is redundant, and ideal op-amps and amplifiers return their output current through an unmodelled supply                                                                                                                 |
| Floating islands              | `allowFloatingIslands` option                                               | Not built. A floating network is an error                                                                                                                                                                                                               |
| Coupled inductors at DC       | Two shorts                                                                  | As designed. The ideal transformer is **not** solved at DC (a transformer does not pass DC) and reports `E_UNSUPPORTED_ELEMENT`                                                                                                                         |

## 17. Phase 5 changes to this design

Implemented in `packages/circuit-engine`; see `11-phase-5-ac-transient.md`.

| Topic                | Design said                                | As built                                                                                                                                                                                                         |
| -------------------- | ------------------------------------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Complex solver       | A complex LU                               | The complex system is solved as a real system of twice the size, through the verified real LU. Same solution and condition number, no new factorisation code                                                     |
| MNA for AC           | Separate AC assembler                      | One assembler with complex coefficients and a `ReactivePolicy`, shared by AC and transient. Every capacitor has a branch current unknown                                                                         |
| Phasors              | Not fixed                                  | **Peak** values; rms is peak ÷ √2                                                                                                                                                                                |
| Mixed frequencies    | Not specified                              | New error `E_MIXED_FREQUENCY`. Sources at another frequency are never silently dropped                                                                                                                           |
| Power factor         | P / \|S\|                                  | \|P\| / \|S\|. Whether a part absorbs or delivers is the sign of P                                                                                                                                               |
| Frequency sweep      | `scale` option, `output`                   | `spacing` (`log` or `linear`), `input` source and `output` (node voltage or element current). Peak is refined; −3 dB frequencies are found by bisection on the solved circuit; every frequency is fully verified |
| Transient integrator | Trapezoidal with backward Euler first step | Trapezoidal throughout, started from the consistent state at t = 0+ (a first backward Euler step left a larger error). A backward Euler step of h/10⁶ is used only when that state is not unique                 |
| Transient checks     | Energy balance with an O(h²) tolerance     | The energy identity of the trapezoidal rule is exact, so it is checked to 1e-9. Integration error is a separate check from a run at twice the step, with a 0.1% limit                                            |
| Ideal transformer    | Planned for release 0.2                    | Solved in AC and transient. Not solved at DC                                                                                                                                                                     |
| Step limits          | 200,000                                    | 200,000 in the engine, with bounds on steps × unknowns and steps × unknowns². The API default is 20,000                                                                                                          |

## 18. Phase 6 additions to the engine

See `12-phase-6-learning.md`.

| Topic             | As built                                                                                                                                                                                           |
| ----------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Circuit templates | `templates/`: eight known circuits with named values. Each unknown carries the method that suits it, why, and the textbook formula for it                                                          |
| `solveProblem`    | The Problem Solver pipeline. Verified only when the whole-circuit solution, the method, and the textbook formula agree. Differences below 1e-12 of the largest quantity of that unit count as zero |
| `markAnswer`      | Reads an answer with or without its unit, compares within 1% (or the given tolerance), and hints at a wrong sign or a slipped prefix. A hint never contains the expected value                     |
| Practice          | `generateProblem` and `markPractice`: a problem is a template, an unknown and a seed. The answer is found by solving, not stored                                                                   |
| Thevenin identity | Vth = In × Rth now treats differences below 1e-12 of the largest circuit voltage as rounding. An exactly balanced bridge used to fail this check                                                   |
