/**
 * Stable canonical serialization + deterministic FNV-1a 32-bit hashing for golden transcripts,
 * world state and generator specs (C8 §5/§6). Output does not depend on object key insertion order.
 */
export function canonicalStringify(value: unknown): string {
  return encodeValue(value, new Set<object>());
}

function encodeValue(value: unknown, seen: Set<object>): string {
  if (value === null) return "null";
  const kind = typeof value;
  if (kind === "boolean") return value ? "true" : "false";
  if (kind === "number") {
    const num = value as number;
    if (Number.isNaN(num)) return '"NaN"';
    if (num === Number.POSITIVE_INFINITY) return '"Infinity"';
    if (num === Number.NEGATIVE_INFINITY) return '"-Infinity"';
    if (Object.is(num, -0)) return "0";
    return JSON.stringify(num);
  }
  if (kind === "string") return JSON.stringify(value as string);
  if (kind === "bigint") return JSON.stringify((value as bigint).toString());
  if (kind === "undefined" || kind === "function" || kind === "symbol") return "null";
  const obj = value as object;
  if (seen.has(obj)) throw new Error("canonicalStringify: circular structure");
  seen.add(obj);
  try {
    if (Array.isArray(obj)) {
      const parts = obj.map((item) => encodeValue(item, seen));
      return `[${parts.join(",")}]`;
    }
    const record = obj as Record<string, unknown>;
    const keys = Object.keys(record).sort();
    const parts: string[] = [];
    for (const key of keys) {
      const v = record[key];
      if (v === undefined || typeof v === "function" || typeof v === "symbol") continue;
      parts.push(`${JSON.stringify(key)}:${encodeValue(v, seen)}`);
    }
    return `{${parts.join(",")}}`;
  } finally {
    seen.delete(obj);
  }
}

/** FNV-1a 32-bit hash of a string (unsigned). */
export function fnv1a32(text: string): number {
  let hash = 2_166_136_261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16_777_619) >>> 0;
  }
  return hash >>> 0;
}

/** 8-character lowercase hex FNV-1a hash of a string. */
export function hashText(text: string): string {
  return fnv1a32(text).toString(16).padStart(8, "0");
}

/** 8-character lowercase hex golden hash of any JSON-like value. */
export function hashValue(value: unknown): string {
  return hashText(canonicalStringify(value));
}
