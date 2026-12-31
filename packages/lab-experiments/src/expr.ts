/**
 * A small expression language for the values of an experiment (docs/virtual-lab/05 section 6): numbers, names,
 * `+ - * / ^`, brackets, a minus sign, and calls such as `v('R1.A','R1.B')`. It has a hand-written parser and an
 * evaluator that looks names up in what it is given. It never calls `eval` or `Function`, which the app's content
 * security policy forbids as well, and an expression cannot reach anything but the names it is handed.
 */

export type Node =
  | { kind: 'number'; value: number }
  | { kind: 'string'; value: string }
  | { kind: 'name'; name: string }
  | { kind: 'call'; name: string; args: Node[] }
  | { kind: 'neg'; operand: Node }
  | { kind: 'binary'; op: '+' | '-' | '*' | '/' | '^'; left: Node; right: Node };

export class ExprError extends Error {}

export const MAX_EXPRESSION_LENGTH = 400;
const MAX_DEPTH = 40;

type Token =
  | { t: 'number'; value: number }
  | { t: 'string'; value: string }
  | { t: 'name'; value: string }
  | { t: 'op'; value: string };

function tokenise(text: string): Token[] {
  if (text.length > MAX_EXPRESSION_LENGTH) throw new ExprError('The expression is too long.');
  const out: Token[] = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i]!;
    if (/\s/.test(c)) {
      i += 1;
    } else if (/[0-9.]/.test(c)) {
      const m = /^(?:\d+\.?\d*|\.\d+)(?:[eE][+-]?\d+)?/.exec(text.slice(i));
      if (m === null) throw new ExprError(`A number is wrong at position ${i + 1}.`);
      out.push({ t: 'number', value: Number(m[0]) });
      i += m[0].length;
    } else if (/[A-Za-z_]/.test(c)) {
      const m = /^[A-Za-z_][A-Za-z0-9_]*/.exec(text.slice(i))!;
      out.push({ t: 'name', value: m[0] });
      i += m[0].length;
    } else if (c === "'") {
      const end = text.indexOf("'", i + 1);
      if (end === -1) throw new ExprError('A quotation mark is not closed.');
      out.push({ t: 'string', value: text.slice(i + 1, end) });
      i = end + 1;
    } else if ('+-*/^(),'.includes(c)) {
      out.push({ t: 'op', value: c });
      i += 1;
    } else {
      throw new ExprError(`The character ${c} is not allowed.`);
    }
  }
  return out;
}

export function parse(text: string): Node {
  const tokens = tokenise(text);
  let at = 0;
  const peek = (): Token | undefined => tokens[at];
  const isOp = (value: string): boolean => {
    const token = peek();
    return token?.t === 'op' && token.value === value;
  };
  const expectOp = (value: string): void => {
    if (!isOp(value)) throw new ExprError(`Expected ${value}.`);
    at += 1;
  };

  const expression = (depth: number): Node => {
    if (depth > MAX_DEPTH) throw new ExprError('The expression is nested too deeply.');
    let left = term(depth);
    while (isOp('+') || isOp('-')) {
      const op = (peek() as { value: '+' | '-' }).value;
      at += 1;
      left = { kind: 'binary', op, left, right: term(depth) };
    }
    return left;
  };
  const term = (depth: number): Node => {
    let left = unary(depth);
    while (isOp('*') || isOp('/')) {
      const op = (peek() as { value: '*' | '/' }).value;
      at += 1;
      left = { kind: 'binary', op, left, right: unary(depth) };
    }
    return left;
  };
  const unary = (depth: number): Node => {
    if (isOp('-')) {
      at += 1;
      return { kind: 'neg', operand: unary(depth + 1) };
    }
    const base = atom(depth);
    if (isOp('^')) {
      at += 1;
      return { kind: 'binary', op: '^', left: base, right: unary(depth + 1) };
    }
    return base;
  };
  const atom = (depth: number): Node => {
    const token = peek();
    if (token === undefined) throw new ExprError('The expression ends too soon.');
    at += 1;
    if (token.t === 'number') return { kind: 'number', value: token.value };
    if (token.t === 'string') return { kind: 'string', value: token.value };
    if (token.t === 'name') {
      if (!isOp('(')) return { kind: 'name', name: token.value };
      at += 1;
      const args: Node[] = [];
      if (!isOp(')')) {
        args.push(expression(depth + 1));
        while (isOp(',')) {
          at += 1;
          args.push(expression(depth + 1));
        }
      }
      expectOp(')');
      return { kind: 'call', name: token.value, args };
    }
    if (token.value === '(') {
      const inner = expression(depth + 1);
      expectOp(')');
      return inner;
    }
    throw new ExprError(`Unexpected ${token.value}.`);
  };

  const node = expression(0);
  if (at < tokens.length)
    throw new ExprError('There is something after the end of the expression.');
  return node;
}

export type Fn = (...args: (number | string)[]) => number | string;

export interface Env {
  vars: Readonly<Record<string, number>>;
  fns: Readonly<Record<string, Fn>>;
}

/** Thrown when a name that is not given a value yet (a reading not taken) is needed. */
export class MissingValue extends ExprError {}

export function evaluate(node: Node, env: Env): number {
  const value = evalValue(node, env);
  if (typeof value !== 'number') throw new ExprError('The result is a word, not a number.');
  return value;
}

function evalValue(node: Node, env: Env): number | string {
  switch (node.kind) {
    case 'number':
    case 'string':
      return node.value;
    case 'name': {
      const v = env.vars[node.name];
      if (v === undefined) throw new MissingValue(`${node.name} has no value.`);
      return v;
    }
    case 'neg':
      return -num(evalValue(node.operand, env));
    case 'call': {
      const fn = Object.hasOwn(env.fns, node.name) ? env.fns[node.name] : undefined;
      if (fn === undefined) throw new ExprError(`${node.name} is not a function here.`);
      return fn(...node.args.map((a) => evalValue(a, env)));
    }
    case 'binary': {
      const a = num(evalValue(node.left, env));
      const b = num(evalValue(node.right, env));
      switch (node.op) {
        case '+':
          return a + b;
        case '-':
          return a - b;
        case '*':
          return a * b;
        case '/':
          return a / b;
        case '^':
          return a ** b;
      }
    }
  }
}

function num(value: number | string): number {
  if (typeof value !== 'number') throw new ExprError('A word cannot be used in a sum.');
  return value;
}

/** The names an expression uses, so that a test can check that they all exist. */
export function namesIn(node: Node): { vars: string[]; calls: string[] } {
  const vars = new Set<string>();
  const calls = new Set<string>();
  const walk = (n: Node): void => {
    switch (n.kind) {
      case 'name':
        vars.add(n.name);
        break;
      case 'call':
        calls.add(n.name);
        n.args.forEach(walk);
        break;
      case 'neg':
        walk(n.operand);
        break;
      case 'binary':
        walk(n.left);
        walk(n.right);
        break;
      default:
        break;
    }
  };
  walk(node);
  return { vars: [...vars], calls: [...calls] };
}

/** The strings in the arguments of calls, in order: the names of terminals and parts that a test can check. */
export function stringsIn(node: Node): string[] {
  const out: string[] = [];
  const walk = (n: Node): void => {
    if (n.kind === 'string') out.push(n.value);
    else if (n.kind === 'call') n.args.forEach(walk);
    else if (n.kind === 'neg') walk(n.operand);
    else if (n.kind === 'binary') {
      walk(n.left);
      walk(n.right);
    }
  };
  walk(node);
  return out;
}
