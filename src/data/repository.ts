import { collection, doc, onSnapshot, runTransaction } from 'firebase/firestore'
import { db } from './firebase'
import { demoWorkspace, freshWorkspace, normalizeShift, type Workspace, type WorkShift } from './model'
import { prepareShiftWrites, writeCloudShifts } from './shift-writes'
import { applyShiftUpdates } from './shift-updates'

type Setting = Exclude<keyof Workspace, 'shifts'>
const demoKey = 'shuon.demo.workspace.v1'
const changed = () => new Event('shuon-demo-update')
const committedShifts = new EventTarget()
type ShiftCommit = CustomEvent<{ uid: string; written: WorkShift[]; deleted: string[] }>
const conflict = () => new Error('הנתונים השתנו בחלון אחר. יש לפתוח מחדש ולנסות שוב.')
const local = (): Workspace => {
  const stored = localStorage.getItem(demoKey)
  if (stored) return JSON.parse(stored)
  return demoWorkspace()
}
async function localWrite(change: (data: Workspace) => void) {
  const write = () => {
    const data = local()
    change(data)
    localStorage.setItem(demoKey, JSON.stringify(data))
    window.dispatchEvent(changed())
  }
  if (navigator.locks) {
    await navigator.locks.request(demoKey, write)
    return
  }
  // Older browsers serialize read/write IndexedDB transactions on the same store.
  // localStorage stays the demo data source so existing records survive the fallback.
  await new Promise<void>((resolve, reject) => {
    const open = indexedDB.open('shuon-demo-lock', 1)
    open.onupgradeneeded = () => open.result.createObjectStore('writers')
    open.onerror = () => reject(open.error)
    open.onsuccess = () => {
      const db = open.result
      const tx = db.transaction('writers', 'readwrite')
      let failure: unknown
      tx.objectStore('writers').get(demoKey).onsuccess = () => {
        try {
          write()
        } catch (error) {
          failure = error
          tx.abort()
        }
      }
      tx.oncomplete = () => {
        db.close()
        resolve()
      }
      tx.onabort = () => {
        db.close()
        reject(failure ?? tx.error)
      }
    }
  })
}

export function subscribeWorkspace(
  uid: string | undefined,
  next: (w: Workspace) => void,
  fail: (e: Error) => void,
) {
  if (!uid) {
    const read = () => {
      try {
        const data = local()
        next({ ...data, shifts: data.shifts.map(normalizeShift) })
      } catch (err) {
        fail(err as Error)
      }
    }
    read()
    window.addEventListener('storage', read)
    window.addEventListener('shuon-demo-update', read)
    return () => {
      window.removeEventListener('storage', read)
      window.removeEventListener('shuon-demo-update', read)
    }
  }
  const base = freshWorkspace()
  let current = { ...base }
  const ready = new Set<string>()
  const emit = (key: string) => {
    ready.add(key)
    if (ready.size === 2) next({ ...current })
  }
  const apply = (written: WorkShift[], deleted: string[]) => {
    current = { ...current, shifts: applyShiftUpdates(current.shifts, written, deleted) }
    emit('shifts')
  }
  const onCommit = (event: Event) => {
    const commit = (event as ShiftCommit).detail
    if (commit.uid === uid) apply(commit.written, commit.deleted)
  }
  committedShifts.addEventListener('commit', onCommit)
  const settingKeys: Setting[] = ['profile', 'payroll', 'adjustments', 'templates']
  // Subscribe to permitted documents individually so private server paths are never queried.
  const seen = new Set<string>()
  const watches = settingKeys.map((key) =>
    onSnapshot(
      doc(db, 'users', uid, 'settings', key),
      (snap) => {
        current = { ...current, [key]: snap.exists() ? snap.data().value : base[key] }
        seen.add(key)
        if (seen.size === settingKeys.length) emit('settings')
      },
      fail,
    ),
  )
  watches.push(
    onSnapshot(
      collection(db, 'users', uid, 'shifts'),
      (snap) => {
        // Keep confirmed writes visible while the listener catches up.
        const written: WorkShift[] = []
        const deleted: string[] = []
        for (const { type, doc } of snap.docChanges()) {
          if (type === 'removed') deleted.push(doc.id)
          else written.push(normalizeShift(doc.data() as WorkShift))
        }
        apply(written, deleted)
      },
      fail,
    ),
  )
  return () => {
    committedShifts.removeEventListener('commit', onCommit)
    watches.forEach((stop) => stop())
  }
}
const same = (a: unknown, b: unknown): boolean => {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  const first = a as Record<string, unknown>,
    second = b as Record<string, unknown>
  return (
    Object.keys(first).length === Object.keys(second).length &&
    Object.keys(first).every((k) => same(first[k], second[k]))
  )
}
export async function writeSetting<K extends Setting>(
  uid: string | undefined,
  key: K,
  value: Workspace[K],
  previous: Workspace[K],
) {
  if (!uid)
    return localWrite((data) => {
      if (!same(data[key], previous)) throw conflict()
      data[key] = value
    })
  const reference = doc(db, 'users', uid, 'settings', key)
  await runTransaction(db, async (tx) => {
    const old = await tx.get(reference)
    const current = old.exists() ? old.data().value : freshWorkspace()[key]
    if (!same(current, previous)) throw conflict()
    tx.set(reference, { value })
  })
}

type PayProfile = Pick<Workspace, 'profile' | 'payroll'>

export async function writeQuestionnaire(uid: string | undefined, next: PayProfile, previous: PayProfile) {
  const validate = (current: PayProfile) => {
    if (!same(current.profile, previous.profile) || !same(current.payroll, previous.payroll)) throw conflict()
  }
  if (!uid)
    return localWrite((data) => {
      validate(data)
      Object.assign(data, next)
    })
  const profile = doc(db, 'users', uid, 'settings', 'profile')
  const payroll = doc(db, 'users', uid, 'settings', 'payroll')
  await runTransaction(db, async (tx) => {
    const [savedProfile, savedPayroll] = await Promise.all([tx.get(profile), tx.get(payroll)])
    const defaults = freshWorkspace()
    validate({
      profile: savedProfile.exists() ? savedProfile.data().value : defaults.profile,
      payroll: savedPayroll.exists() ? savedPayroll.data().value : defaults.payroll,
    })
    tx.set(profile, { value: next.profile })
    tx.set(payroll, { value: next.payroll })
  })
}

export async function writeShifts(
  uid: string | undefined,
  rows: WorkShift[],
  deleted: string[],
  previous: WorkShift[],
) {
  if (uid) {
    const written = await writeCloudShifts(db, uid, rows, deleted, previous)
    committedShifts.dispatchEvent(new CustomEvent('commit', { detail: { uid, written, deleted } }))
    window.dispatchEvent(new CustomEvent('shuon-shifts-written', { detail: uid }))
    return
  }
  const change = prepareShiftWrites(rows, deleted, previous)
  return localWrite((data) => {
    change.validate(data.shifts)
    data.shifts = [...data.shifts.filter((s) => !change.ids.has(s.id)), ...change.writes]
  })
}
