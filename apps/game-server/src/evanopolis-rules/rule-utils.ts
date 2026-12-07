/*
 * Small shared rule utilities.
 * Holds rounding and invariant helpers used across rule modules.
 */

export function assertDefined<T>(value: T | null | undefined, label: string): asserts value is T {
  if (value === null || value === undefined) {
    throw new Error(`Missing ${label}`);
  }
}

export function roundTenths(value: number): number {
  return Math.round(value * 10) / 10;
}
