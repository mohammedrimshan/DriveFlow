import type { ReviewAction } from "../../../../shared/constants/enums/index.js";

export interface IReviewEvent {
  id: string;
  action: ReviewAction;
  actorUserId: string | null;
  reviewedRevision: number;
  reason: string | null;
  previousReviewerId: string | null;
  newReviewerId: string | null;
  occurredAt: Date;
}
