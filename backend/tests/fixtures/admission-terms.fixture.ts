import type { CourseFinancialTerms } from "../../src/modules/courses/domain/services/course-financial-terms.js";
export const total = 1650000;
export const terms: CourseFinancialTerms = {
  version: 1, mode: "FULL_TRAINING", minimumAdvanceMinor: 500000,
  car: { count: 25, durationMinutes: null }, hPractice: { count: 5, durationMinutes: null }, motorcycle: { count: 25, durationMinutes: 20 },
  installments: [{ completedSessions: 15, amountMinor: 400000 }, { completedSessions: 30, amountMinor: 400000 }, { completedSessions: 45, amountMinor: 350000 }],
  additionalCharges: { extraCarMinor: 30000, extraHPracticeMinor: 30000, extraMotorcycleMinor: 25000, extraMotorcycleDurationMinutes: 30, retestMinor: 60000 },
  drivingTestRequiresFullPayment: true,
};
