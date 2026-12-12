import type { WorkShift } from './model'

export function applyShiftUpdates(current: WorkShift[], written: WorkShift[], deleted: string[]) {
  const byId = new Map(current.map((shift) => [shift.id, shift]))
  for (const id of deleted) byId.delete(id)
  for (const shift of written) {
    const existing = byId.get(shift.id)
    // The collection listener may still be delivering a pre-commit revision.
    if (existing && Date.parse(existing.updatedAt) > Date.parse(shift.updatedAt)) continue
    byId.set(shift.id, shift)
  }
  return [...byId.values()]
}
