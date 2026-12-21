import { StudentPaymentStatus } from "../../../../shared/constants/enums/index.js";
import { ValidationError } from "../../../../shared/errors/index.js";
import { validateFinancialTerms, type CourseFinancialTerms } from "../../../courses/domain/services/course-financial-terms.js";

export interface CompletedSessions { car: number; hPractice: number; motorcycle: number }

export function financialSummary(total: number, terms: CourseFinancialTerms | null, paid: number | null,
  completed: CompletedSessions = { car: 0, hPractice: 0, motorcycle: 0 }) {
  if (!Number.isSafeInteger(total) || total <= 0) throw new ValidationError();
  if (!terms || paid === null) return { totalMinor: total, minimumAdvanceMinor: terms?.minimumAdvanceMinor ?? null,
    paidMinor: paid, remainingMinor: null, requiredMinor: null, shortfallMinor: null, status: StudentPaymentStatus.UNKNOWN,
    classEligible: false, drivingTestEligible: false, financialStateKnown: false, reminderMilestones: [] as number[] };
  const checked = validateFinancialTerms(terms, total);
  if (!Number.isSafeInteger(paid) || paid < 0 || paid > total) throw new ValidationError();
  const counts = [completed.car, completed.hPractice, completed.motorcycle];
  if (counts.some((count) => !Number.isSafeInteger(count) || count < 0)) throw new ValidationError();
  if (completed.car > checked.car.count || completed.hPractice > checked.hPractice.count || completed.motorcycle > checked.motorcycle.count) throw new ValidationError();
  const classes = counts.reduce((sum, count) => sum + count, 0);
  if (!Number.isSafeInteger(classes)) throw new ValidationError();
  let cumulative = checked.minimumAdvanceMinor;
  const reminders: number[] = [];
  for (const installment of checked.installments) {
    if (classes >= installment.completedSessions) cumulative += installment.amountMinor;
  }
  let future = checked.minimumAdvanceMinor;
  for (const installment of checked.installments) {
    future += installment.amountMinor;
    if (classes === installment.completedSessions - 2 && classes < installment.completedSessions && paid < future) reminders.push(installment.completedSessions);
  }
  const shortfall = Math.max(0, cumulative - paid);
  return { totalMinor: total, minimumAdvanceMinor: checked.minimumAdvanceMinor, paidMinor: paid, remainingMinor: total - paid,
    requiredMinor: cumulative, shortfallMinor: shortfall, status: paid === total ? StudentPaymentStatus.PAID : paid === 0 ? StudentPaymentStatus.UNPAID : StudentPaymentStatus.PARTIALLY_PAID,
    classEligible: shortfall === 0, drivingTestEligible: paid >= checked.minimumAdvanceMinor && (!checked.drivingTestRequiresFullPayment || paid === total),
    financialStateKnown: true, reminderMilestones: reminders };
}

export function recordAmount(total: number, paid: number, amount: number, previous = 0): number {
  if (![total, paid, amount, previous].every(Number.isSafeInteger) || total <= 0 || paid < 0 || paid > total ||
    amount <= 0 || previous < 0 || previous > paid) throw new ValidationError();
  const next = paid - previous + amount;
  if (!Number.isSafeInteger(next) || next > total) throw new ValidationError();
  return next;
}
