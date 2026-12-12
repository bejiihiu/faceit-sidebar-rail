/**
 * The one integer clamp for the whole extension. Settings coercion, the popup
 * number field and the rail engine all funnel through here so the hide-delay
 * range can never drift between copies. Persisted values still pass through
 * `coerceSettings` as the final gate - this helper is just the shared math.
 *
 * Numbers and numeric strings are accepted and rounded; anything else (or a
 * non-finite result) falls back. The fallback differs per caller on purpose:
 * settings fall back to the default delay, the rail engine to the minimum.
 */
export function clampInt(
  value: unknown,
  range: { min: number; max: number },
  fallback: number,
): number {
  let parsed: number;
  if (typeof value === "number") parsed = value;
  else if (typeof value === "string" && value.trim() !== "")
    parsed = Number(value);
  else return fallback;

  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(range.max, Math.max(range.min, Math.round(parsed)));
}
