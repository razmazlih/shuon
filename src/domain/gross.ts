import { addDays, dateMs, HOUR_MS, instantMs, localDate, localToInstant, weekday } from './time'
import { automaticHolidayWindow, holidayTimeMode, israelHolidayName } from './holidays'

export { holidayTimeMode, israelHolidayName } from './holidays'

export interface Window {
  start: string
  end: string
}
export interface Shift extends Window {
  id: string
  note?: string
  holiday?: boolean
  /** Optional shared anchor for pieces of an overnight split shift. */
  workDate?: string
}

export interface PaySettings {
  hourlyRate: number
  workDays: 5 | 6
  shortDay?: number
  restDay: number
  restStart: string
  restEnd: string
  restStartDay?: number
  /** Total percent of base pay for the weekly rest window. Absent preserves 150%. */
  weeklyRestPercent?: number
  nightPremiumAmount?: number
  nightPremiumPercent?: number
  rateHistory?: { from: string; rate: number }[]
  holidays?: string[]
  holidayCalendar?: 'israel-jewish' | 'manual'
  holidayTimeMode?: 'automatic' | 'fixed'
  holidayStart?: string
  holidayEnd?: string
  holidayEveHours?: 7 | 8
  /** Exact intervals replace the configured holiday hours for the holiday ending on that date. */
  holidayWindows?: Window[]
}

export type BandKind = 'regular' | 'overtime125' | 'overtime150' | 'rest150' | 'rest175' | 'rest200' | 'weeklyRest' | 'weeklyRestOvertimeFirst' | 'weeklyRestOvertimeLater'
export interface PayBand {
  kind: BandKind
  percent?: number
  hours: number
  amount: number
}
interface Totals {
  gross: number
  hours: number
  overtimeHours: number
  regularHours: number
  restHours: number
  pensionable: number
  bands: PayBand[]
}
export interface ShiftPay extends Totals {
  id: string
}
export interface GrossResult extends Totals {
  shifts: ShiftPay[]
}

export const grossCoverage = {
  version: 'IL-private-hourly-2026.11',
  verifiedOn: '2026-11-26',
  weekly42EffectiveFrom: '2018-04-01',
  scope: 'אומדן לעובד שעתי בגיר במגזר הפרטי בהסדר הכללי. כל חישוב מתייחס למעסיק אחד.',
  thresholds:
    'יום רגיל: 8 שעות בשבוע של חמישה או שישה ימים. ערב המנוחה, ערב חג ועבודת לילה: 7 שעות כברירת מחדל. בשני הפרופילים 42 שעות רגילות בשבוע.',
  week: 'שבוע החישוב מתחיל ביום ראשון. משמרת רצופה שומרת על מדרגת השעות היומית בחצות. דקות המשמרת משויכות לחודש ולשבוע לפי מועד העבודה בפועל.',
  premium:
    'תוספת לילה מוגדרת בסכום לשעה או כאחוז משכר הבסיס לכל שעות המשמרת שסווגה כלילה, ונכללת בבסיס לחישוב הגמולים באותה משמרת.',
  rest: 'זמני חג מחושבים לפי ירושלים כברירת מחדל. אפשר להגדיר שעות לפי מקום העבודה. חפיפה בין חג למנוחה מזכה פעם אחת בתוספת.',
  limitations:
    'החישוב כולל משמרות שהוזנו. השלמת שכר בערב חג לפי הסכם, דמי חג בגין היעדרות או עבודה מכורח, חופשה, מחלה, שעות גמישות, הסדרים ענפיים, שעות גלובליות ומנוחת פיצוי טעונים בדיקה נפרדת. שבוע שחסרים בו ימי עבודה או היעדרות בתשלום עשוי לתת אומדן חלקי.',
  pension:
    'בסיס הפנסיה המשוער כולל שכר יסוד לשעות רגילות, לרבות שעות רגילות במנוחה, ומוציא שעות נוספות ותוספות. יש להתאים להסכם ולתלוש.',
  sources: [
    'https://www.gov.il/BlobFolder/dynamiccollectorresultitem/extention-order-short-week-2018/he/extention-order-short-week-2018.pdf',
    'https://www.gov.il/BlobFolder/policy/directive-regarding-non-payment-of-minimum-wage-for-overtime-hours/he/procedures_non-payment-overtime-hours.pdf',
    'https://www.gov.il/he/pages/working-at-night',
    'https://www.gov.il/he/pages/weekends-and-holidays?chapterindex=1',
    'https://www.gov.il/he/pages/collective-labor-agreement-and-extension-orders',
  ],
} as const

const H = HOUR_MS

interface Span {
  start: number
  end: number
}
interface Piece extends Span {
  date: string
  workDate: string
  shiftId: string
  rest: boolean
  weeklyRest: boolean
  holiday: boolean
  night: boolean
}
function readSpan(window: Window): Span {
  const start = instantMs(window.start),
    end = instantMs(window.end)
  if (end <= start) throw new Error('שעת הסיום חייבת להיות אחרי שעת ההתחלה')
  return { start, end }
}

function validClock(time: string, allowMidnight = false): boolean {
  return /^(?:[01]\d|2[0-3]):[0-5]\d$/.test(time) || (allowMidnight && time === '24:00')
}

// Actual, forecast and per-shift results reuse the same civil-time boundaries.
const boundaryCache = new Map<string, number>()
const boundaryCacheLimit = 8192
function boundary(date: string, time: string, end = false): number {
  if (time === '24:00') return boundary(addDays(date, 1), '00:00')
  const key = date + 'T' + time + (end ? '+' : '')
  const cached = boundaryCache.get(key)
  if (cached !== undefined) return cached
  const result = Date.parse(localToInstant(date, time, end ? 'later' : 'earlier'))
  if (boundaryCache.size >= boundaryCacheLimit) {
    const oldest = boundaryCache.keys().next()
    if (!oldest.done) boundaryCache.delete(oldest.value)
  }
  boundaryCache.set(key, result)
  return result
}

function validAmount(value: number): boolean {
  return Number.isFinite(value) && value >= 0
}

export const defaultWeeklyRestPercent = 150

export function validWeeklyRestPercent(value: number) {
  return Number.isInteger(value) && value >= 1 && value <= 1000
}

function verifySettings(s: PaySettings) {
  const weekdays = [s.restDay, s.restStartDay ?? (s.restDay + 6) % 7]
  if (
    !validAmount(s.hourlyRate) ||
    !validWeeklyRestPercent(s.weeklyRestPercent ?? defaultWeeklyRestPercent) ||
    ![5, 6].includes(s.workDays) ||
    !validAmount(s.nightPremiumPercent ?? 0) ||
    !validAmount(s.nightPremiumAmount ?? 0) ||
    !weekdays.every((d) => Number.isInteger(d) && d >= 0 && d < 7) ||
    !validClock(s.restStart) ||
    !validClock(s.restEnd, true) ||
    !validClock(s.holidayStart ?? '18:00') ||
    !validClock(s.holidayEnd ?? '19:00', true)
  ) {
    throw new Error('הגדרות חישוב השכר אינן תקינות')
  }
  for (const d of s.holidays ?? []) dateMs(d)
}

function makeCalendar(s: PaySettings) {
  const manual = new Set(s.holidays ?? [])
  const exact = (s.holidayWindows ?? []).map(readSpan)
  const replaced = new Set(exact.map((h) => localDate(h.end - 1)))
  const automatic = holidayTimeMode(s) === 'automatic'
  const cache = new Map<string, { rest: Span; holidays: Span[]; nightEnd: number; nightStart: number; next: number }>()
  const windows = new Map<string, Span | undefined>()
  function holidayWindow(date: string): Span | undefined {
    if (!windows.has(date)) {
      const name = s.holidayCalendar === 'manual' ? undefined : israelHolidayName(date)
      let window: Span | undefined
      if (!replaced.has(date) && (name || manual.has(date))) {
        window = name && automatic ? automaticHolidayWindow(date, name) : undefined
        window ??= {
          start: boundary(addDays(date, -1), s.holidayStart ?? '18:00'),
          end: boundary(date, s.holidayEnd ?? '19:00', true),
        }
      }
      windows.set(date, window)
    }
    return windows.get(date)
  }
  function forDate(date: string) {
    const cached = cache.get(date)
    if (cached) return cached
    const currentDay = weekday(date)
    const startDay = s.restStartDay ?? (s.restDay + 6) % 7
    const restStartDate = addDays(date, -((currentDay - startDay + 7) % 7))
    const restEndDate = addDays(restStartDate, (s.restDay - startDay + 7) % 7)
    const rest = { start: boundary(restStartDate, s.restStart), end: boundary(restEndDate, s.restEnd, true) }
    if (rest.end <= rest.start) throw new Error('חלון המנוחה השבועית אינו תקין')
    const tomorrow = addDays(date, 1)
    const next = boundary(tomorrow, '00:00')
    const today = boundary(date, '00:00')
    const holidays = exact.filter((h) => h.start < next && h.end > today)
    for (const day of [date, tomorrow]) {
      const window = holidayWindow(day)
      if (window) holidays.push(window)
    }
    const info = { rest, holidays, next, nightEnd: boundary(date, '06:00'), nightStart: boundary(date, '22:00') }
    cache.set(date, info)
    return info
  }
  return { forDate, holiday: (date: string) => replaced.has(date) || Boolean(holidayWindow(date)) }
}

function emptyTotals(): Totals {
  return { gross: 0, pensionable: 0, hours: 0, regularHours: 0, overtimeHours: 0, restHours: 0, bands: [] }
}

const kinds = [
  ['regular', 'overtime125', 'overtime150'],
  ['rest150', 'rest175', 'rest200'],
] as const
const customRestKinds = ['weeklyRest', 'weeklyRestOvertimeFirst', 'weeklyRestOvertimeLater'] as const

function record(
  target: Totals,
  kind: BandKind,
  hours: number,
  amount: number,
  pensionable: number,
  overtime: boolean,
  rest: boolean,
  percent?: number,
) {
  target.hours += hours
  target.gross += amount
  target.pensionable += pensionable
  if (overtime) target.overtimeHours += hours
  else target.regularHours += hours
  if (rest) target.restHours += hours
  let band = target.bands.find((item) => item.kind === kind)
  if (!band) {
    band = { kind, hours: 0, amount: 0, ...(percent === undefined ? {} : { percent }) }
    target.bands.push(band)
  }
  band.hours += hours
  band.amount += amount
}

function roundMoney(value: number): number {
  return Math.round((value + Number.EPSILON) * 100) / 100
}
function finalize(totals: Totals) {
  totals.gross = roundMoney(totals.gross)
  totals.pensionable = roundMoney(totals.pensionable)
  for (const b of totals.bands) b.amount = roundMoney(b.amount)
}

export function calculateGross(shifts: Shift[], settings: PaySettings, month?: string): GrossResult {
  verifySettings(settings)
  if (month !== undefined) dateMs(month + '-01')
  const rates = [...(settings.rateHistory ?? [])].sort((a, b) => a.from.localeCompare(b.from))
  for (const r of rates) {
    dateMs(r.from)
    if (!validAmount(r.rate)) throw new Error('תעריף שעתי לא תקין')
  }
  const calendar = makeCalendar(settings)
  const sorted = shifts
    .map((shift) => ({ shift, span: readSpan(shift) }))
    .sort((a, b) => a.span.start - b.span.start)
  const nightDuration = new Map<string, number>()
  const pieces: Piece[] = []
  const ids = new Set<string>()
  const rows = new Map<string, ShiftPay>()
  let lastEnd = -Infinity
  for (const { shift, span } of sorted) {
    if (!shift.id || ids.has(shift.id)) throw new Error('זיהוי משמרת חסר או כפול')
    if (span.start < lastEnd) throw new Error('קיימת חפיפה בין משמרות')
    ids.add(shift.id)
    lastEnd = span.end
    if (
      !month ||
      (localDate(span.start).slice(0, 7) <= month && localDate(span.end - 1).slice(0, 7) >= month)
    ) {
      rows.set(shift.id, { id: shift.id, ...emptyTotals() })
    }
    const workDate = shift.workDate ?? localDate(span.start)
    dateMs(workDate)
    let start = span.start
    while (start < span.end) {
      const date = localDate(start)
      const { rest: restWindow, holidays, next, nightEnd, nightStart } = calendar.forDate(date)
      const edges = [span.end, next, nightEnd, nightStart, ...[restWindow, ...holidays].flatMap((r) => [r.start, r.end])]
      const end = Math.min(...edges.filter((edge) => edge > start))
      const night = start < nightEnd || start >= nightStart
      const matches = (r: Span) => start >= r.start && start < r.end
      const weeklyRest = matches(restWindow)
      const holiday = shift.holiday === true || holidays.some(matches)
      pieces.push({ start, end, date, workDate, shiftId: shift.id, rest: weeklyRest || holiday, weeklyRest, holiday, night })
      if (night) nightDuration.set(shift.id, (nightDuration.get(shift.id) ?? 0) + end - start)
      start = end
    }
  }
  const result: GrossResult = { ...emptyTotals(), shifts: [...rows.values()] }
  const daily = new Map<string, { paid: number; overtime: number }>()
  const weeklyRegular = new Map<string, number>()
  for (const p of pieces) {
    const day = daily.get(p.workDate) ?? { paid: 0, overtime: 0 }
    daily.set(p.workDate, day)
    const night = (nightDuration.get(p.shiftId) ?? 0) >= 2 * H
    const wday = weekday(p.workDate)
    const restEve = (wday + 1) % 7 === settings.restDay
    const holidayEve = calendar.holiday(addDays(p.workDate, 1))
    const cap =
      Math.min(
        8,
        night || restEve ? 7 : Infinity,
        holidayEve ? (settings.holidayEveHours ?? 7) : Infinity,
      ) * H
    const week = addDays(p.date, -weekday(p.date))
    const remainingWeekly = 42 * H - (weeklyRegular.get(week) ?? 0)
    const regular = Math.min(p.end - p.start, Math.max(0, cap - day.paid), Math.max(0, remainingWeekly))
    const overtime = p.end - p.start - regular
    const firstTier = Math.min(overtime, Math.max(0, 2 * H - day.overtime))
    day.paid += p.end - p.start
    day.overtime += overtime
    weeklyRegular.set(week, (weeklyRegular.get(week) ?? 0) + regular)
    if (month && !p.date.startsWith(month)) continue
    let baseRate = settings.hourlyRate
    for (const r of rates) {
      if (r.from > p.date) break
      baseRate = r.rate
    }
    const nightPremium = settings.nightPremiumAmount ?? (baseRate * (settings.nightPremiumPercent ?? 0)) / 100
    const rate = night ? baseRate + nightPremium : baseRate
    const row = rows.get(p.shiftId)!
    const weeklyPercent = settings.weeklyRestPercent ?? defaultWeeklyRestPercent
    // A holiday and weekly rest never stack. Keep the higher base percentage.
    const customRest = p.weeklyRest && weeklyPercent !== defaultWeeklyRestPercent &&
      (!p.holiday || weeklyPercent > defaultWeeklyRestPercent)
    const basePercent = customRest ? weeklyPercent : p.rest ? defaultWeeklyRestPercent : 100
    for (const [tier, duration] of [regular, firstTier, overtime - firstTier].entries()) {
      if (duration === 0) continue
      const hours = duration / H
      const percent = basePercent + tier * 25
      const amount = hours * rate * (percent / 100)
      const pensionable = tier === 0 ? hours * baseRate : 0
      const kind = customRest ? customRestKinds[tier] : kinds[p.rest ? 1 : 0][tier]
      record(row, kind, hours, amount, pensionable, tier > 0, p.rest, customRest ? percent : undefined)
      record(result, kind, hours, amount, pensionable, tier > 0, p.rest, customRest ? percent : undefined)
    }
  }
  for (const row of result.shifts) finalize(row)
  finalize(result)
  return result
}
