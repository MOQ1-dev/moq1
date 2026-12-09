// A small JSON Schema checker for the subset brand.schema.json uses, so the app validates a brand
// file against the very file the docs and the Python test use (no second copy of the rules, no
// runtime dependency). Supported keywords: type, properties, required, additionalProperties
// (boolean), enum, pattern, minLength, maxLength, minimum, maximum, items, minItems, maxItems,
// uniqueItems and local "#/..." $ref. Anything else (title, description, $id) is ignored.

export interface Schema {
  type?: string;
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean;
  enum?: unknown[];
  pattern?: string;
  minLength?: number;
  maxLength?: number;
  minimum?: number;
  maximum?: number;
  items?: Schema;
  minItems?: number;
  maxItems?: number;
  uniqueItems?: boolean;
  $ref?: string;
  [key: string]: unknown;
}

function typeOf(v: unknown): string {
  if (v === null) return "null";
  if (Array.isArray(v)) return "array";
  return typeof v;
}

function matchesType(type: string, v: unknown): boolean {
  if (type === "integer") return typeof v === "number" && Number.isInteger(v);
  if (type === "number") return typeof v === "number" && Number.isFinite(v);
  return typeOf(v) === type;
}

function resolve(root: Schema, ref: string): Schema | undefined {
  if (!ref.startsWith("#/")) return undefined;
  let node: unknown = root;
  for (const part of ref.slice(2).split("/")) {
    if (typeof node !== "object" || node === null) return undefined;
    node = (node as Record<string, unknown>)[part];
  }
  return node as Schema | undefined;
}

/** Every problem found, as "path: message" (path "$" is the whole file). Empty means valid. */
export function validateAgainst(root: Schema, value: unknown): string[] {
  const problems: string[] = [];

  function walk(schema: Schema, v: unknown, path: string): void {
    if (schema.$ref) {
      const target = resolve(root, schema.$ref);
      if (target) walk(target, v, path);
      return;
    }
    if (schema.type && !matchesType(schema.type, v)) {
      problems.push(`${path}: must be ${schema.type === "object" ? "an object" : `a ${schema.type}`} (found ${typeOf(v)})`);
      return;
    }
    if (schema.enum && !schema.enum.some((e) => e === v)) {
      problems.push(`${path}: must be one of ${schema.enum.map((e) => JSON.stringify(e)).join(", ")}`);
    }
    if (typeof v === "string") {
      if (schema.minLength !== undefined && v.length < schema.minLength) problems.push(`${path}: must not be empty or shorter than ${schema.minLength}`);
      if (schema.maxLength !== undefined && v.length > schema.maxLength) problems.push(`${path}: must be at most ${schema.maxLength} characters`);
      if (schema.pattern && !new RegExp(schema.pattern).test(v)) problems.push(`${path}: "${v.length > 40 ? `${v.slice(0, 40)}...` : v}" is not an accepted value`);
    }
    if (typeof v === "number") {
      if (schema.minimum !== undefined && v < schema.minimum) problems.push(`${path}: must be at least ${schema.minimum}`);
      if (schema.maximum !== undefined && v > schema.maximum) problems.push(`${path}: must be at most ${schema.maximum}`);
    }
    if (Array.isArray(v)) {
      if (schema.minItems !== undefined && v.length < schema.minItems) problems.push(`${path}: needs at least ${schema.minItems} item(s)`);
      if (schema.maxItems !== undefined && v.length > schema.maxItems) problems.push(`${path}: allows at most ${schema.maxItems} item(s)`);
      if (schema.uniqueItems && new Set(v.map((x) => JSON.stringify(x))).size !== v.length) problems.push(`${path}: items must be unique`);
      const items = schema.items;
      if (items) v.forEach((item, i) => walk(items, item, `${path}[${i}]`));
    }
    if (typeOf(v) === "object") {
      const o = v as Record<string, unknown>;
      for (const key of schema.required ?? []) {
        if (!Object.hasOwn(o, key)) problems.push(`${join(path, key)}: is required`);
      }
      const known = schema.properties ?? {};
      for (const [key, child] of Object.entries(o)) {
        const sub = Object.hasOwn(known, key) ? known[key] : undefined;
        if (sub) walk(sub, child, join(path, key));
        else if (schema.additionalProperties === false) problems.push(`${join(path, key)}: is not a known field`);
      }
    }
  }

  walk(root, value, "$");
  return problems;
}

function join(path: string, key: string): string {
  return path === "$" ? key : `${path}.${key}`;
}
