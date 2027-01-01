export type SalaryInput = { gross: number; pensionable: number }

export type AdjustmentKind = 'wage' | 'absence' | 'taxable' | 'benefit' | 'reimbursement' | 'deduction'
export type PayrollAdjustment = {
  id: string
  month: string
  label: string
  amount: number
  kind: AdjustmentKind
  planned: boolean
}

export type PayrollMonth = {
  pensionBase?: number | null
  incomeTax?: number | null
  insurance?: number | null
  prior?: {
    months: number
    taxableIncome: number
    incomeTaxPaid: number
    pensionTaxCredit: number
  }
}

export type PayrollProfile = {
  creditPoints: number | null
  // Legacy creditPoints belongs to 2026; later tax years require their own confirmed value.
  creditPointsByYear?: Record<string, number | null>
  pensionPercent: number | null
  regularInsurance?: boolean
  capPension: boolean
  months: Record<string, PayrollMonth>
}

export function defaultPayrollProfile(): PayrollProfile {
  return { creditPoints: null, pensionPercent: null, capPension: true, months: {} }
}

export const payrollRules2026 = {
  version: 'IL-employment-2026.04',
  effectiveFrom: '2026-01-01',
  effectiveThrough: '2026-12-31',
  verifiedOn: '2026-11-26',
  sources: {
    tax: 'https://www.gov.il/BlobFolder/reports/press-income-tax-brackets/he/SalaryDataDetails_tax_bracket_2026.pdf',
    insurance: 'https://www.btl.gov.il/INSURANCE/RATES/Pages/לעובדים%20שכירים.aspx',
    deductions: 'https://www.gov.il/he/pages/pa110123-1',
    pension: 'https://www.gov.il/he/pages/pension-insurance',
  },
  creditPoint: 242,
  insuranceThreshold: 7703,
  insuranceCeiling: 51910,
  insuranceRates: { nationalLow: 0.0104, nationalHigh: 0.07, healthLow: 0.0323, healthHigh: 0.0517 },
  pensionSalaryCeiling: 13769,
  pensionTaxCreditSalaryCeiling: 9700,
  taxBands: [
    [7010, 0.1],
    [10060, 0.14],
    [19000, 0.2],
    [25100, 0.31],
    [46690, 0.35],
    [60130, 0.47],
    [Infinity, 0.5],
  ],
} as const

// Income-tax amounts remain frozen through 2027 by the enacted 2024 law,
// including the brackets amended in 2026. National Insurance and the mandatory
// pension salary cap are NOT covered by that freeze; do not carry them forward.
type PayrollRules = {
  version: string
  effectiveFrom: string
  effectiveThrough: string
  verifiedOn: string
  sources: { tax: string; insurance: string; deductions: string; pension: string; taxFreeze?: string; taxAmendment?: string; insuranceDraft?: string; averageWage?: string }
  creditPoint: number
  insuranceThreshold: number | null
  insuranceCeiling: number | null
  insuranceRates: { nationalLow: number; nationalHigh: number; healthLow: number; healthHigh: number } | null
  pensionSalaryCeiling: number | null
  pensionTaxCreditSalaryCeiling: number
  taxBands: readonly (readonly [number, number])[]
}

export const payrollRules2027: PayrollRules = {
  version: 'IL-employment-2027.01-partial',
  effectiveFrom: '2027-01-01',
  effectiveThrough: '2027-12-31',
  verifiedOn: '2027-01-01',
  sources: {
    ...payrollRules2026.sources,
    taxFreeze: 'https://fs.knesset.gov.il/25/law/25_lsr_5396578.pdf',
    taxAmendment: 'https://fs.knesset.gov.il/25/law/25_lsr_12846863.pdf',
    insuranceDraft: 'https://www.gov.il/he/pages/press_17122026',
    averageWage: 'https://www.btl.gov.il/Mediniyut/GeneralData/Pages/שכר%20ממוצע.aspx',
  },
  creditPoint: 242,
  taxBands: [[7010, 0.1], [10060, 0.14], [19000, 0.2], [25100, 0.31], [46690, 0.35], [60130, 0.47], [Infinity, 0.5]],
  pensionTaxCreditSalaryCeiling: 9700,
  insuranceThreshold: null,
  insuranceCeiling: null,
  insuranceRates: null,
  pensionSalaryCeiling: null,
}

const payrollRules: Record<string, PayrollRules> = { '2026': payrollRules2026, '2027': payrollRules2027 }
export const supportedPayrollYears = Object.keys(payrollRules)

export function payrollRulesForMonth(month: string): PayrollRules | undefined {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(month) ? payrollRules[month.slice(0, 4)] : undefined
}

export function creditPointsForYear(profile: PayrollProfile, year: string): number | null {
  return year === '2026' ? profile.creditPoints : (profile.creditPointsByYear?.[year] ?? null)
}

const cents = (value: number) => Math.round((value + Number.EPSILON) * 100) / 100
const nonnegative = (value: number) => Math.max(0, value)
const finite = (value: number | null | undefined): value is number =>
  typeof value === 'number' && Number.isFinite(value)
const provided = (value: number | null | undefined): value is number => finite(value) && value >= 0

/** Monthly brackets for earned income including the 3% surtax above the highest threshold. */
function earnedIncomeTax(taxable: number, rules: PayrollRules): number {
  let tax = 0
  let lower = 0
  for (const [upper, rate] of rules.taxBands) {
    tax += nonnegative(Math.min(taxable, upper) - lower) * rate
    if (taxable <= upper) break
    lower = upper
  }
  return tax
}

export function earnedIncomeTax2026(taxable: number): number {
  return earnedIncomeTax(taxable, payrollRules2026)
}

function employeeInsurance(taxable: number, insuranceThreshold: number, insuranceCeiling: number, rates: NonNullable<PayrollRules['insuranceRates']>) {
  const low = Math.min(nonnegative(taxable), insuranceThreshold)
  const high = nonnegative(Math.min(taxable, insuranceCeiling) - insuranceThreshold)
  return { national: cents(low * rates.nationalLow + high * rates.nationalHigh), health: cents(low * rates.healthLow + high * rates.healthHigh) }
}

export function employeeInsurance2026(taxable: number) {
  const { insuranceThreshold, insuranceCeiling, insuranceRates } = payrollRules2026
  return employeeInsurance(taxable, insuranceThreshold, insuranceCeiling, insuranceRates)
}

export function estimateSalary(
  month: string,
  earnings: SalaryInput,
  profile: PayrollProfile,
  adjustments: PayrollAdjustment[] = [],
) {
  let cashGross = earnings.gross
  let pensionBase = earnings.pensionable
  let taxableBenefit = 0
  let reimbursements = 0
  let otherDeductions = 0
  for (const item of adjustments.filter((row) => row.month === month)) {
    switch (item.kind) {
      case 'wage':
      case 'absence':
        cashGross += item.amount
        pensionBase += item.amount
        break
      case 'taxable':
        cashGross += item.amount
        break
      case 'benefit':
        taxableBenefit += item.amount
        break
      case 'reimbursement':
        reimbursements += item.amount
        break
      case 'deduction':
        otherDeductions += item.amount
        break
    }
  }
  const monthOptions = profile.months?.[month] || {}
  const rules = payrollRulesForMonth(month)
  const supported = Boolean(rules)
  const year = month.slice(0, 4)
  const points = creditPointsForYear(profile, year)
  const taxable = nonnegative(cashGross + taxableBenefit)
  const pensionRate = provided(profile.pensionPercent) && profile.pensionPercent <= 100
    ? profile.pensionPercent : null
  const missingPensionCap = !!rules && profile.capPension && rules.pensionSalaryCeiling === null &&
    !provided(monthOptions.pensionBase) && nonnegative(pensionBase) > 0
  const calculatedPensionBase = provided(monthOptions.pensionBase)
    ? monthOptions.pensionBase
    : missingPensionCap
      ? null
      : Math.min(nonnegative(pensionBase), rules && profile.capPension ? (rules.pensionSalaryCeiling ?? Infinity) : Infinity)
  const pension = rules && pensionRate !== null
    ? pensionRate === 0 ? 0 : calculatedPensionBase === null ? null : cents((calculatedPensionBase * pensionRate) / 100)
    : null
  const pensionCredit = pension === null || !rules
    ? null
    : calculatedPensionBase === null ? 0 : cents(
      0.35 * Math.min(pension, 0.07 * Math.min(calculatedPensionBase, rules.pensionTaxCreditSalaryCeiling)),
    )
  const prior = monthOptions.prior
  const validPrior =
    !prior ||
    (Number.isInteger(prior.months) &&
      prior.months >= 1 &&
      prior.months < Number(month.slice(5)) &&
      [prior.taxableIncome, prior.incomeTaxPaid, prior.pensionTaxCredit].every(provided))
  const missing: string[] = []
  if (!supported) missing.push('טרם הוגדרו כללי שכר לשנה זו')
  if (supported && pensionRate === null) missing.push('שיעור הפרשת העובד לפנסיה')
  if (missingPensionCap && pensionRate !== 0) missing.push('תקרת פנסיית חובה לשנת ' + year + ' טרם אומתה; יש להזין שכר מבוטח לפי התלוש')
  if (supported && !finite(monthOptions.incomeTax) && !provided(points))
    missing.push(year === '2026' ? 'מספר נקודות זיכוי' : 'מספר נקודות זיכוי לשנת ' + year)
  if (supported && !finite(monthOptions.incomeTax) && !validPrior)
    missing.push('נתונים מצטברים תקינים מהתלוש הקודם')
  let incomeTax: number | null = null
  if (supported && finite(monthOptions.incomeTax)) {
    incomeTax = monthOptions.incomeTax
  } else if (rules && provided(points) && pensionCredit !== null && validPrior) {
    const periods = (prior?.months ?? 0) + 1
    const average = (taxable + (prior?.taxableIncome ?? 0)) / periods
    const pointsCredit = points * rules.creditPoint * periods
    const cumulativeTax = nonnegative(
      earnedIncomeTax(average, rules) * periods - pointsCredit - pensionCredit - (prior?.pensionTaxCredit ?? 0),
    )
    incomeTax = cents(cumulativeTax - (prior?.incomeTaxPaid ?? 0))
  }
  const hasInsuranceRules = !!rules && rules.insuranceThreshold !== null && rules.insuranceCeiling !== null && rules.insuranceRates !== null
  const contributions = rules && profile.regularInsurance !== false &&
    rules.insuranceThreshold !== null && rules.insuranceCeiling !== null && rules.insuranceRates !== null
    ? employeeInsurance(taxable, rules.insuranceThreshold, rules.insuranceCeiling, rules.insuranceRates)
    : null
  const insurance = !supported
    ? null
    : provided(monthOptions.insurance)
      ? monthOptions.insurance
      : contributions
        ? cents(contributions.national + contributions.health)
        : null
  if (supported && insurance === null) missing.push(hasInsuranceRules
    ? 'ניכוי ביטוח לאומי ובריאות מהתלוש'
    : 'נתוני ביטוח לאומי ובריאות לשנת ' + year + ' טרם אומתו; יש להזין ניכוי לפי התלוש')
  const net =
    pension === null || incomeTax === null || insurance === null
      ? null
      : cents(cashGross + reimbursements - pension - incomeTax - insurance - otherDeductions)
  return {
    cashGross: cents(cashGross),
    taxable: cents(taxable),
    pensionBase: calculatedPensionBase === null ? null : cents(calculatedPensionBase),
    pension,
    pensionCredit,
    incomeTax,
    insurance,
    contributions: provided(monthOptions.insurance) ? null : contributions,
    net,
    reimbursements: cents(reimbursements),
    otherDeductions: cents(otherDeductions),
    missing,
  }
}

export function salaryReport(
  month: string,
  actual: SalaryInput,
  planned: SalaryInput,
  profile: PayrollProfile,
  items: PayrollAdjustment[],
) {
  return {
    actual: estimateSalary(
      month,
      actual,
      profile,
      items.filter((item) => !item.planned),
    ),
    forecast: estimateSalary(
      month,
      { gross: actual.gross + planned.gross, pensionable: actual.pensionable + planned.pensionable },
      profile,
      items,
    ),
  }
}
