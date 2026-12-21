# Student Registration and Profile Management — API Contracts

Phase 4 approves the route families and policies below. **Provisional** marks a contract detail that still needs resolution before implementation. All paths are relative to `/api/v1`. [Business requirements](REQUIREMENTS.md) · [Database design](DATABASE_DESIGN.md)

The original Phase 4 list named 53 method/path pairs. Phase 6D revised the self-registration flow, and Phase 8 approved the historical dual-contact HTTP contracts below. Phase 9 mounts those routes when local self-registration is explicitly enabled. Phase 7.3A implements revised internal SMS OTP contracts; mobile-only registration, password recovery and phone-change HTTP endpoints remain pending. The existing `PATCH /auth/change-password` remains the supported method. The additional `POST` method remains provisional. The revised business direction is recorded in [requirements](REQUIREMENTS.md#phase-7--revised-mobile-only-registration).

## Shared HTTP contract

- Reuse the existing success envelope `{ success: true, statusCode, message, data? }` and error envelope `{ success: false, statusCode, message, errorCode, errors? }`. Reuse centralized messages and enums where applicable, and use strict Zod validation for bodies, path parameters, and queries. The payload descriptions below identify the data sent by or returned to the caller. Detailed wire shapes are provisional where the approved input leaves them unspecified. [Response types](../../../backend/src/shared/responses/api-response.ts)
- Normal access and refresh credentials use existing HttpOnly cookies. Restricted draft credentials use separate HttpOnly cookies with the applicable production Secure setting. Apply existing CSRF protection to unsafe requests. Never return password hashes, OTP hashes, refresh or draft credential hashes, or handoff token hashes. Plaintext handoff material is limited to authorized issuance and claim.
- Resolve identity and role on the server. Normal authenticated routes enforce account status and the current session security version. Staff access requires active, approved staff and authorization for the specific record or appropriate Super Admin authority. Reviewer mutations require assignment and a valid current state. Scope list queries before pagination and detail queries before returning sensitive data. **Provisional:** exact staff record-level permissions and cross-collection concurrency safeguards.
- Update complete steps with PUT, direct non-sensitive fields with PATCH, and lifecycle actions with POST. Mutations that edit a draft or profile use a revision with conditional state checks. A current revision does not replace authorization. Review and contact request concurrency tokens beyond the specified profile/draft revision checks remain provisional.
- Pagination uses `page` and `limit`, with positive integers, page 1 and limit 10 by default, and a maximum limit of 100. Lists return authorized items and page information. Exact page metadata field names remain provisional.

| Status | Meaning |
| --- | --- |
| 200 | Successful read, update, action, or deletion acknowledgement |
| 201 | Resource created |
| 400 | Invalid request fields, identifier choice, reference, or submitted step |
| 401 | Missing or invalid authentication, invalid credentials, or invalidated normal session |
| 403 | Blocked account, failed CSRF check, or insufficient role, scope, assignment, or authorization |
| 404 | Resource unavailable in the authorized lookup scope |
| 409 | Revision or state conflict, duplicate identity, or active request conflict |
| 410 | Expired draft, handoff, challenge, proof, or confirmation where the caller is entitled to know |
| 429 | Rate limit reached |
| 500 | Unexpected server failure |
| 503 | Required dependency unavailable |

The tables give route-specific success and expected outcomes alongside these common failures. Unauthenticated OTP and handoff failures must avoid disclosing another person's records or contact details.

## Auth

The existing Auth user response exposes safe account fields and supports nullable email for the enhanced schema. Login and refresh set cookies and return the user in `data`. Refresh rotates tokens. Logout and successful password change clear cookies. Existing login throttling, generic credential failures, blocked-account enforcement, and session behavior remain in place. Authentication and refresh must validate `securityVersion`. [Current router](../../../backend/src/modules/auth/presentation/routes/auth.routes.ts) · [Current controller](../../../backend/src/modules/auth/presentation/controllers/auth.controller.ts)

| Method and path | Authentication and authorization | Request | Response and restrictions |
| --- | --- | --- | --- |
| `POST /auth/register/staff` | Public | Email and password | **201** safe Auth user. Preserve strict email/password validation and global email uniqueness. **400**, **409**. |
| `POST /auth/register/student` | Public legacy compatibility endpoint | Email and password | **201** safe Auth user, using the existing account-only implementation. It does not enforce mobile OTP verification. The revised mobile-registration flag disables this compatibility endpoint. Its long-term retirement policy remains pending. **400**, **409**. |
| `POST /auth/login` | Public, rate-limited | Password and exactly one of email or phone | **200** safe Auth user and cookies. Normalize the identifier. Phone resolves only verified Students, with role derived by the server. **400**, **401**, **403**, **429**. |
| `POST /auth/refresh` | Refresh cookie | No body | **200** safe Auth user and rotated cookies. Enforce token ownership, expiry, revocation, account status, and security version. **401**, **403**. |
| `POST /auth/logout` | Existing refresh cookie if present | No body | **200** acknowledgement and cookie clearing. Preserve the existing revocation behavior. |
| `GET /auth/me` | Normal access cookie | No body | **200** safe current Auth user. **401**, **403**. |
| `POST /auth/change-password` | Normal access cookie | `currentPassword`, `newPassword` | **Provisional method.** If approved, use the existing validation, session revocation, cookie clearing, and **200** acknowledgement. **400**, **401**, **403**, **409**. |
| `PATCH /auth/change-password` | Normal access cookie | `currentPassword`, `newPassword` | Existing contract. **200** acknowledgement and cookie clearing. Enforce current password, password policy, and password reuse restrictions. **400**, **401**, **403**, **409**. |

## Complete-step payloads

Use typed personal details, addresses, and vehicle class identifiers from the approved database design. Personal details use a strict calendar `YYYY-MM-DD` birth date and valid reference values. Addresses validate the full Kerala Master Data hierarchy or a supported manual Indian address outside Kerala. When offered, `sameAsPresentAddress` is an instruction to copy an independent permanent address without residence duration. It is never persisted as a link. Vehicle class IDs must be active, valid and nonduplicate for new selections. The server controls completion flags and preserves historical approved references.

A complete-step request contains the complete data for that step and `revision`. Responses expose the safe updated draft or profile and resulting revision. The phone step accepts the proposed mobile and revision, normalizes the mobile to canonical E.164, and never sets ownership or reserves a verified login identifier.

## Self-registration drafts

The following table describes the existing feature-flagged legacy dual-contact routes. The revised mobile-only registration implementation is documented in the Phase 7.5 section below.

All `current` routes derive the draft from the restricted session. `SELF_REGISTRATION` permits contact verification. `CONTACT_VERIFIED_REGISTRATION` permits profile completion and activation. Missing, invalid, expired, and revoked credentials return **401**. A valid restricted credential with insufficient scope returns **403**. Staff handoff continues to use `HANDOFF_VERIFICATION` and `STUDENT_REGISTRATION` in the planned staff workflow.

The `driveflow_draft_session` cookie is HttpOnly, SameSite=Lax, and Secure in production. It uses the API prefix as its path and expires with the restricted session, bounded by draft expiry. Successful dual-contact verification rotates it. Successful activation clears it using the same cookie options. Restricted credentials stay separate from normal Auth. Contact-verified sessions can access the existing read-only registration dropdowns, geographical references, and PIN-code lookup. Master Data administration retains its normal authorization.

| Method and path | Authentication | Request | Response and restrictions |
| --- | --- | --- | --- |
| `POST /students/drafts` | Public | `email`, `phone` | **201** safe draft and contact-only restricted cookie. Normalize both contacts and apply abuse controls. |
| `GET /students/drafts/current` | Restricted draft cookie | No body | **200** safe state and revision. Verified access also receives contacts, saved profile data, and the opaque `captchaBinding`. |
| `POST /students/drafts/current/contacts/send` | Contact-only restricted cookie | `revision` | **200** with separate `email` and `sms` results. Each includes `channel`, `delivery` (`accepted` or `failed`), and `challengeId` where available. **409**, **429**. |
| `POST /otp/resend` | Contact-only restricted cookie | `revision`, `challengeId` | **200** with the delivery result for the channel derived from the authorized challenge. |
| `POST /students/drafts/current/contacts/verify` | Contact-only restricted cookie | `revision`, `email: { challengeId, otp? }`, `sms: { challengeId, otp? }` | **200** with `complete`, `emailVerified`, and `smsVerified`. Supply both codes initially. A current companion proof allows its code to be omitted on retry. Full verification atomically consumes both proofs, rotates the cookie, and returns `draft`. |
| `PUT /students/drafts/current/personal-details` | Contact-verified cookie | `revision`, `personalDetails` | **200** updated draft. **400**, **409**. |
| `PUT /students/drafts/current/addresses` | Contact-verified cookie | `revision`, `presentAddress`, `permanent: { sameAsPresentAddress, address? }`. Supply `address` when the flag is false. | **200** updated draft. **400**, **409**. |
| `PUT /students/drafts/current/vehicle-classes` | Contact-verified cookie | `revision`, `selectedVehicleClassIds` | **200** updated draft. **400**, **409**. |
| `POST /students/drafts/current/activate` | Contact-verified cookie | `revision`, `password`, `passwordConfirmation`, `captchaToken` | **201** with `activated: true` and `loginRequired: true`. Verify CAPTCHA server-side, then atomically create the account and profile, revoke draft sessions, and scrub redundant personal information. **400**, **403**, **409**, **503**. |
| `DELETE /students/drafts/current` | Restricted draft cookie | **Provisional.** Revision precondition with transport pending. | Planned cancellation acknowledgement. |

Within the legacy dual-contact flow, Phase 6D superseded the former phone-only edit and proof-at-activation contract. Pre-verification contact corrections must advance the changed channel's binding and invalidate its old challenge while preserving the unchanged channel. Exact correction and restart paths remain provisional. Elevated profile contacts are read-only. Authorization expires with the restricted session, no later than 24 hours or draft expiry. The profile page does not require a still-live OTP.

### CAPTCHA and partial failures

Activation verifies Turnstile before the retriable transaction. Use the widget action `student_registration_activation` and pass the authorized draft's `captchaBinding` as widget `cData`. The server checks both values and the configured hostname, rejects invalid, expired, or replayed tokens, and fails closed when verification is unavailable. The final write requires the current session and draft revision. Local replay protection is process-scoped. Production enablement requires shared atomic replay protection. The separate OTP-dispatch CAPTCHA action remains planned. [Cloudflare server-side validation](https://developers.cloudflare.com/turnstile/get-started/server-side-validation/)

Persist delivery and verification results independently. If a provider fails, the other channel can still complete its own verification. Resend only that channel through the shared OTP surface, subject to existing limits. A resend cannot disturb the other challenge. OTP values are excluded from responses. Provider calls run outside database transactions, and external delivery is never repeated by a transaction retry.

## Staff-assisted drafts

The staff draft routes use normal authenticated cookies and active, approved staff with record-level authorization or appropriate Super Admin authority. Reissue a handoff only before secure claim. Staff may not edit after secure student claim or obtain the student's password, restricted credential, or normal session.

| Method and path | Request | Response and restrictions |
| --- | --- | --- |
| `POST /students/staff/drafts` | Start a staff-assisted draft. Derive creator from Auth. | **201** safe draft and revision. |
| `GET /students/staff/drafts` | Pagination query | **200** authorized paginated draft summaries. **400** for invalid query. |
| `GET /students/staff/drafts/:draftId` | Authorized draft ID | **200** safe draft detail. **404**, **410**. |
| `PUT /students/staff/drafts/:draftId/personal-details` | Authorized draft ID, complete personal details and revision | **200** updated draft. Editable before secure claim. **400**, **409**, **410**. |
| `PUT /students/staff/drafts/:draftId/addresses` | Authorized draft ID, complete addresses and revision | **200** updated draft. Editable before secure claim. **400**, **409**, **410**. |
| `PUT /students/staff/drafts/:draftId/vehicle-classes` | Authorized draft ID, complete vehicle class selection and revision | **200** updated draft. Editable before secure claim. **400**, **409**, **410**. |
| `PUT /students/staff/drafts/:draftId/phone` | Authorized draft ID, proposed mobile and revision | **200** updated draft. Staff proposes the number. Student verifies ownership. **400**, **409**, **410**. |
| `POST /students/staff/drafts/:draftId/handoff` | Authorized draft ID and revision | **200** authorized handoff material with expiry information. Allow issuance or reissue before secure claim. **409**, **410**. |
| `DELETE /students/staff/drafts/:draftId` | Authorized draft ID and revision precondition. Exact transport is provisional. | **200** cancellation acknowledgement. Allowed for an eligible unclaimed draft. **409**, **410**. |
| `POST /students/drafts/handoff/claim` | Student presents valid handoff material. Exact credential transport is provisional. | **200** restricted OTP-verification access only. No personal details. After independent verification, rotate the credential to the student registration scope. **401**, **409**, **410**. Proof continuity across rotation is provisional. |

## Shared OTP

Authorize the purpose and operation through normal Auth or the applicable restricted draft scope. The server derives the subject and destination from the authorized context and binds proof to the exact operation. Client-provided role, destination, or subject does not establish authority. Read the approved delivery, expiry, resend, recovery, challenge, and aggregate rate limits in the [OTP policy](DATABASE_DESIGN.md#otp-policy-and-retention). Return safe challenge metadata only. The public OTP surface has no proof consumption endpoint.

| Method and path | Request | Response and restrictions |
| --- | --- | --- |
| `POST /otp/generate` | Allowed purpose and necessary operation context | **Planned historical contract.** Intended **201** safe challenge metadata including `challengeId`. Validate eligibility and reserve sends within the approved limits. **400**, **401**, **403**, **409**, **429**, **503**. Not a mounted standalone generation endpoint. |
| `POST /otp/resend` | `challengeId` and, for the mounted registration flow, `revision` | **200** safe metadata for the resulting challenge. Reauthorize context and enforce resend cooldown, recovery, and limits. Phase 9 mounts the restricted self-registration flow. Other OTP purposes remain planned. |
| `POST /otp/verify` | `challengeId` and six-digit OTP as a string | **Planned historical contract.** Intended **200** `{ challengeId, verified, proofExpiresIn }` on success. Enforce challenge and aggregate attempts, bound operation, and expiry. **400**, **401**, **403**, **404**, **409**, **410**, **429**. Not a mounted standalone verification endpoint. |

For dual-contact self-registration, the batch contact actions orchestrate these same per-channel policies. Shared resend derives channel from the authorized challenge and can affect only that channel. Shared verification cannot elevate a draft session on its own. Shared generation must respect the same draft, purpose and dispatch protection as batch send.

### Implemented revised internal OTP contracts

Phase 7.3A implements generation-aware use cases for `STUDENT_REGISTRATION`, `FORGOT_PASSWORD` and `CHANGE_PHONE_NUMBER`. These are internal application contracts. The issue request carries a request correlation identifier; resend and verification use a challenge reference containing challenge ID and generation. Verification also takes the six-digit OTP string. Accepted revised delivery results contain the safe reference and SMS channel. Failed and uncertain results contain no usable challenge reference. Verification returns safe generation-specific proof metadata with remaining validity.

The trusted application resolver derives authorization fields and client IP from the parent operation and trusted request context. It must fence the revocable dependencies within the caller-owned transaction, including each retry. It must reject stale, expired or revoked authorization. Proof consumption remains internal and atomic with the authorized business operation. Internal binding digests, request/dispatch ownership digests, OTP hashes and raw authorization state are excluded from public responses. [Internal DTOs](../../../backend/src/modules/otp/application/dto/otp.dto.ts) · [Revised policy](DATABASE_DESIGN.md#revised-otp-policy)

### Revised workflow HTTP integration

| Workflow | Contract status |
| --- | --- |
| Mobile-only student registration (7.5) | Implemented and developer-verified. Mobile authorization and verification, read-only verified contact, unified form validation, password creation, CAPTCHA and atomic submission are documented below. |
| Course packages and admission (7.4/7.6) | Course management and price-private Student selection are implemented and developer-verified. Payment confirmation and admission approval are implemented in Phase 7.6, pending developer verification. |
| Password recovery (7.11A) | Define eligible parent recovery authorization, OTP proof and credential lifecycle. |
| Mobile-number change (7.11B) | Define the authorized change/restart lifecycle, verification and approval requirements. |

No revised workflow paths or public request/response schemas are finalized here. The historical shared OTP and draft route tables remain compatibility references. The revised HTTP surface and parent integrations await their own approval phases.

## Student profile

These routes require a normal session for the owning Student. `INCOMPLETE` and `REJECTED` allow registration edits. `PENDING` and `UNDER_REVIEW` are read-only. `APPROVED` allows the direct field update below and uses change requests for sensitive fields.

| Method and path | Request | Response and restrictions |
| --- | --- | --- |
| `GET /students/me/profile` | No body | **200** safe owning profile and revision. **404** if unavailable. |
| `PUT /students/me/personal-details` | Complete personal details and revision | **200** updated profile in an editable registration state. **400**, **409**. |
| `PUT /students/me/addresses` | Complete addresses and revision, optionally `sameAsPresentAddress` | **200** updated profile in an editable registration state. **400**, **409**. |
| `PUT /students/me/vehicle-classes` | Complete selections and revision | **200** updated profile in an editable registration state. **400**, **409**. |
| `PATCH /students/me/profile` | Revision and a subset of qualification, blood group, landline, and emergency contact | **200** updated approved profile. Reject sensitive changes and unknown fields. **400**, **409**. |
| `POST /students/me/phone/confirm` | Bound verified `challengeId` and revision for first-time attachment | **Provisional.** Intended **200** safe updated profile/account information. Confirm first-time destination capture and proof binding before enabling the mutation. Never use this route to replace an effective mobile outside review. **400**, **403**, **409**, **410**. |
| `POST /students/me/submit` | Intended revision-based submit action | **Disabled until Documents integration.** Once enabled, intended **200** submitted state after validating the complete registration, verified mobile, and required documents. Before integration there is no successful state transition. The exact disabled-route response remains provisional. |

## Staff student review

`studentId` is the permanent student profile ID. Staff routes require normal authentication, active and approved staff, and record-level authorization, or appropriate Super Admin access. Admin routes require Super Admin. Starting review assigns the reviewer. Subsequent decisions require the authorized assigned reviewer, and only Super Admin may reassign with an audit reason. Review actions require the expected state and revision.

| Method and path | Request | Response and restrictions |
| --- | --- | --- |
| `GET /students/staff/students` | `page`, `limit`, `search`, `verificationStatus`, `accountStatus`, `sortOrder` | **200** authorized paginated profiles. Default page 1, limit 10, max limit 100, default sort order `desc`. Validate enum filters and `asc` or `desc`. Exact search and sort field semantics remain provisional. **400**. |
| `GET /students/staff/students/:studentId` | Authorized profile ID | **200** safe profile and review detail. **404**. |
| `POST /students/staff/students/:studentId/review/start` | Revision | **200** assigned review in `UNDER_REVIEW` from `PENDING`. **403**, **404**, **409**. |
| `POST /students/staff/students/:studentId/review/approve` | Revision | **200** approved profile from `UNDER_REVIEW`, with audited decision. **403**, **404**, **409**. |
| `POST /students/staff/students/:studentId/review/reject` | Reason and revision | **200** rejected profile from `UNDER_REVIEW`, with audited decision. **400**, **403**, **404**, **409**. |
| `POST /students/admin/students/:studentId/review/reassign` | `reviewerId`, reason, revision | **200** updated active assignment and audit event. Validate the replacement reviewer. **400**, **403**, **404**, **409**. |
| `PATCH /students/admin/students/:studentId/account-status` | Target account status for block or unblock | **200** safe updated status. Auth owns the mutation. This does not change verification status or release verified mobile ownership. Account mutation preconditions remain provisional. **400**, **403**, **404**, **409**. |

## Profile change requests

Student routes require a normal session for the owning approved Student. Staff routes enforce record access and assignment as in student review. Only Super Admin may reassign. Permit one active request per profile. Preserve the effective approved data and canonical approval status while review is pending. Email replacement is deferred.

- Ordinary creation takes `requestType`, typed `changes` with `field` and `proposedValue`, `reason`, and `revision`. Derive previous values on the server and validate the sensitive-field allowlist.
- Mobile replacement creation takes `requestType`, `proposedPhone`, `currentPassword`, `reason`, and `revision`, with initial verification before staff review. **Provisional:** exact initial proof fields, destination binding, and when proof is validated or consumed. Keep this path gated until the workflow is resolved.
- Authorized mobile replacement enters `AWAITING_CONFIRMATION`. The final confirmation requires current password and a fresh verified `challengeId` for the exact authorized replacement. Atomically consume proof, replace the contact, increment the security version, revoke sessions, and record the outcome. Require fresh login. Enforce confirmation expiry and stale-state checks.

| Method and path | Request | Response and restrictions |
| --- | --- | --- |
| `POST /students/me/change-requests` | Ordinary or mobile replacement creation payload above | **201** safe `PENDING` request. **400**, **403**, **409**, **410** where proof applies. |
| `GET /students/me/change-requests` | Pagination query | **200** owning Student's paginated requests. **400** for invalid query. |
| `GET /students/me/change-requests/:requestId` | Owned request ID | **200** safe request detail. **404**. |
| `POST /students/me/change-requests/:requestId/cancel` | Owned request ID. Exact concurrency token is provisional. | **200** cancelled request from `PENDING` only. **404**, **409**. |
| `POST /students/me/change-requests/:requestId/confirm-contact` | `currentPassword` and fresh verified `challengeId` | **200** safe applied request or acknowledgement with session clearing. Only eligible authorized mobile requests in `AWAITING_CONFIRMATION`. **400**, **401**, **403**, **404**, **409**, **410**. |
| `GET /students/staff/change-requests` | Pagination query | **200** authorized paginated requests. **400** for invalid query. |
| `GET /students/staff/change-requests/:requestId` | Authorized request ID | **200** safe request and review detail. **404**. |
| `POST /students/staff/change-requests/:requestId/review/start` | Authorized request ID and concurrency precondition | **200** assigned `UNDER_REVIEW` request from `PENDING`. **403**, **404**, **409**. |
| `POST /students/staff/change-requests/:requestId/review/approve` | Authorized request ID and concurrency precondition | **200** applied ordinary change or authorized contact request in `AWAITING_CONFIRMATION`. Reject stale changes with audited reason and require resubmission. **403**, **404**, **409**. |
| `POST /students/staff/change-requests/:requestId/review/reject` | Reason and concurrency precondition | **200** rejected request from `UNDER_REVIEW`. **400**, **403**, **404**, **409**. |
| `POST /students/admin/change-requests/:requestId/review/reassign` | `reviewerId`, reason, and concurrency precondition | **200** updated active assignment and audit event. Validate reviewer eligibility. **400**, **403**, **404**, **409**. |

## Provisional implementation contracts

| Unresolved detail | Affected surface |
| --- | --- |
| First-time mobile capture and OTP destination binding | Shared OTP and `/students/me/phone/confirm` |
| Initial verification proof for a mobile replacement before review | Shared OTP and change request creation |
| Handoff proof binding across credential rotation | Handoff claim, OTP verification, and activation |
| Record-level staff authorization | Staff drafts, profile lists and detail, and change requests |
| Cross-collection authorization concurrency | Claim, OTP use, review, contact changes, and account status |
| Review request concurrency tokens and stale-state handling | Request lifecycle operations and profile review actions |
| Existing password-change method versus supplied method | Preserve `PATCH`. Approval is needed before adding `POST`. |
| Disabled submission response | Final submission stays disabled until Documents integration. |

## Phase 7.5 mobile-first API

Implemented and developer-verified. Live frontend registration and production deployment remain pending. All paths below use the prefix `/api/v1/students/mobile-registration`. Responses use the existing success/error envelope. Mutations require the configured trusted Origin CSRF policy and strict bodies. Responses are `Cache-Control: no-store`. The restricted HttpOnly `driveflow_draft_session` cookie uses the existing `/api/v1` path and environment-specific Secure/SameSite policies. It is established at start and replaced at verification/restart, never returned in JSON. Normal Auth remains independent.

| Method and suffix | Scope | Body or query | Success data |
| --- | --- | --- | --- |
| POST (root) | Public | `{phone}` | 201 draft state and restricted cookie |
| GET (root) | Either revised scope | Empty query | 200 draft state |
| POST `/otp/issue` | MOBILE_VERIFICATION | `{revision,requestId,captchaToken}` | 200 delivery result |
| POST `/otp/resend` | MOBILE_VERIFICATION | `{revision,requestId,captchaToken,challengeId,generation}` | 200 delivery result |
| POST `/otp/verify` | MOBILE_VERIFICATION | `{revision,challengeId,generation,otp}` | 200 verified draft state and rotated cookie |
| POST `/restart` | Either revised scope | `{revision,phone}` | 200 cleared state and replacement cookie |
| PUT `/personal-details` | MOBILE_VERIFIED_REGISTRATION | `{revision,personalDetails}` (existing details contract) | 200 draft state |
| PUT `/addresses` | MOBILE_VERIFIED_REGISTRATION | `{revision,presentAddress,permanent}` (existing addresses contract) | 200 draft state |
| GET `/courses` | MOBILE_VERIFIED_REGISTRATION | Optional positive integer `page`, `limit` | 200 `{items,page,limit,total,totalPages}` |
| PUT `/course` | MOBILE_VERIFIED_REGISTRATION | `{revision,id,version}` | 200 draft state |
| POST `/submit` | MOBILE_VERIFIED_REGISTRATION | `{revision,password,passwordConfirmation,captchaToken}` | 201 `{activated:true,loginRequired:true}`, clears restricted cookie |

Draft state includes `id`, `revision`, `expiresAt`, `mobileVerified`, `captchaBinding`. Verified state additionally includes `phone`, `personalDetails`, `presentAddress`, `permanentAddress` and nullable `selectedCourse:{id,version}`. Dates of birth use YYYY-MM-DD. OTP delivery is `{channel:"SMS",delivery:"accepted",challengeId,generation}` or `{channel:"SMS",delivery:"failed"|"uncertain"}`. UUID request IDs correlate one dispatch; OTPs are six-character strings preserving leading zero. CAPTCHA actions are `student_registration_otp` and `student_registration_activation`, with the current opaque `captchaBinding` supplied as cdata. Obtain fresh CAPTCHA authorization for each dispatch or submission attempt.

Course items contain only `{id,version,includesTheory,vehicleClasses:[{id,label}]}` where every label is controlled non-null text. Eligible packages contain only active, existing vehicle classes with recognized codes LMV, MCWG, MCWOG or TRANS. Unidentified packages are excluded before pagination and total counting. Selection and final submission revalidate authoritative reference eligibility and return `COURSE_PACKAGE_UNAVAILABLE` on an ineligible Course. No arbitrary Course names, codes, descriptions, private prices or snapshot data are returned. Selection conflicts require refresh and explicit reselection. Verified registration may use eligible Master Data dropdown/postal reads except the raw vehicle-class route. The legacy dual-contact routes and legacy email-only Student registration endpoint are unavailable while revised registration is enabled. Pending normal Student accounts may log in and restore Auth sessions but cannot access Master Data. Error responses use HTTP 400 `VALIDATION_ERROR` or `OTP_INVALID`, 401 `AUTHENTICATION_ERROR`, 403 `AUTHORIZATION_ERROR` or `CSRF_VALIDATION_FAILED`, 404 `RESOURCE_NOT_FOUND` for disabled routes or `COURSE_PACKAGE_NOT_FOUND` for a missing submission Course, 409 `DUPLICATE_RESOURCE` for stale revision/duplicate registration, `OTP_CONFLICT`, `COURSE_PACKAGE_VERSION_CONFLICT` or `COURSE_PACKAGE_UNAVAILABLE`, 410 `OTP_EXPIRED`, 429 `RATE_LIMIT_EXCEEDED` and 503 `EXTERNAL_SERVICE_UNAVAILABLE`. Failed or uncertain SMS delivery must not be automatically retried.

## Phase 7.6 — Admission and payment HTTP contracts

These implemented routes are gated by `ADMISSION_PAYMENTS_ENABLED`, which defaults to false. All paths are relative to the existing API prefix. Authenticated active and approved Staff/Super Admin may use staff routes; admin routes require Super Admin. Student own routes use verified normal Auth identity and retain access for pending and rejected students. Existing CSRF, response and error conventions apply. Financial responses are no-store.

| Method | Path | Access |
| --- | --- | --- |
| GET | /admissions | Staff |
| GET | /admissions/:id | Staff |
| POST | /admissions/:id/review/start | Staff |
| POST | /admissions/:id/review/approve | Staff |
| POST | /admissions/:id/review/reject | Staff |
| POST | /admissions/:id/reopen | Admin |
| POST | /admissions/legacy/:userId/terms | Admin |
| GET | /students/me/admission | Student own |
| POST | /admissions/:id/payment-receipts | Staff, admin for correction |
| POST | /admissions/:id/payments | Staff |
| GET | /admissions/:id/payments | Staff |
| GET | /admissions/:id/payment-summary | Staff |
| POST | /payments/:id/corrections | Admin |
| GET | /payments/:id/corrections | Admin |
| GET | /payments/:id/receipt | Owner or authorized Staff/Admin |
| GET | /payment-receipts/:id | Owner or authorized Staff/Admin |
| GET | /students/me/payment-summary | Student own |
| GET | /students/me/payments | Student own |

Review actions require positive `revision`, with mandatory reason for reject/reopen. Legacy terms completion accepts `terms` and `reason`, bound to the historical agreed fee. Historical zero reconciliation is deferred and has no mounted route. Upload requires a `purpose` query parameter (PAYMENT or CORRECTION), then multipart `receipt`, `operationId` (UUID) and matching `purpose`. This permits target and purpose authorization before multipart processing. Payment confirmation accepts `amountMinor`, CASH/UPI `method`, ISO calendar `paymentDate`, `receiptId` and `operationId`. Correction also requires `expectedRevision` and `reason`. List queries accept page and limit. Receipt retrieval redirects to short-lived private delivery after authorization. No raw storage metadata or public price information is returned.

Status summaries expose locked total, minimum advance, effective paid amount, balance, required amount, shortfall, financial-state-known and eligibility signals. Unknown legacy amounts remain null and financial mutations requiring a known balance are denied. `approvalOrigin` distinguishes historical approval from revised approval, with unknown historical actors and timestamps preserved. Eligibility summaries expose `attendanceProgressKnown: false` and an advance-only basis; they are preliminary until authoritative attendance integration. Payment confirmation replay returns the current effective payment representation, including any later correction. Admission status is canonical Auth verification status. Full review and payment history is private to authorized accounts. Historical payment flags are preserved without deriving an opening balance. The Student payment projection confirmation actor/time identifies the latest original confirmation, while correction actor/time remains in the immutable correction history. Production approval remains closed pending mandatory documents. Frontend and live provider integration remain pending.
