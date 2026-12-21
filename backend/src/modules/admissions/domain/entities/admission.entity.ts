import type { CourseFinancialTerms } from "../../../courses/domain/services/course-financial-terms.js";

export interface Admission {
  _id: string;
  studentId: string;
  userId: string;
  totalMinor: number;
  terms: CourseFinancialTerms | null;
  termsConfiguredBy: string | null;
  termsConfiguredAt: Date | null;
  termsReason: string | null;
  paidMinor: number | null;
  revision: number;
  reviewedBy: string | null;
  reviewedAt: Date | null;
  approvedBy: string | null;
  approvedAt: Date | null;
  rejectionReason: string | null;
  history: AdmissionEvent[];
  createdAt: Date;
}

export interface AdmissionEvent {
  action: "REVIEW_STARTED" | "REVIEW_PASSED" | "REJECTED" | "REOPENED" | "APPROVED" | "TERMS_CONFIGURED";
  actorId: string;
  at: Date;
  reason: string | null;
  revision: number;
}
