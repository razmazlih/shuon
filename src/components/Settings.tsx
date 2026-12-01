import { useState, type FormEvent, type ReactNode } from 'react'
import type { User } from 'firebase/auth'
import {
  Banknote,
  CalendarDays,
  ChevronLeft,
  ChevronDown,
  Clock3,
  SlidersHorizontal,
  Laptop,
  LogIn,
  LogOut,
  Moon,
  Palette,
  Sprout,
  Sun,
  UserRound,
} from 'lucide-react'
import type { Template, UserProfile } from '../data/model'
import { defaultWeeklyRestPercent, holidayTimeMode, validWeeklyRestPercent, type PaySettings } from '../domain/gross'
import { dateMs, localDate, localTime, localToInstant } from '../domain/time'
import { withHourlyRate } from '../domain/pay-rate'
import { RateEffectiveDate } from './RateEffectiveDate'
import AppleCalendar from './AppleCalendar'
import { PayrollSettings } from './PayrollSettings'
import { ShiftTemplates } from './ShiftTemplates'
import { QuestionnaireSettings, type QuestionnaireProps } from './PayQuestionnaire'
export { Onboarding } from './PayQuestionnaire'
import './settings.css'

type SaveProfile = (profile: UserProfile) => Promise<void>
type SettingsProps = QuestionnaireProps & {
  onSave: SaveProfile
  onSavePayroll: (payroll: QuestionnaireProps['payroll']) => Promise<void>
  templates: Template[]
  onTemplate: (template: Template) => Promise<void>
  user: User | null
  onSalary: () => void
  onSignIn: () => void
  onSignOut: () => Promise<void>
}

const days = ['ראשון', 'שני', 'שלישי', 'רביעי', 'חמישי', 'שישי', 'שבת']
const themes = [
  { key: 'light', label: 'בהיר', Icon: Sun },
  { key: 'dark', label: 'כהה', Icon: Moon },
  { key: 'sage', label: 'מרווה', Icon: Sprout },
  { key: 'system', label: 'לפי המכשיר', Icon: Laptop },
] as const
const dateFormat = new Intl.DateTimeFormat('he-IL', {
  day: 'numeric',
  month: 'long',
  year: 'numeric',
  timeZone: 'UTC',
})
const formatDate = (date: string) => dateFormat.format(dateMs(date))
const rateFormat = new Intl.NumberFormat('he-IL', {
  style: 'currency',
  currency: 'ILS',
  maximumFractionDigits: 2,
  minimumFractionDigits: 0,
})
const read = (form: FormData, key: string) => String(form.get(key) ?? '')
const dateTimeValue = (instant: string) => localDate(instant) + 'T' + localTime(instant)
const isoFromLocal = (value: string, end = false) => {
  const [date, time] = value.split('T')
  return localToInstant(date, time, end ? 'later' : 'earlier')
}
const clockPattern = '(?:[01][0-9]|2[0-3]):[0-5][0-9]'
const throughMidnightPattern = '(?:(?:[01][0-9]|2[0-3]):[0-5][0-9]|24:00)'

function DayField({ title, name, value }: { title: string; name: string; value: number }) {
  return (
    <label className="prefs-field">
      {title}
      <select key={value} name={name} defaultValue={value}>
        {days.map((day, index) => (
          <option key={day} value={index}>
            {day}
          </option>
        ))}
      </select>
    </label>
  )
}

function ClockField({
  title,
  name,
  value,
  canEndAtMidnight = false,
}: {
  title: string
  name: string
  value: string
  canEndAtMidnight?: boolean
}) {
  return (
    <label className="prefs-field">
      {title}
      <input
        dir="ltr"
        type="text"
        key={value}
        name={name}
        defaultValue={value}
        maxLength={5}
        required
        pattern={canEndAtMidnight ? throughMidnightPattern : clockPattern}
        placeholder="HH:MM"
        title={canEndAtMidnight ? 'שעה בפורמט 00:00 עד 24:00' : 'שעה בפורמט 00:00 עד 23:59'}
      />
    </label>
  )
}

function SectionHeading({ children, icon }: { children: ReactNode; icon: ReactNode }) {
  return (
    <h2 className="prefs-heading">
      <span aria-hidden="true">{icon}</span>
      {children}
    </h2>
  )
}

type HolidayDate = { id: string; date: string }
type HolidayRange = { id: string; start: string; end: string }
type SavePay = (pay: PaySettings, section: string, message: string) => Promise<boolean>

function WeeklyRestRate({ pay, busy, save, feedback }: {
  pay: PaySettings; busy: boolean; save: SavePay; feedback: ReactNode
}) {
  const savedPercent = pay.weeklyRestPercent ?? defaultWeeklyRestPercent
  const [draft, setDraft] = useState(String(savedPercent))
  const [error, setError] = useState('')
  const percent = Number(draft)
  const valid = draft !== '' && validWeeklyRestPercent(percent)
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!valid) {
      setError('יש להזין אחוז שלם בין 1 ל־1000.')
      return
    }
    await save({ ...pay, weeklyRestPercent: percent }, 'rest-rate', 'אחוז השכר במנוחה נשמר')
  }
  const day = days[pay.restDay]
  return (
    <section className="prefs-card prefs-rest-card">
      <SectionHeading icon={<Clock3 />}>{day === 'שבת' ? 'שכר בשבת' : 'שכר ביום המנוחה'}</SectionHeading>
      <p className="prefs-hint">יום המנוחה: <strong>{day}</strong>. קבעו כמה אחוז משכר הבסיס מקבלים בשעות המנוחה שהוגדרו.</p>
      <form className="prefs-form prefs-rest-form" onSubmit={submit} noValidate>
        <label className="prefs-field">
          אחוז משכר הבסיס
          <span className="prefs-percent">
            <input type="number" inputMode="numeric" min="1" max="1000" step="1" required
              aria-describedby="weekly-rest-rate-help" aria-invalid={error ? true : undefined}
              value={draft} onChange={(event) => { setDraft(event.target.value); setError('') }} />
            <span aria-hidden="true">%</span>
          </span>
        </label>
        <p id="weekly-rest-rate-help" className="prefs-hint">
          150% פירושם פי 1.5 משכר הבסיס. השינוי חל על אומדנים קודמים ועתידיים ואינו משנה את תעריף החג.
        </p>
        {valid && percent < 150 && <p className="prefs-hint">זהו אומדן בלבד. כדאי לבדוק את התעריף מול התלוש והזכאות שלכם.</p>}
        {error && <p className="prefs-error" role="alert">{error}</p>}
        <button className="prefs-primary" type="submit" disabled={busy || (valid && percent === savedPercent)}>
          שמירת אחוז השכר
        </button>
      </form>
      {feedback}
    </section>
  )
}

function PreferenceGroup({ title, description, icon, children }: {
  title: string; description: string; icon: ReactNode; children: ReactNode
}) {
  return (
    <details className="prefs-card prefs-group">
      <summary>
        <span className="prefs-group-icon" aria-hidden="true">{icon}</span>
        <span><strong>{title}</strong><small>{description}</small></span>
        <ChevronDown className="prefs-group-chevron" size={18} aria-hidden="true" />
      </summary>
      <div className="prefs-group-body">{children}</div>
    </details>
  )
}

function TimeSettings({ pay, busy, save }: { pay: PaySettings; busy: boolean; save: SavePay }) {
  const [holidayDraft, setHolidays] = useState<HolidayDate[] | null>(null)
  const [rangeDraft, setRanges] = useState<HolidayRange[] | null>(null)
  const [timeModeDraft, setTimeMode] = useState<PaySettings['holidayTimeMode']>()
  const manualCalendar = pay.holidayCalendar === 'manual'
  const timeMode = manualCalendar ? 'fixed' : (timeModeDraft ?? holidayTimeMode(pay))
  const holidays = holidayDraft ?? (pay.holidays ?? []).map((date, index) => ({ id: String(index), date }))
  const ranges = rangeDraft ?? (pay.holidayWindows ?? []).map((range, index) => ({
    id: String(index),
    start: dateTimeValue(range.start),
    end: dateTimeValue(range.end),
  }))
  const [error, setError] = useState('')
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const data = new FormData(event.currentTarget)
    setError('')
    try {
      const restStartDay = Number(data.get('restStartDay'))
      const restStart = read(data, 'restStart'),
        restEnd = read(data, 'restEnd')
      if (restStartDay === pay.restDay && restStart >= restEnd)
        throw new Error('כאשר המנוחה מתחילה ומסתיימת באותו יום, שעת הסיום צריכה להיות מאוחרת יותר.')
      const windows = ranges.map((range) => {
        const start = isoFromLocal(range.start),
          end = isoFromLocal(range.end, true)
        if (end <= start) throw new Error('בחלון חג, מועד הסיום צריך להיות אחרי מועד ההתחלה.')
        return { start, end }
      })
      const newHolidays = [...new Set(holidays.map((row) => row.date))].sort()
      newHolidays.forEach(dateMs)
      const nextPay: PaySettings = {
        ...pay,
        restStartDay,
        restStart,
        restEnd,
        holidayEveHours: Number(data.get('holidayEveHours')) as 7 | 8,
        holidays: newHolidays,
        holidayWindows: windows,
      }
      if (!manualCalendar) nextPay.holidayTimeMode = timeMode
      if (timeMode === 'fixed') {
        nextPay.holidayStart = read(data, 'holidayStart')
        nextPay.holidayEnd = read(data, 'holidayEnd')
      } else {
        delete nextPay.holidayStart
        delete nextPay.holidayEnd
      }
      const saved = await save(nextPay, 'time', 'הגדרות שבוע העבודה נשמרו')
      if (saved) {
        setHolidays(null)
        setRanges(null)
        setTimeMode(undefined)
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'יש לבדוק את הגדרות השעות.')
    }
  }
  return (
    <form className="prefs-form" onSubmit={submit}>
      <details className="prefs-details">
        <summary>שעות המנוחה השבועית</summary>
        <div className="prefs-form">
          <div className="prefs-grid">
            <DayField
              title="יום כניסת המנוחה"
              name="restStartDay"
              value={pay.restStartDay ?? (pay.restDay + 6) % 7}
            />
            <ClockField title="שעת כניסה" name="restStart" value={pay.restStart} />
            <ClockField title="שעת יציאה" name="restEnd" value={pay.restEnd} canEndAtMidnight />
          </div>
          <p className="prefs-hint">לסיום בחצות בסוף היום אפשר להזין 24:00. השעות הן לפי שעון ישראל.</p>
        </div>
      </details>
      <details className="prefs-details">
        <summary>חגים וערבי חג</summary>
        <div className="prefs-form">
          <div className="prefs-grid">
            {!manualCalendar && (
              <label className="prefs-field">
                זמני כניסה ויציאה של חגי ישראל
                <select value={timeMode} onChange={(event) => setTimeMode(event.target.value === 'fixed' ? 'fixed' : 'automatic')}>
                  <option value="automatic">אוטומטיים לפי תאריך החג</option>
                  <option value="fixed">שעות קבועות לפי מקום העבודה</option>
                </select>
              </label>
            )}
            <label className="prefs-field">
              שעות רגילות בערב חג
              <select key={pay.holidayEveHours} name="holidayEveHours" defaultValue={pay.holidayEveHours ?? 7}>
                <option value={7}>7 שעות</option>
                <option value={8}>8 שעות</option>
              </select>
            </label>
            {timeMode === 'fixed' && (
              <>
                <ClockField name="holidayStart" title="שעת כניסה בערב החג" value={pay.holidayStart ?? '18:00'} />
                <ClockField
                  name="holidayEnd"
                  title="שעת יציאה ביום החג"
                  value={pay.holidayEnd ?? '19:00'}
                  canEndAtMidnight
                />
              </>
            )}
          </div>
          <fieldset className="prefs-collection">
            <legend>תאריכי חג נוספים</legend>
            {holidays.map((row) => (
              <div className="prefs-adder-row" key={row.id}>
                <label className="prefs-field">
                  תאריך החג
                  <input
                    type="date"
                    required
                    value={row.date}
                    onChange={(e) =>
                      setHolidays(holidays.map((h) => (h.id === row.id ? { ...h, date: e.target.value } : h)))
                    }
                  />
                </label>
                <button
                  type="button"
                  className="prefs-text"
                  onClick={() => setHolidays(holidays.filter((h) => h.id !== row.id))}
                >
                  הסרה
                </button>
              </div>
            ))}
            <button
              type="button"
              className="prefs-secondary"
              onClick={() => setHolidays([...holidays, { id: crypto.randomUUID(), date: '' }])}
            >
              + הוספת תאריך
            </button>
          </fieldset>
          <fieldset className="prefs-collection">
            <legend>זמני חג בתאריך מסוים</legend>
            <p className="prefs-hint">
              הזמנים שהוגדרו כאן מחליפים את שעות הכניסה והיציאה של החג המסתיים בתאריך הזה.
            </p>
            {ranges.map((row) => (
              <div className="prefs-adder-row" key={row.id}>
                <label className="prefs-field">
                  כניסה
                  <input
                    dir="ltr"
                    type="datetime-local"
                    required
                    value={row.start}
                    onChange={(e) =>
                      setRanges(ranges.map((r) => (r.id === row.id ? { ...r, start: e.target.value } : r)))
                    }
                  />
                </label>
                <label className="prefs-field">
                  יציאה
                  <input
                    dir="ltr"
                    type="datetime-local"
                    required
                    value={row.end}
                    onChange={(e) =>
                      setRanges(ranges.map((r) => (r.id === row.id ? { ...r, end: e.target.value } : r)))
                    }
                  />
                </label>
                <button
                  type="button"
                  className="prefs-text"
                  onClick={() => setRanges(ranges.filter((r) => r.id !== row.id))}
                >
                  הסרה
                </button>
              </div>
            ))}
            <button
              type="button"
              className="prefs-secondary"
              onClick={() => setRanges([...ranges, { id: crypto.randomUUID(), start: '', end: '' }])}
            >
              + הוספת זמני חג
            </button>
          </fieldset>
        </div>
      </details>
      {error && (
        <p className="prefs-error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="prefs-primary" disabled={busy}>
        שמירת הגדרות העבודה
      </button>
    </form>
  )
}

function RateSettings({ pay, busy, save }: { pay: PaySettings; busy: boolean; save: SavePay }) {
  const [rateFrom, setRateFrom] = useState<string | null>(null)
  const [error, setError] = useState('')
  const today = localDate(Date.now())
  const rates = [...(pay.rateHistory ?? [])].sort((a, b) => a.from.localeCompare(b.from))
  const current = rates.filter((row) => row.from <= today).at(-1)?.rate ?? pay.hourlyRate
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const element = event.currentTarget
    const form = new FormData(element)
    setError('')
    let next: PaySettings
    try {
      next = withHourlyRate(pay, rateFrom ?? localDate(Date.now()), Number(form.get('rate')))
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'תאריך לא תקין')
      return
    }
    if (await save(next, 'rate', 'התעריף נשמר')) {
      element.reset()
      setRateFrom(null)
    }
  }
  return (
    <>
      <div className="prefs-rate">
        <span>שכר בסיס נוכחי לשעה</span>
        <strong>
          <bdi>{rateFormat.format(current)}</bdi>
        </strong>
      </div>
      <form className="prefs-form" onSubmit={submit}>
        <div className="prefs-grid">
          <label className="prefs-field">
            תעריף חדש לשעה (₪)
            <input type="number" name="rate" step=".01" min=".01" required placeholder="שכר הבסיס החדש" />
          </label>
          <RateEffectiveDate date={rateFrom} onChange={setRateFrom} />
        </div>
        <p className="prefs-hint">
          העדכון חל על שעות העבודה מתאריך התחולה שנבחר. תאריכים מוקדמים יותר מחושבים לפי התעריף הקודם.
        </p>
        {error && <p className="prefs-error" role="alert">{error}</p>}
        <button className="prefs-primary" disabled={busy} type="submit">
          עדכון תעריף
        </button>
      </form>
      {rates.length > 0 && (
        <details className="prefs-history">
          <summary>היסטוריית תעריפים</summary>
          <ul>
            <li>
              <span>תעריף התחלתי</span>
              <bdi>{rateFormat.format(pay.hourlyRate)}</bdi>
            </li>
            {rates.map((row) => (
              <li key={row.from}>
                <span>{formatDate(row.from)}</span>
                <bdi>{rateFormat.format(row.rate)}</bdi>
              </li>
            ))}
          </ul>
        </details>
      )}
    </>
  )
}

export function Settings({
  profile,
  payroll,
  onSaveQuestionnaire,
  onSave,
  onSavePayroll,
  templates,
  onTemplate,
  user,
  onSalary,
  onSignIn,
  onSignOut,
}: SettingsProps) {
  const [busy, setBusy] = useState(false)
  const [notice, setNotice] = useState({ area: '', text: '', error: false })
  async function act(section: string, fn: () => Promise<void>, message: string) {
    setBusy(true)
    setNotice({ area: '', text: '', error: false })
    try {
      await fn()
      setNotice({ area: section, text: message, error: false })
      return true
    } catch {
      setNotice({ area: section, text: 'השינוי לא נשמר. אפשר לנסות שוב.', error: true })
      return false
    } finally {
      setBusy(false)
    }
  }
  const savePay: SavePay = (pay, area, message) => act(area, () => onSave({ ...profile, pay }), message)
  const feedback = (area: string) =>
    notice.area === area && (
      <p className={notice.error ? 'prefs-error' : 'prefs-status'} role={notice.error ? 'alert' : 'status'}>
        {notice.text}
      </p>
    )
  return (
    <div className="prefs-layout">
      <WeeklyRestRate key={profile.pay.weeklyRestPercent} pay={profile.pay} busy={busy} save={savePay} feedback={feedback('rest-rate')} />
      <PreferenceGroup title="שכר ותלוש" description="שאלון שכר, מס, פנסיה ותעריף לשעה" icon={<Banknote size={19} />}>
        <QuestionnaireSettings profile={profile} payroll={payroll} onSaveQuestionnaire={onSaveQuestionnaire} />
        <PayrollSettings profile={payroll} onSave={onSavePayroll} />
        <section className="prefs-card">
          <SectionHeading icon={<Banknote />}>עדכון תעריף לפי תאריך</SectionHeading>
          <RateSettings pay={profile.pay} busy={busy} save={savePay} />
          {feedback('rate')}
        </section>
      </PreferenceGroup>
      <PreferenceGroup title="שבוע עבודה וחגים" description="שעות המנוחה, ערבי חג ותאריכים מיוחדים" icon={<SlidersHorizontal size={19} />}>
        <TimeSettings pay={profile.pay} busy={busy} save={savePay} />
        {feedback('time')}
      </PreferenceGroup>
      <PreferenceGroup title="משמרות ויומן Apple" description="תבניות משמרת וסנכרון לוח השנה" icon={<CalendarDays size={19} />}>
        <ShiftTemplates templates={templates} onSave={onTemplate} />
        <div className="prefs-card prefs-apple">
          <CalendarDays className="prefs-calendar-icon" aria-hidden="true" />
          <AppleCalendar user={user} onSignIn={onSignIn} />
        </div>
      </PreferenceGroup>
      <section className="prefs-card">
        <SectionHeading icon={<Palette />}>מראה</SectionHeading>
        <div className="prefs-themes" role="group" aria-label="ערכת נושא">
          {themes.map(({ key, label, Icon }) => (
            <button
              key={key}
              aria-pressed={key === profile.theme}
              className="prefs-theme"
              disabled={busy}
              type="button"
              onClick={() => void act('theme', () => onSave({ ...profile, theme: key }), 'המראה עודכן')}
            >
              <span className={'prefs-theme-preview theme-preview-' + key} aria-hidden="true">
                <i />
                <i />
                <i />
              </span>
              <span>
                <Icon size={15} aria-hidden="true" /> {label}
              </span>
            </button>
          ))}
        </div>
        {feedback('theme')}
      </section>
      <section className="prefs-card">
        <SectionHeading icon={<UserRound />}>החשבון שלי</SectionHeading>
        {user ? (
          <>
            <p dir="auto" className="prefs-identity">
              {user.email || user.displayName || 'חשבון מחובר'}
            </p>
            <button
              type="button"
              className="prefs-secondary"
              disabled={busy}
              onClick={() => void act('account', onSignOut, 'יצאת מהחשבון')}
            >
              <LogOut /> יציאה מהחשבון
            </button>
          </>
        ) : (
          <>
            <p className="prefs-hint">הנתונים במצב המקומי נשמרים בדפדפן הזה.</p>
            <button type="button" className="prefs-secondary" onClick={onSignIn}>
              <LogIn /> כניסה לחשבון
            </button>
          </>
        )}
        {feedback('account')}
        <button type="button" className="prefs-route" onClick={onSalary}>
          <span>פתיחת דוח השכר</span>
          <ChevronLeft aria-hidden="true" />
        </button>
      </section>
    </div>
  )
}
