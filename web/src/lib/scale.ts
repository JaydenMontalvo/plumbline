const STEPS = [1, 2, 5, 10, 20, 25, 50, 100]

export interface SymmetricScale {
  /** Half-width of the domain. The domain is [-half, half]. */
  half: number
  ticks: number[]
}

/**
 * A zero-centred axis that covers `extent` with headroom, with ticks on round
 * values. All values are in the unit being plotted (percentage points here).
 */
export function symmetricScale(extent: number, maxTicks = 9): SymmetricScale {
  const reach = Math.max(extent, 1) * 1.15
  const step = STEPS.find((s) => 2 * Math.ceil(reach / s) + 1 <= maxTicks) ?? 100
  const count = Math.max(1, Math.ceil(reach / step))
  const half = count * step
  const ticks: number[] = []
  for (let i = -count; i <= count; i++) ticks.push(i * step)
  return { half, ticks }
}
