// rules.mjs is generators/shared/flow/rules.mjs, byte for byte: the services judge a condition the same way
// (tools/neudela-flow-check.mjs compares both files and runs the shared cases).
import type { Take, When } from './types';

export interface Scope { data: Record<string, unknown>; zone: string }
export interface PathStep { key: string; index?: number; name?: string; value?: string }

export function isEmpty(v: unknown): boolean;
/** a.b, list[], list[0], list[key=value]; null: this is no path. */
export function parsePath(text: string): PathStep[] | null;
/** Every value at a path that is there, lists taken apart. */
export function resolve(data: unknown, path: string): any[];
/** What is at a path, as it is. */
export function read(data: unknown, path: string): any;
export const OPERATORS: string[];
export const TAKES: Take[];
/** true, false, or null: it cannot be told. */
export function holds(condition: When, scope: Scope): boolean | null;
/** undefined = nothing, null = it cannot be told. */
export function valueOf(expression: unknown, scope: Scope): any;
