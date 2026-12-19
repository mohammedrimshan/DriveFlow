import { randomBytes } from "node:crypto";

import { OTP_CONFIG } from "../../../../config/otp.config.js";
import { OtpChannel, OtpStatus } from "../../../../shared/constants/enums/index.js";
import { AppError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { ITransactionManager } from "../../../../shared/interfaces/transaction-manager.interface.js";
import type { IOtpChallenge, IRevisedOtpChallenge } from "../../domain/entities/otp-challenge.entity.js";
import type { IOtpChallengeRepository, IRevisedOtpChallengeRepository, RevisedOtpCandidate, RevisedOtpCondition } from "../../domain/repositories/otp-challenge.repository.interface.js";
import type { IEmailOtpService } from "../../domain/services/email-otp.service.interface.js";
import type { IOtpSecurityService } from "../../domain/services/otp-security.service.interface.js";
import type { ISmsDeliveryResult, ISmsService } from "../../domain/services/sms.service.interface.js";
import type { IOtpDeliveryDTO, IRevisedOtpDeliveryDTO, IRevisedOtpIssueDTO, IRevisedOtpReferenceDTO } from "../dto/otp.dto.js";
import { isOtpGeneration, isOtpId, matchesOtpOperation, matchesRevisedOtpOperation, resolveOtpOperation,
  resolveRevisedOtpOperation, type RevisedBoundOtpOperation, type ResolveOtpAuthorization, type ResolveRevisedOtpAuthorization } from "./otp-authorization.js";
import { invalidOtp, otpConflict, runOtpTransaction } from "./otp-errors.js";
import type { OtpRateLimits } from "./otp-rate-limits.js";

const UNCERTAIN_DELIVERY = { outcome: "uncertain" } as const;
const UNCERTAIN_RESPONSE = { channel: OtpChannel.SMS, delivery: "uncertain" } as const;
const FAILED_RESPONSE = { channel: OtpChannel.SMS, delivery: "failed" } as const;
const FINALIZATION_RESERVE_MS = 1000;
const requestIdPattern = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/;

interface DispatchReservation {
  kind: "reserved";
  challenge: IRevisedOtpChallenge;
  candidate: RevisedOtpCandidate;
  otp: string;
}

type DeliveryResolution =
  | { response: Extract<IRevisedOtpDeliveryDTO, { delivery: "accepted" }>; validUntil: Date }
  | { response: Exclude<IRevisedOtpDeliveryDTO, { delivery: "accepted" }> };

type ReservationResult = DispatchReservation | { kind: "reconciled" } | { kind: "result"; resolution: DeliveryResolution };

export class OtpIssuer {
  constructor(
    private readonly challenges: IOtpChallengeRepository,
    private readonly limits: OtpRateLimits,
    private readonly security: IOtpSecurityService,
    private readonly transactions: ITransactionManager,
    private readonly sms: ISmsService,
    private readonly email: IEmailOtpService,
    private readonly revisedChallenges?: IRevisedOtpChallengeRepository,
  ) {}

  issue(authorization: ResolveOtpAuthorization, resendOf?: string): Promise<IOtpDeliveryDTO> {
    return this.issueCode(authorization, this.security.generateOtp(), resendOf);
  }

  async issueRegistrationPair(email: ResolveOtpAuthorization, sms: ResolveOtpAuthorization) {
    const { emailOtp, smsOtp } = this.security.generateRegistrationOtps();
    const issue = async (authorization: ResolveOtpAuthorization, channel: OtpChannel, code: string) => {
      try {
        return await this.issueCode(async (context) => {
          const operation = await authorization(context);
          return operation?.channel === channel ? operation : null;
        }, code, undefined, true);
      } catch {
        return { channel, delivery: "failed" as const };
      }
    };
    return {
      email: await issue(email, OtpChannel.EMAIL, emailOtp),
      sms: await issue(sms, OtpChannel.SMS, smsOtp),
    };
  }

  private async issueCode(
    authorization: ResolveOtpAuthorization, otp: string, resendOf?: string, reuseLive = false,
  ): Promise<IOtpDeliveryDTO> {
    if (resendOf !== undefined && !isOtpId(resendOf)) throw invalidOtp();

    // The ID must exist before hashing so that the stored digest binds the exact challenge.
    const id = randomBytes(12).toString("hex");
    const issuance = await runOtpTransaction(this.transactions, async (context) => {
      const previous = resendOf === undefined ? null : await this.challenges.findById(resendOf, context);
      if (resendOf !== undefined && !previous) throw invalidOtp();
      const operation = await resolveOtpOperation(
        (transaction) => authorization(transaction, previous?.channel), this.security, context,
      );
      if (previous && !matchesOtpOperation(previous, operation)) throw invalidOtp();
      const live = await this.challenges.findLiveBySubjectPurposeAndChannel(operation, context);
      if (previous && live && live.id !== previous.id) throw otpConflict();

      const now = new Date();
      if (reuseLive && live && matchesOtpOperation(live, operation) &&
        ((live.status === OtpStatus.ACTIVE && live.expiresAt > now) ||
          (live.status === OtpStatus.VERIFIED && live.proofExpiresAt !== null && live.proofExpiresAt > now))) {
        return { challenge: live, dispatch: false };
      }
      if (live?.status === OtpStatus.VERIFIED && matchesOtpOperation(live, operation) &&
        live.proofExpiresAt !== null && live.proofExpiresAt > now) {
        throw otpConflict();
      }

      await this.limits.reserveSend(operation, now, context);
      if (live && (live.status === OtpStatus.ACTIVE || live.status === OtpStatus.PENDING_DELIVERY ||
        live.status === OtpStatus.VERIFIED)) {
        const invalidated = await this.challenges.invalidate(
          { ...live, expectedStatus: live.status },
          new Date(now.getTime() + OTP_CONFIG.METADATA_RETENTION_MS),
          context,
        );
        if (!invalidated) throw otpConflict();
      }

      const deliveryExpiresAt = new Date(now.getTime() + OTP_CONFIG.PENDING_DELIVERY_TIMEOUT_MS);
      const { clientIp: _clientIp, ...binding } = operation;
      const challenge = await this.challenges.create({
        ...binding,
        id,
        otpHash: this.security.hashOtp(otp, { ...binding, challengeId: id }),
        deliveryExpiresAt,
        expiresAt: deliveryExpiresAt,
        purgeAt: new Date(deliveryExpiresAt.getTime() + OTP_CONFIG.METADATA_RETENTION_MS),
      }, context);
      return { challenge, dispatch: true };
    });

    const { challenge, dispatch } = issuance;
    if (!dispatch) return { challengeId: challenge.id, channel: challenge.channel, delivery: "accepted" };

    // Providers run once, after commit. A database transaction retry never repeats delivery.
    const delivery = await this.deliver(challenge, otp);
    const now = new Date();
    if (delivery.outcome === "accepted" && now < challenge.deliveryExpiresAt) {
      const activated = await this.challenges.recordDeliveryAccepted(challenge.id, {
        providerMessageId: delivery.providerMessageId,
        acceptedAt: now,
        expiresAt: new Date(now.getTime() + OTP_CONFIG.VALIDITY_MS),
        now,
      });
      if (activated) return { challengeId: challenge.id, channel: challenge.channel, delivery: "accepted" };
    } else {
      await this.challenges.recordDeliveryFailed(
        challenge.id, now, new Date(now.getTime() + OTP_CONFIG.METADATA_RETENTION_MS),
      );
    }

    return { challengeId: challenge.id, channel: challenge.channel, delivery: "failed" };
  }

  private async deliver(challenge: IOtpChallenge, otp: string): Promise<ISmsDeliveryResult> {
    const remaining = challenge.deliveryExpiresAt.getTime() - Date.now();
    if (remaining <= 0) return UNCERTAIN_DELIVERY;

    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<ISmsDeliveryResult>((resolve) => {
        timer = setTimeout(() => resolve(UNCERTAIN_DELIVERY), remaining);
      });
      const message = { destination: challenge.destination, purpose: challenge.purpose, otp };
      const send: Promise<ISmsDeliveryResult> = challenge.channel === OtpChannel.EMAIL
        ? this.email.sendOtp(message).then<ISmsDeliveryResult>((result) => result.accepted
          ? { outcome: "accepted", providerMessageId: result.providerMessageId } : { outcome: "failed" })
        : this.sms.sendOtp(message);
      return await Promise.race([send, timeout]);
    } catch {
      return UNCERTAIN_DELIVERY;
    } finally {
      clearTimeout(timer);
    }
  }

  /** Only an authoritative workflow may call this method. Request correlation is not
   * authorization. The private reservation result belongs exclusively to this invocation.
   */
  async issueRevised(input: IRevisedOtpIssueDTO, authorization: ResolveRevisedOtpAuthorization,
    resendOf?: IRevisedOtpReferenceDTO): Promise<IRevisedOtpDeliveryDTO> {
    const challenges = this.revisedChallenges;
    if (!challenges || typeof authorization !== "function" || typeof input?.requestId !== "string" ||
      (resendOf !== undefined && (!isOtpId(resendOf?.challengeId) || !isOtpGeneration(resendOf?.generation)))) throw invalidOtp();
    const requestId = input.requestId.trim().toLowerCase();
    if (requestId.length !== 36 || !requestIdPattern.test(requestId)) throw invalidOtp();

    let reservation: ReservationResult;
    try {
      reservation = await runOtpTransaction(this.transactions, (context) =>
        this.reserveRevised(challenges, requestId, authorization, resendOf, context));
      if (reservation.kind === "reconciled") {
        // Reconciliation has committed. A rate denial below cannot undo that cleanup.
        reservation = await runOtpTransaction(this.transactions, (context) =>
          this.reserveRevised(challenges, requestId, authorization, resendOf, context));
      }
    } catch (error) {
      if (error instanceof AppError) throw error;
      // An unconfirmed commit never grants dispatch authority, even if the row later exists.
      return UNCERTAIN_RESPONSE;
    }
    if (reservation.kind === "result") return this.publicResolution(reservation.resolution);
    if (reservation.kind !== "reserved") return UNCERTAIN_RESPONSE;
    const committed = reservation;

    // A parent can be revoked between the commit and this external call. Finalization
    // re-fences the parent, so an SMS sent during that race cannot grant verification.
    const delivery = await this.dispatchRevised(committed);
    try {
      const finalized = await runOtpTransaction(this.transactions, (context) =>
        this.finalizeRevised(challenges, committed, delivery, authorization, context));
      return this.publicResolution(finalized);
    } catch {
      // The provider may have accepted, but no usable reference is returned unless the
      // finalization commit is confirmed. The same request can only inspect retained state.
      return UNCERTAIN_RESPONSE;
    }
  }

  private async reserveRevised(challenges: IRevisedOtpChallengeRepository, requestId: string,
    authorization: ResolveRevisedOtpAuthorization, resendOf: IRevisedOtpReferenceDTO | undefined,
    context: ITransactionContext): Promise<ReservationResult> {
    const operation = await resolveRevisedOtpOperation(authorization, this.security, context);
    const current = await challenges.findRevisedByBinding(operation, context);
    const now = new Date();
    if (operation.authorizationExpiresAt <= now) throw invalidOtp();
    if (current && !matchesRevisedOtpOperation(current, operation)) throw invalidOtp();

    if (current?.pendingDelivery && current.pendingDelivery.deliveryExpiresAt <= now) {
      if (!await challenges.expireRevised(this.condition(operation, current, now), context)) throw otpConflict();
      return { kind: "reconciled" };
    }

    const requestIdDigest = this.security.hashRevisedRequestCorrelation(operation.bindingDigest, requestId);
    const previous = current?.issueHistory.find((entry) => entry.requestIdDigest === requestIdDigest);
    if (current && previous) {
      if (previous.outcome === "accepted" && current.status === OtpStatus.ACTIVE && current.otpHash !== null &&
        current.generation === previous.generation && current.expiresAt > now && current.consumedAt === null) {
        return { kind: "result", resolution: this.acceptedReference(current) };
      }
      if (previous.outcome === "accepted") throw otpConflict();
      return { kind: "result", resolution: { response: previous.outcome === "failed" ? FAILED_RESPONSE : UNCERTAIN_RESPONSE } };
    }

    if (resendOf && (!current || current.id !== resendOf.challengeId || current.generation !== resendOf.generation)) throw invalidOtp();
    if (!resendOf && current && current.generation > 0) throw otpConflict();
    if (current && (current.pendingDelivery !== null || current.consumedAt !== null || current.status === OtpStatus.VERIFIED ||
      current.status === OtpStatus.CONSUMED || current.status === OtpStatus.INVALIDATED ||
      current.issueHistory.length >= OTP_CONFIG.MAX_ISSUE_HISTORY_ENTRIES)) throw otpConflict();

    const id = current?.id ?? randomBytes(12).toString("hex");
    const generation = current?.nextGeneration ?? 1;
    const otp = current?.status === OtpStatus.ACTIVE && current.otpHash !== null
      ? this.security.generateReplacementOtp({ ...operation, challengeId: id, generation: current.generation }, current.otpHash)
      : this.security.generateOtp();
    const candidate: RevisedOtpCandidate = {
      generation, requestIdDigest,
      dispatchOwnerDigest: this.security.hashRevisedDispatchOwner(operation.bindingDigest, id, generation, requestIdDigest, randomBytes(32).toString("hex")),
      otpHash: this.security.hashRevisedOtp(otp, { ...operation, challengeId: id, generation }),
    };
    const challenge = await this.limits.reserveRevisedCandidate(operation, now, context, (tx) => current
      ? challenges.reserveReplacement(this.condition(operation, current, now), candidate, tx)
      : challenges.reserveInitial(operation, id, candidate, now, tx));
    const pending = challenge.pendingDelivery;
    if (challenge.id !== id || !pending || pending.generation !== candidate.generation ||
      pending.requestIdDigest !== candidate.requestIdDigest || pending.dispatchOwnerDigest !== candidate.dispatchOwnerDigest ||
      pending.otpHash !== candidate.otpHash) throw otpConflict();
    // Every transaction retry constructs its own candidate. Only the committed callback
    // result crosses the transaction boundary; abandoned OTPs and owners stay private.
    return { kind: "reserved", challenge, candidate, otp };
  }

  private async dispatchRevised(reservation: DispatchReservation): Promise<ISmsDeliveryResult> {
    const { challenge, otp } = reservation;
    const deadline = challenge.pendingDelivery?.deliveryExpiresAt.getTime() ?? 0;
    const stopAt = Math.min(deadline, challenge.authorizationExpiresAt.getTime()) - FINALIZATION_RESERVE_MS;
    const remaining = stopAt - Date.now();
    if (remaining <= 0) return UNCERTAIN_DELIVERY;
    const controller = new AbortController();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const timeout = new Promise<ISmsDeliveryResult>((resolve) => {
        timer = setTimeout(() => { resolve(UNCERTAIN_DELIVERY); controller.abort(); }, remaining);
      });
      if (Date.now() >= stopAt) { controller.abort(); return UNCERTAIN_DELIVERY; }
      const send = this.sms.sendOtp({ destination: challenge.destination, purpose: challenge.purpose, otp }, controller.signal);
      // Promise.race attaches rejection handling to both operands. A late provider
      // settlement cannot cause a second finalization or unhandled rejection.
      const result = await Promise.race([send, timeout]);
      if (Date.now() >= stopAt) { controller.abort(); return UNCERTAIN_DELIVERY; }
      if (result?.outcome === "accepted" && (result.providerMessageId === null || typeof result.providerMessageId === "string")) return result;
      return result?.outcome === "failed" ? { outcome: "failed" } : UNCERTAIN_DELIVERY;
    } catch {
      controller.abort();
      return UNCERTAIN_DELIVERY;
    } finally {
      clearTimeout(timer);
    }
  }

  private async finalizeRevised(challenges: IRevisedOtpChallengeRepository, reservation: DispatchReservation,
    delivery: ISmsDeliveryResult, authorization: ResolveRevisedOtpAuthorization,
    context: ITransactionContext): Promise<DeliveryResolution> {
    const operation = await resolveRevisedOtpOperation(authorization, this.security, context);
    const current = await challenges.findRevisedByBinding(operation, context);
    const now = new Date();
    const pending = current?.pendingDelivery;
    const { challenge, candidate } = reservation;
    if (!current || !matchesRevisedOtpOperation(challenge, operation) || !matchesRevisedOtpOperation(current, operation) ||
      current.id !== challenge.id || operation.authorizationExpiresAt <= now || !pending ||
      pending.generation !== candidate.generation || pending.requestIdDigest !== candidate.requestIdDigest ||
      pending.dispatchOwnerDigest !== candidate.dispatchOwnerDigest || pending.otpHash !== candidate.otpHash ||
      (current.status !== OtpStatus.ACTIVE && current.status !== OtpStatus.PENDING_DELIVERY) || current.consumedAt !== null) {
      throw otpConflict();
    }
    const condition = this.condition(operation, current, now);
    if (pending.deliveryExpiresAt <= now) {
      if (!await challenges.expireRevised(condition, context)) throw otpConflict();
      return { response: UNCERTAIN_RESPONSE };
    }
    const deliveryCondition = { ...condition, candidateGeneration: candidate.generation,
      requestIdDigest: candidate.requestIdDigest, dispatchOwnerDigest: candidate.dispatchOwnerDigest };
    if (delivery.outcome === "accepted") {
      const promoted = await challenges.promoteCandidate(deliveryCondition, delivery.providerMessageId, context);
      if (!promoted || promoted.id !== current.id || promoted.generation !== candidate.generation ||
        !matchesRevisedOtpOperation(promoted, operation) || promoted.status !== OtpStatus.ACTIVE ||
        promoted.pendingDelivery !== null || promoted.otpHash !== candidate.otpHash || promoted.failedAttempts !== 0 ||
        promoted.expiresAt <= now || promoted.expiresAt > operation.authorizationExpiresAt ||
        promoted.expiresAt.getTime() > now.getTime() + OTP_CONFIG.VALIDITY_MS) throw otpConflict();
      return this.acceptedReference(promoted);
    }
    if (!await challenges.settleCandidateFailure(deliveryCondition, delivery.outcome, context)) throw otpConflict();
    return { response: delivery.outcome === "failed" ? FAILED_RESPONSE : UNCERTAIN_RESPONSE };
  }

  private condition(operation: RevisedBoundOtpOperation, challenge: IRevisedOtpChallenge, now: Date): RevisedOtpCondition {
    return { ...operation, id: challenge.id, expectedRevision: challenge.revision, expectedGeneration: challenge.generation, now };
  }

  private acceptedReference(challenge: IRevisedOtpChallenge): DeliveryResolution {
    return { response: { channel: OtpChannel.SMS, challengeId: challenge.id, generation: challenge.generation, delivery: "accepted" },
      validUntil: new Date(Math.min(challenge.expiresAt.getTime(), challenge.authorizationExpiresAt.getTime())) };
  }

  private publicResolution(resolution: DeliveryResolution): IRevisedOtpDeliveryDTO {
    return "validUntil" in resolution && resolution.validUntil.getTime() <= Date.now() ? UNCERTAIN_RESPONSE : resolution.response;
  }
}
