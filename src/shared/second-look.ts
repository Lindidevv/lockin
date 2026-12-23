import { z } from 'zod';

/** One correction: where it goes ("parts.1.body"), what it becomes, and why, for the student to read. */
export const FixSchema = z.object({
  at: z.string().max(80).regex(/^[A-Za-z]+(\.[A-Za-z0-9]+)*$/),
  to: z.union([z.string().max(6000), z.number()]),
  why: z.string().trim().min(3).max(400),
});
export type Fix = z.infer<typeof FixSchema>;

/** Kept with what was checked, so the student can see what changed, and what Claude doubted but could not correct by itself. */
export const CheckedSchema = z.object({ at: z.number(), changes: z.array(z.string()).default([]), doubts: z.array(z.string()).default([]) });
export type Checked = z.infer<typeof CheckedSchema>;

/** The check that runs while something is being made. "ran" is false when it could not, and then nobody may call it checked. */
export const ProofedSchema = CheckedSchema.extend({ ran: z.boolean() });
export type Proofed = z.infer<typeof ProofedSchema>;

/** Names that hold a lesson together. Changing one would break it, or the links to its note. */
const FIXED = new Set(['id', 'from', 'to', 'node', 'cites', 'role', 'machine', 'layout', 'start', 'videoId', 'second', '__proto__', 'constructor', 'prototype']);

/** A copy with the corrections in it. Only text and numbers that are already there can change, never the shape. Null when one does not fit. */
export function applyFixes<T extends object>(body: T, fixes: Fix[]): T | null {
  const copy = structuredClone(body);
  for (const { at, to } of fixes) {
    const keys = at.split('.');
    if (at === 'title' || keys.some((k) => FIXED.has(k))) return null;
    let inside: unknown = copy;
    for (const k of keys.slice(0, -1)) inside = inside && typeof inside === 'object' && Object.hasOwn(inside, k) ? (inside as Record<string, unknown>)[k] : undefined;
    const last = keys[keys.length - 1];
    if (!inside || typeof inside !== 'object' || !Object.hasOwn(inside, last)) return null;
    const holder = inside as Record<string, unknown>;
    const value = typeof holder[last] === 'number' && typeof to === 'string' && to.trim() !== '' ? Number(to) : to;
    if (typeof holder[last] !== typeof value || Number.isNaN(value)) return null;
    holder[last] = value;
  }
  return copy;
}

/** Every correction that fits. One that would break it is left out, and does not take the others with it. */
export function applyWhatFits<T extends object>(body: T, fixes: Fix[], valid: (next: T) => T | null) {
  const tried = (on: T, some: Fix[]) => {
    const next = applyFixes(on, some);
    return next && valid(next);
  };
  const all = tried(body, fixes);
  if (all) return { body: all, changes: fixes.map((f) => f.why), doubts: [] as string[] };
  let now = body;
  const changes: string[] = [];
  const doubts: string[] = [];
  for (const fix of fixes) {
    const next = tried(now, [fix]);
    if (next) now = next;
    (next ? changes : doubts).push(fix.why);
  }
  return { body: now, changes, doubts };
}
