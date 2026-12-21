import { z } from "zod";
import { ValidationError } from "../../../../shared/errors/index.js";
import { COURSE_PACKAGE_CONFIG } from "../../../../config/course-package.config.js";

const positiveMoney = z.number().int().min(1).max(COURSE_PACKAGE_CONFIG.MAX_AMOUNT_MINOR);
const count = z.number().int().min(0).max(Number.MAX_SAFE_INTEGER);
const duration = z.number().int().positive().max(Number.MAX_SAFE_INTEGER).nullable();
const allowance = z.strictObject({ count, durationMinutes: duration });
const schema = z.strictObject({
  version: z.literal(1),
  mode: z.enum(["FULL_TRAINING", "LIMITED_PRACTICE", "LICENSE_ONLY"]),
  minimumAdvanceMinor: positiveMoney,
  car: allowance,
  hPractice: allowance,
  motorcycle: allowance,
  installments: z.array(z.strictObject({ completedSessions: count, amountMinor: positiveMoney })).max(100),
  additionalCharges: z.strictObject({ extraCarMinor: positiveMoney, extraHPracticeMinor: positiveMoney,
    extraMotorcycleMinor: positiveMoney, extraMotorcycleDurationMinutes: duration, retestMinor: positiveMoney }),
  drivingTestRequiresFullPayment: z.boolean(),
});

export type CourseFinancialTerms = z.infer<typeof schema>;

export function parseFinancialTerms(value: unknown): CourseFinancialTerms {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ValidationError();
  return parsed.data;
}

export function validateFinancialTerms(value: unknown, total: number): CourseFinancialTerms {
  const terms = parseFinancialTerms(value);
  const sessions = terms.car.count + terms.hPractice.count + terms.motorcycle.count;
  if (!Number.isSafeInteger(total) || total <= 0 || !Number.isSafeInteger(sessions) || terms.minimumAdvanceMinor > total) throw new ValidationError();
  for (const allowance of [terms.car, terms.hPractice, terms.motorcycle]) {
    if (allowance.count === 0 && allowance.durationMinutes !== null) throw new ValidationError();
  }
  if (terms.mode === "LICENSE_ONLY") {
    if (terms.installments.length || !terms.drivingTestRequiresFullPayment) throw new ValidationError();
  } else {
    if (sessions < 1) throw new ValidationError();
    let previous = 0;
    let sum = terms.minimumAdvanceMinor;
    for (const installment of terms.installments) {
      if (installment.completedSessions <= previous || installment.completedSessions > sessions) throw new ValidationError();
      previous = installment.completedSessions;
      sum += installment.amountMinor;
      if (!Number.isSafeInteger(sum) || sum > total) throw new ValidationError();
    }
    if (sum !== total) throw new ValidationError();
  }
  return terms;
}

export function immutableFinancialTerms(value: unknown, total: number): CourseFinancialTerms {
  const terms = validateFinancialTerms(value, total);
  Object.freeze(terms.car); Object.freeze(terms.hPractice); Object.freeze(terms.motorcycle); Object.freeze(terms.additionalCharges);
  for (const installment of terms.installments) Object.freeze(installment);
  Object.freeze(terms.installments);
  Object.freeze(terms);
  return terms;
}

export function checkTrainingReferences(terms: CourseFinancialTerms, codes: readonly string[]): void {
  if ((terms.car.count > 0 || terms.hPractice.count > 0) && !codes.includes("LMV")) throw new ValidationError();
  if (terms.motorcycle.count > 0 && !codes.some((code) => code === "MCWG" || code === "MCWOG")) throw new ValidationError();
}
