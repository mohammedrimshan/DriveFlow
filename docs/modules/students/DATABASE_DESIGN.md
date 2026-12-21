# Student Registration and Profile Management — Database Design

## Phase 3.1 — Collection Boundaries and Ownership

Phase 3.1 is approved. These historical decisions define collection boundaries, ownership, and workflow coordination. The revised OTP persistence section records the subsequent Phase 7.3A implementation. See the [business requirements](REQUIREMENTS.md).

### Existing collections

| Collection | Owner |
| --- | --- |
| `users` | Auth |
| `sessions` | Auth |
| `master_data` | Master Data |
| `locations` | Master Data |

### Approved planned collections

| Collection | Owner |
| --- | --- |
| `student_profiles` | Students |
| `student_registration_drafts` | Students |
| `registration_draft_sessions` | Students |
| `profile_change_requests` | Students |
| `otp_challenges` | OTP |
| `otp_rate_limits` | OTP |

The consolidated design has four existing and six planned collections. Steps 3.7–3.10 resolve the physical storage choices for draft sessions and OTP rate limits.

Restricted draft credentials must remain logically separate from normal authenticated sessions. Aggregate OTP rate-limit state must remain logically independent of individual challenges.

### Collection relationships

The diagram labels each collection with its owner. Each challenge references exactly one subject through `subjectType` and `subjectId`. The three subject edges show alternatives. An OTP limit record belongs to its scope and limit type and can span multiple challenges. Master Data reference edges group the country, hierarchy, qualification, and vehicle class references described below.

```mermaid
erDiagram
    USERS["users (Auth)"] ||..o{ SESSIONS["sessions (Auth)"] : authenticates
    USERS ||..o| STUDENT_PROFILES["student_profiles (Students)"] : owns
    USERS |o..o{ STUDENT_PROFILES : registers
    USERS |o..o{ STUDENT_REGISTRATION_DRAFTS["student_registration_drafts (Students)"] : creates
    USERS |o..o| STUDENT_REGISTRATION_DRAFTS : activated_from
    STUDENT_REGISTRATION_DRAFTS ||..o{ REGISTRATION_DRAFT_SESSIONS["registration_draft_sessions (Students)"] : grants
    STUDENT_PROFILES ||..o{ PROFILE_CHANGE_REQUESTS["profile_change_requests (Students)"] : receives
    USERS ||..o{ PROFILE_CHANGE_REQUESTS : requests
    USERS |o..o{ OTP_CHALLENGES["otp_challenges (OTP)"] : user_subject
    STUDENT_REGISTRATION_DRAFTS |o..o{ OTP_CHALLENGES : draft_subject
    PROFILE_CHANGE_REQUESTS |o..o{ OTP_CHALLENGES : change_subject
    MASTER_DATA["master_data (Master Data)"] }o..o{ STUDENT_PROFILES : references
    MASTER_DATA }o..o{ STUDENT_REGISTRATION_DRAFTS : references
    LOCATIONS["locations (Master Data)"] }o..o{ STUDENT_PROFILES : references
    LOCATIONS }o..o{ STUDENT_REGISTRATION_DRAFTS : references
    LOCATIONS |o..o{ LOCATIONS : parent_of
    OTP_RATE_LIMITS["otp_rate_limits (OTP)"]
```

### Canonical ownership

| Module | Owns |
| --- | --- |
| Auth | Account identity, login email and mobile, password hash, account status, verification status, contact verification flags, and normal authenticated sessions |
| Students | Personal details, residential addresses, vehicle class selections, registration progress, pre-activation drafts, restricted draft access, registration review history, and sensitive profile change requests |
| OTP | Verification challenges, purpose-bound ownership proof, and aggregate request and attempt limits |
| Master Data | Qualifications, vehicle classes, and geographical reference records |

Applicant email and login email are the same canonical email. Primary mobile and verified login mobile are the same canonical number. Student profiles do not duplicate canonical email, mobile, or verification status.

### Approved workflow architecture

#### Dual-contact self-registration

1. Start a restricted draft with the canonical proposed email and Indian mobile.
2. Dispatch independently bound email and SMS challenges. Store partial success per challenge and retry only the affected channel.
3. Atomically consume both current proofs, record the session-bound contact authorization and rotate the restricted credential.
4. Complete the profile, create and confirm the password, and verify CAPTCHA server-side outside the database transaction.
5. Revalidate the draft revision, current grant, both contacts and steps. Create the Auth user and Student profile, deactivate draft access and scrub draft PII atomically. Continue to normal login.

The earlier email-first and mobile-only designs are historical. The existing public email-only Auth registration stays compatible. Staff-assisted changes require separate approval.

#### Staff-assisted registration

1. Authorized staff creates and prepares the draft.
2. The student independently verifies mobile ownership and sets their own password.
3. Atomically activate the user account and permanent student profile.
4. Authorized staff and the student can upload documents, subject to authorization and Documents module integration.
5. The student personally confirms and submits the registration.

Account activation and profile approval are separate events. Final submission remains disabled until the Documents module is integrated.

Email OTP has a provider-independent contract, with opt-in SMTP settings and development and test simulations. Production requires a valid SMTP configuration. SMS remains provider-independent. The historical provider review preferred a genuine recurring free production quota and considered MSG91 as an unconfirmed candidate. The current roadmap selects 2Factor for the pending production adapter in Phase 7.3B. Production has no mock or automatic paid fallback.

### Architectural constraints

- The Students application layer coordinates onboarding, activation, and review through narrow Auth, OTP, and Master Data contracts.
- Each module owns writes to its collections. Avoid circular dependencies between Auth and Students.
- Keep Mongoose-specific transaction types out of domain code.
- Activation must be atomic, concurrency-safe, and retry-safe.
- Existing approved profile information remains effective during sensitive change requests.
- Existing Student accounts without profiles require a compatibility strategy.

## Phase 3.2 — User Schema Enhancement

Step 3.2 is approved as a design. Auth remains the canonical owner of account identity, credentials, contact information, and verification flags.

### User entity

| Field | Type |
| --- | --- |
| `id` | `string` |
| `email` | `string \| null` |
| `phone` | `string \| null` |
| `passwordHash` | `string` |
| `role` | `UserRole` |
| `accountStatus` | `AccountStatus` |
| `verificationStatus` | `VerificationStatus` |
| `isEmailVerified` | `boolean` |
| `isPhoneVerified` | `boolean` |
| `securityVersion` | `number`, initially 1 |
| `lastLoginAt` | `Date \| null` |
| `createdAt` | `Date` |
| `updatedAt` | `Date` |

Email changes from `string` to `string | null`. Step 3.11 adds `securityVersion`; all other existing user fields are retained.

### Auth session entity

Keep the current session identifier (string `_id` in persistence), `userId`, `refreshTokenHash`, `expiresAt`, nullable `revokedAt`, and timestamps. Add numeric `securityVersion` bound to the credential snapshot actually verified during login. Loading a newer account version after password verification must never upgrade the session. Verify the exact session schema and indexes again during implementation. [Current session model](../../../backend/src/modules/auth/infrastructure/models/session.model.ts)

### Account invariants

- Staff and Super Admin accounts require a valid email and password hash.
- Student accounts require at least one eligible login identifier. Mobile-only permanent Student accounts require a verified mobile and a password hash. Mobile-only students set their password after successful OTP verification.
- Mobile login is restricted to verified Student accounts. Unverified mobile numbers do not permanently reserve login identifiers. Blocked Student accounts retain verified mobile ownership.
- A true contact verification flag requires a valid corresponding contact and proof bound to that exact value. A replacement requires its own proof.
- Every authorized write must preserve at least one eligible login identifier and validate the resulting account state across fields. Mongoose update validators alone are insufficient.

### Normalization

- **Email.** Trim and lowercase, store absent email as `null`, reject invalid or empty values, and preserve global uniqueness across roles.
- **Mobile.** Accept Indian 10-digit and `+91` formats with supported spaces and hyphens and normalize to canonical E.164. Reject ambiguous prefixes, extensions, invalid or non-Indian numbers, and non-string input. Apply the same normalization in registration, login, OTP verification, and contact replacement. Ownership requires separate verification.

### Login identifier indexes

| Approved design | Included values |
| --- | --- |
| Partial unique index on `email` | String email values across roles |
| Partial unique index on `phone` | String phone values for Student accounts with verified mobile ownership |

Step 3.10 approves these indexes in the design. Removing the existing schema-level unique email option does not remove the legacy database index. Step 3.12 describes the controlled replacement strategy. Actual database compatibility must be verified before rollout.

### Authentication design direction

- Preserve `POST /api/v1/auth/login`. Require a password and exactly one identifier, email or phone.
- Keep email lookup global and `findByEmail` input non-null. Preserve existing email authentication without requiring email verification.
- Introduce a narrow verified Student mobile lookup. Server-owned predicates enforce Student role and verified phone. Reject client-supplied role for identity resolution.
- Both login methods use the existing password verification, blocked-account enforcement, and session creation. Preserve login throttling and use generic invalid credential errors.
- Auth response types support `email: null`. Keep strict email registration and a separate proof-gated mobile activation operation.

See [API contracts](API_CONTRACTS.md) for the Phase 4 contracts and Phase 6D revisions.

### Contact replacement

- Require current password confirmation and verify ownership of the exact replacement contact.
- Follow the sensitive-change review policy and keep the current effective contact while the replacement is pending.
- Auth applies authorized replacements through narrow operations that enforce uniqueness, guard against stale or concurrent writes, and update the contact and verification flag consistently.
- Successful replacement revokes all existing authenticated sessions and requires fresh login.
- Release the previous mobile only after successful authorized replacement. Blocking an account preserves verified mobile ownership.

Step 3.9 defines the request lifecycle, Step 3.8 defines proof lifetime, and Step 3.11 defines the atomic contact replacement boundary. Exact safeguards for in-flight login and refresh remain an implementation question.

### Compatibility and implementation impact

- User entity, model, mapper, and repository contracts.
- Account registration use cases, DTOs, and validators.
- Login use case, DTO, and validator.
- Auth response DTO and mapper.
- Controller, routes, and dependency injection wiring.
- Error enums, duplicate-key handling, and rate limiting.
- Admin seeder and admin scripts.
- Database index configuration and test database setup.
- Existing Auth and database integration tests.

Preserve existing user IDs, password hashes, email authentication behavior, and eligible valid sessions during rollout. Step 3.12 defines missing-profile initialization. Legacy phone values require ownership proof before they can be marked verified.

Regression coverage must include nullable email, mobile authentication, cross-role email uniqueness, invalid account states, blocked accounts, and concurrent verified-mobile assignments.

## Steps 3.3–3.6 — Student profiles and registration data

### Student profile entity

Each permanent profile belongs to exactly one Student user. A user can have at most one profile. Auth owns credentials, primary contacts, account status, and canonical verification status.

| Field | Type or constraint |
| --- | --- |
| `id`, `userId` | Identifiers |
| `registrationSource` | `SELF`, `STAFF_ASSISTED`, or `LEGACY` |
| `registeredBy` | `string \| null` |
| `personalDetails` | `IStudentPersonalDetails \| null` |
| `presentAddress` | `IStudentPresentAddress \| null` |
| `permanentAddress` | `IStudentAddress \| null` |
| `selectedVehicleClassIds` | `string[]` |
| `registrationProgress` | Server-controlled booleans `personalDetailsCompleted`, `addressDetailsCompleted`, and `vehicleClassesCompleted` |
| `reviewInformation` | `IStudentReviewInformation \| null` with `submittedAt`, `assignedReviewerId`, `reviewStartedAt`, `reviewedByUserId`, `reviewedAt`, `reviewedRevision`, `rejectionReason`, and append-only `history` |
| `revision` | Number, initially 1 |
| `createdAt`, `updatedAt` | Timestamps |

`IStudentPersonalDetails` includes `firstName`, nullable `middleName` and `lastName`, `relationshipType`, `relatedPersonName`, `gender`, `dateOfBirth`, nullable `placeOfBirth`, `countryOfBirthId`, `qualificationId`, `bloodGroup`, and nullable `landlineNumber`, `emergencyContactNumber`, `identificationMark1`, and `identificationMark2`. Reuse existing shared enums and Master Data references. Use strict calendar validation, a `YYYY-MM-DD` API representation, and UTC-midnight persistence for `dateOfBirth`. Vehicle-class-specific eligibility remains subject to legal verification. The design sets no universal minimum age of 18.

Persist personal details and addresses as complete steps. Vehicle selections must contain valid, active, nonduplicate Master Data references. They represent registration intent without creating an enrollment or course purchase. Preserve historical approved references when options are deactivated and reject inactive options for new selections.

### Address entities

`IStudentAddress` is a discriminated union with `MASTER_DATA` and `MANUAL` modes. Both contain `countryId`, `residenceType`, `addressLine1`, `addressLine2`, `addressLine3`, and `pincode`.

| Mode | Additional fields and scope |
| --- | --- |
| `MASTER_DATA` | `stateId`, `districtId`, `subDistrictId`, `localityId` for Kerala. Validate the full location hierarchy and locality type. |
| `MANUAL` | `stateName`, `districtName`, `subDistrictName`, `localityName` for supported Indian states and union territories outside Kerala. |

`IStudentPresentAddress` also contains `residenceDuration` with years and months. Copying present address to permanent address creates an independent address value and omits `residenceDuration`.

## Step 3.7 — Registration drafts and restricted sessions

### Registration draft entity

Fields are `id`, `registrationSource`, nullable `createdByUserId`, `status`, nullable `proposedPhone`, nullable `personalDetails`, `presentAddress`, and `permanentAddress`, `selectedVehicleClassIds`, nullable `handoffInformation`, nullable `activatedUserId` and `activatedAt`, `revision`, `expiresAt`, `purgeAt`, `createdAt`, and `updatedAt`. Details and addresses reuse the profile value types.

Phase 6D adds nullable `proposedEmail`, separate `emailVerificationRevision` and `phoneVerificationRevision` counters, and nullable `verifiedContacts` containing the rotated `sessionId`, `verifiedAt`, and `expiresAt`. Partial verification lives in the per-channel challenge states. The server binds each proof to the corresponding contact revision, so changing and restoring a contact does not revive a previous proof. A change clears the elevated grant and advances only the changed channel revision. The global draft revision protects profile writes and activation. Existing drafts get empty contact authorization and must earn the new grant.

Statuses are `IN_PROGRESS`, `AWAITING_STUDENT`, `ACTIVATED`, `CANCELLED`, and `EXPIRED`. Handoff information contains `tokenHash`, `issuedByUserId`, `issuedAt`, `expiresAt`, and `consumedAt`. Handoff links alone grant no access to personal information. Drafts never store passwords, and anonymous drafts do not reserve mobile ownership.

Drafts expire after seven days. Abandoned drafts become eligible for purge at the end of validity. Activation immediately removes redundant personal information and retains minimal activated draft metadata for 24 hours. An anonymous student who loses a credential or lets it expire starts a new draft. Staff may reissue a handoff credential before secure student claim. Handoff credentials expire after 30 minutes, and staff editing ends after secure claim.

### Draft session entity

Fields are `id`, `draftId`, `credentialHash`, `scope`, `expiresAt`, nullable `revokedAt` and `lastUsedAt`, `createdAt`, and `updatedAt`. Scopes are `SELF_REGISTRATION`, `HANDOFF_VERIFICATION`, and `STUDENT_REGISTRATION`.

For self-registration, `SELF_REGISTRATION` allows contact operations only. Rotation to `CONTACT_VERIFIED_REGISTRATION` uses an atomic credential-and-scope compare-and-set and cannot extend the original session deadline. Session expiry also bounds the contact grant. The prior credential stops working immediately. Staff handoff scopes retain their existing meaning.

Use opaque random credentials and persist only hashes. Rotate credentials after handoff verification. Restricted sessions expire after 24 hours at most and cannot outlive their drafts. Use restricted HttpOnly cookies, production Secure settings, and existing CSRF protections. Normal Auth and restricted draft authentication accept only their respective credentials.

## Step 3.8 — OTP challenges and rate limits

This section retains the historical Phase 3 and Phase 6D design. The revised versioned SMS model and policy are documented in the Phase 7.3A section below. The historical models and indexes remain part of the compatibility boundary.

### OTP challenge entity

Fields are `id`, `purpose`, `channel`, `destination`, `subjectType`, `subjectId`, `bindingDigest`, nullable `otpHash`, `status`, `failedAttempts`, nullable `deliveryInformation`, `deliveryExpiresAt`, `expiresAt`, nullable `verifiedAt`, `proofExpiresAt`, and `consumedAt`, `purgeAt`, `createdAt`, and `updatedAt`. Delivery information contains `providerMessageId`, `acceptedAt`, and `failedAt`.

| Category | Values |
| --- | --- |
| Purpose | `STUDENT_ACCOUNT_ACTIVATION`, `STAFF_ASSISTED_ACTIVATION`, `PHONE_VERIFICATION`, `PHONE_CHANGE`. Reserve `EMAIL_VERIFICATION` and `PASSWORD_RESET` for future functionality. |
| Channel | `SMS`, `EMAIL` |
| Subject type | `USER`, `REGISTRATION_DRAFT`, `PROFILE_CHANGE_REQUEST` |
| Status | `PENDING_DELIVERY`, `ACTIVE`, `VERIFIED`, `CONSUMED`, `EXPIRED`, `INVALIDATED`, `LOCKED`, `DELIVERY_FAILED` |

Generate codes with cryptographically secure randomness. Store a keyed HMAC digest with a dedicated secret, compare digests in constant time, and clear hashes when no longer required. Store and log no plaintext codes. Bind challenges and proofs to the exact purpose, destination, subject, and server-generated authorized operation context. Verification and consumption are separate operations, and proofs are single-use.

### OTP rate-limit entity

Fields are `id`, `scopeType`, `scopeKey`, `limitType`, bounded `eventTimestamps: Date[]`, `cycleSendCount`, `nextAllowedAt`, `blockedUntil`, `purgeAt`, `createdAt`, and `updatedAt`. Scopes are `DESTINATION`, `SUBJECT`, and `IP_ADDRESS`. Limit types are `SEND_CYCLE`, `HOURLY_SEND`, `DAILY_SEND`, and `VERIFICATION_FAILURE`. Use keyed scope digests and atomic conditional updates. Retain records through every applicable enforcement period.

### OTP policy and retention

| Control | Approved rule |
| --- | --- |
| Code and proof | Six digits, five-minute code validity, and ten-minute proof validity |
| Delivery | 30-second pending delivery timeout. Use a provider-independent SMS service with no production mock fallback. |
| Send cycle | 60-second resend cooldown and up to four resends (five total reserved sends). The fifth reservation starts 30-minute recovery. Preserve the last valid code through its own validity period. |
| Destination sends | Up to 10 per rolling hour and 20 per rolling 24 hours. Reserved attempts count even when delivery fails. |
| Verification failures | Up to five incorrect attempts per challenge and ten aggregate incorrect attempts per rolling 30 minutes, enforced independently per destination and subject. |
| Metadata | Retain temporary OTP metadata for 24 hours after the relevant operation ends, subject to applicable enforcement periods. |

Allow one live challenge per subject, purpose, and channel. For dual registration, both challenges use `STUDENT_ACCOUNT_ACTIVATION` with different channels. HMAC code and operation-binding digests include channel as well as purpose, subject and destination. Bind registration proofs to the server-derived draft, contact revision and restricted operation context. Resend may replace only a challenge in its own channel. A failed or timed-out send does not count as verification or refund an SMS reservation. How the prior valid OTP is preserved through replacement delivery and recovery within one channel remains an implementation detail. Use channel-specific delivery buckets alongside shared subject and IP safeguards and aggregate verification failure limits. Email delivery budgets beyond the existing approved policies remain open.

## Phase 7.3A revised OTP persistence

The revised SMS challenge model and repositories are implemented and verified through isolated MongoDB integration tests. The schema definitions have not been rolled out to the development or production databases. The prior verified Students migration remains the historical deployment baseline.

Canonical purposes are `STUDENT_REGISTRATION` for `REGISTRATION_DRAFT`, `FORGOT_PASSWORD` for `PASSWORD_RECOVERY_SESSION`, and `CHANGE_PHONE_NUMBER` for `PROFILE_CHANGE_REQUEST`. The revised internal contract permits SMS and a normalized Indian mobile destination. Unversioned historical purposes and their existing cryptographic formats remain supported along their legacy paths. The new recovery-session subject contract does not establish an implemented recovery collection or workflow.

| Revised challenge fields | Purpose |
| --- | --- |
| `policyVersion`, `bindingVersion` | Separate lifecycle policy 2 and cryptographic identity version 3 |
| `generation`, `nextGeneration` | Eligible code generation and monotonically increasing next allocation |
| `revision`, `operationBindingRevision` | Conditional challenge update version and independent authoritative parent revision |
| `authorizationExpiresAt` | Original upper bound on candidate, code and proof deadlines |
| `pendingDelivery` | Reserved generation, request correlation digest, dispatch ownership digest, protected OTP hash and reservation/delivery timestamps |
| `issueHistory` | Bounded per-generation correlation and outcome records retained throughout authorization |

Retain one history entry per reserved generation, including failed, uncertain and invalidated outcomes. Reject additional reservations when the configured `MAX_ISSUE_HISTORY_ENTRIES` bound is reached. Never evict a correlation during the authorized operation. Revised records retain metadata through authorization expiry plus 24 hours, subject to enforcement periods. TTL cleanup remains supplementary to explicit expiry predicates. Internal digests and pending delivery/history fields are excluded from ordinary model selection and public responses.

The existing live-challenge index `uq_otp_live_challenge_channel` remains a partial unique index over subject type, subject ID, purpose and channel for `PENDING_DELIVERY`, `ACTIVE` and `VERIFIED` states. The revised `uq_otp_operation_binding_v2` declaration is unique over those four keys plus `bindingDigest`, filtered by `policyVersion: 2`. The existing `ttl_otp_challenges` index and rate-limit indexes are preserved. The revised binding index prevents reopening a consumed operation under the same binding while its record is retained.

Rate buckets use the existing `otp_rate_limits` collection and keyed scope digests, including the revised `ACCOUNT` scope alongside destination, subject and trusted IP. The revised destination budgets are shared across all three canonical purposes. Reservation and candidate creation commit together, as do generation-specific verification failure counters and aggregate accounting. Both rate repository methods require a valid, active, caller-owned MongoDB transaction context, including session and client-ownership checks. Conditional updates enforce the relevant policy/binding versions, operation authorization, revision, generation, expiry, state and dispatch owner. Proof consumption is single-use and shares the transaction of the authorized business operation.

Only confirmed reservation commits can dispatch externally. Finalization can promote only the matching pending candidate after renewed parent authorization. Failed or uncertain replacement preserves the previous eligible OTP and its original expiry. Non-locking incorrect attempts retain valid pending ownership. Verification, locking, revocation and consumption prevent incompatible late promotion. Provider calls run outside retriable transactions, and ambiguous results do not authorize automatic redispatch or exactly-once delivery claims.

New legacy persistence operations require 64-character lowercase hexadecimal OTP and binding digests, allowing cleared nullable OTP hashes. Historical document reads remain compatible. This format check protects the persistence boundary; authorized HMAC generation remains the cryptographic source of authenticity.

### Revised OTP policy

| Control | Approved revised rule |
| --- | --- |
| OTP | Six cryptographically generated digits, five-minute validity |
| Proof | Maximum ten minutes, bounded by parent authorization |
| Pending delivery | 30-second timeout, bounded by parent authorization |
| Resend | 60-second cooldown |
| Send cycle | Five reserved sends, then 30-minute recovery |
| Incorrect attempts | Five per generation |
| Aggregate incorrect attempts | Ten per rolling 30 minutes |
| Normalized phone sends | Five per rolling hour and 20 per rolling 24 hours across canonical purposes |

Failed and uncertain reserved sends retain their budget charges. Duplicate correlations do not charge twice. The historical hourly destination ceiling of 10 remains in the legacy framework. Coexistence of the two policies must be reviewed before production rollout. The original parent authorization expiry is never extended by issuance, replacement or proof creation.

### Revised rollout prerequisites

Before deploying the revised index and records, create and approve a controlled version-aware migration with read-only preflight, backup and maintenance prerequisites, apply and verification. Finding A6-04 requires the historical Students migration to reject incompatible revised records before writes or handle them through approved version-aware migration logic. Future coverage must test mixed-version detection, rejection without partial writes and preservation of legitimate legacy behavior. Phase 7.5 implements a mixed-version preflight that rejects revised data before historical writes. Developer automated verification passed in Phase 7.5. Controlled rollout remains pending.

Course package and private historical price snapshots are implemented. Phase 7.6 adds admission/payment persistence, pending verification. Password recovery orchestration remains pending. Registration Course pricing is private; authenticated Students may view their own agreed amounts via authorized endpoints. [Revised requirements](REQUIREMENTS.md#phase-7--revised-mobile-only-registration) · [Current status](../../PROJECT_STATUS.md#phase-73a-otp-infrastructure-completion)

## Step 3.9 — Sensitive changes

### Profile change requests

Fields are `id`, `studentProfileId`, `requestedByUserId`, `requestType`, `status`, typed `changes`, nullable `contactReplacement`, `baseProfileRevision`, required `reason`, `assignedReviewerId`, `reviewStartedAt`, `reviewedByUserId`, `reviewedAt`, `reviewReason`, `authorizedAt`, `confirmationExpiresAt`, `submittedAt`, `appliedAt`, `cancelledAt`, `reviewHistory`, `createdAt`, and `updatedAt`.

- Request types are `PROFILE_DETAILS`, `PHONE_REPLACEMENT`, and `EMAIL_REPLACEMENT`. Email replacement awaits secure email verification.
- Statuses are `PENDING`, `UNDER_REVIEW`, `AWAITING_CONFIRMATION`, `APPROVED`, `REJECTED`, `CANCELLED`, and `EXPIRED`. A student can cancel only while `PENDING`. A profile can have only one active request.
- Ordinary changes use a typed allowlist of `field`, `previousValue`, and `proposedValue`. The server derives previous values. Sensitive fields include names, relationship details, gender, date and place of birth, country of birth, identification marks, both addresses, and vehicle classes. Qualification, blood group, landline, and emergency contact are directly editable.
- Contact replacements use `previousValue`, `proposedValue`, and `baseSecurityVersion`. Support nullable `previousValue` where the eventual API permits adding an absent contact. After staff authorization, require fresh password confirmation and verification of the exact new contact. Requests awaiting confirmation expire after seven days without confirmation, with expiry preserved in review history.
- Compare profile revisions and affected fields before applying approvals. Reject stale requests with an audited reason and require resubmission. Keep approved profile data effective and its canonical status `APPROVED` while a sensitive change is pending.

Embed append-only review history in profiles and change requests for V1. Review events contain `id`, `action`, `actorUserId`, `reviewedRevision`, `reason`, `previousReviewerId`, `newReviewerId`, and `occurredAt`. System events may have a null actor. Actions are `SUBMITTED`, `REVIEW_STARTED`, `REASSIGNED`, `AUTHORIZED`, `APPROVED`, `REJECTED`, `RESUBMITTED`, `CANCELLED`, and `EXPIRED`.

## Step 3.10 — Relationships, indexes, and expiration

The table lists planned custom indexes. Compound keys are listed in key order. Keys are ascending unless specified otherwise.

| Collection | Key | Constraint or purpose |
| --- | --- | --- |
| `users` | `email` | Partial unique for strings |
| `users` | `phone` | Partial unique for `role = STUDENT`, `isPhoneVerified = true`, and string phone values |
| `users` | `role`, `verificationStatus` | Retain existing index |
| `student_profiles` | `userId` | Unique |
| `student_profiles` | `registeredBy`, `createdAt` descending | Registrar lookup |
| `student_registration_drafts` | `createdByUserId`, `status`, `updatedAt` descending | Creator and status lookup |
| `student_registration_drafts` | `handoffInformation.tokenHash` | Partial unique for strings |
| `student_registration_drafts` | `activatedUserId` | Partial unique for ObjectIds |
| `student_registration_drafts` | `purgeAt` | TTL |
| `registration_draft_sessions` | `credentialHash` | Unique |
| `registration_draft_sessions` | `draftId`, `revokedAt` | Draft session lookup and revocation |
| `registration_draft_sessions` | `expiresAt` | TTL |
| `profile_change_requests` | `studentProfileId` | Partial unique for `PENDING`, `UNDER_REVIEW`, and `AWAITING_CONFIRMATION` |
| `profile_change_requests` | `studentProfileId`, `createdAt` descending | Profile request history |
| `profile_change_requests` | `status`, `submittedAt` ascending | Review queue |
| `otp_challenges` | `subjectType`, `subjectId`, `purpose`, `channel` | `uq_otp_live_challenge_channel`, partial unique for `PENDING_DELIVERY`, `ACTIVE`, and `VERIFIED` |
| `otp_challenges` | `purgeAt` | TTL |
| `otp_rate_limits` | `scopeType`, `scopeKey`, `limitType` | Unique |
| `otp_rate_limits` | `purgeAt` | TTL |

Evaluate removal of the existing nonunique phone index. Retain existing session and Master Data indexes subject to implementation verification. Use controlled production index migrations. Unrestricted `syncIndexes()` is outside the approved rollout.

TTL deletion is asynchronous. Application-level expiration checks are mandatory for drafts, handoffs, sessions, OTP delivery and proof validity, and authorized contact replacement. Expired live records that still match a partial unique filter require a conditional state transition before replacement. Expired change requests remain available in review history.

## Step 3.11 — Transactions and concurrency

Use shared, technology-independent `ITransactionManager` and `ITransactionContext` abstractions. Propagate context explicitly across the participating application and repository operations. Mongoose sessions stay in infrastructure, and singleton repositories hold no mutable transaction session. Use driver-supported retries with database-only callbacks. SMS and email delivery occur outside database transactions, with no repeated external delivery on a transaction retry.

| Workflow | Atomic boundary or concurrency requirement |
| --- | --- |
| Dual-contact verification | Validate both proofs and the current draft contact bindings, then consume both, rotate the credential and record the grant in one transaction. Roll back both consumptions if any write fails. |
| Dual-contact activation | Revalidate the active bound grant and profile steps after CAPTCHA. Create the Auth user with both verification flags true and status `ACTIVE` / `INCOMPLETE`, create the profile, scrub draft PII and revoke all draft sessions in one transaction. Auth indexes remain the final duplicate-contact guard. |
| Staff-assisted activation | Retain the previously approved proof consumption and atomic user/profile creation. Require normal login after activation, including recovery after an uncertain response. |
| OTP send and verification | Atomically reserve applicable rate limits and create the challenge. Deliver SMS outside the transaction. Persist failed-attempt counters and relevant challenge state before returning business errors. |
| Profile review | Assign a reviewer when review starts. Allow audited Super Admin reassignment. Apply approval and append review history atomically with the corresponding Auth verification transition. Use optimistic revisions and conditional state transitions. |
| Sensitive change review | Check the base revision and affected values. Apply approved profile changes and append review history consistently, or reject stale requests with an audited reason. |
| Contact replacement | Atomically consume the proof, apply the authorized Auth contact and flag change, increment the security version, revoke existing sessions, and record the application and review outcome. Check the expected security version and current values. |
| Authentication and refresh | Validate the session security version against the current user version. Bind new sessions to the version associated with the credentials actually verified. Refresh must never upgrade an outdated session to the current version. |

Use operation-specific duplicate protection through uniqueness constraints, one-time proof consumption, and conditional updates. V1 has no generic idempotency collection. Cross-collection transaction reads alone do not prevent authorization races. Use conditional writes or serialization where needed, including when claim, reassignment, revocation, or authorization can change during an operation.

## Step 3.12 — Migration and rollout

Use versioned migration scripts with `dry-run`, `apply`, and `verify` modes, without a migration framework or collection. Schedule a controlled maintenance window for incompatible changes.

1. Obtain and verify a backup. Run a genuinely read-only preflight to inspect data, existing indexes, server compatibility, canonical identifier collisions, and legacy session eligibility.
2. Obtain explicit authorization before apply. Control incompatible writes during the maintenance window and replace legacy indexes in an order that preserves uniqueness. Install and verify the unique `student_profiles.userId` index before profile backfill.
3. Backfill user security versions and handle eligible legacy sessions under the approved compatibility rules. Preserve existing IDs, password hashes, account statuses, and eligible valid sessions. Never upgrade an outdated session to the current security version or mark a legacy phone verified solely by normalizing it.
4. Initialize missing Student profiles via idempotent upserts. Use `LEGACY` registration source and nullable registrar attribution when provenance is unknown.
5. Verify actual stored data and index definitions, confirm the backfill and compatibility results, and run the relevant regressions before enabling new registration functionality.

Prefer forward-fix recovery after incompatible writes or security-sensitive changes. Verify backup tooling, legacy session eligibility, and index compatibility for each deployment target.

Before enabling dual delivery, install and verify the channel-aware unique index and retire the obsolete three-key index if present. The old index would still prevent coexistence even after the new index is installed. Retire incompatible live challenges on rollout because v2 digests bind the channel. Dry-run and verify report legacy index presence. Each apply requires explicit authorization for the target. The design retains ten collections.

The apply command requires an explicitly selected database and replica set, an authorized maintenance window with other writers stopped, a local backup archive matching its recorded SHA-256 digest, and operator attestation that the backup for that target was successfully test-restored. The command checks the artifact digest. The maintenance window and restore are verified operationally. Run dry-run first with read-only privileges, then run verify after the approved apply.

Legacy sessions without a security version remain unchanged by default and require fresh login. To request preservation, an authorized operator must review credential provenance and supply a protected JSON manifest with top-level `database`, `replicaSet`, and `sessions`. Each entry requires `sessionId`, `userId`, `currentAtIssuanceVerified: true`, and UTC ISO timestamps for `sessionUpdatedAt` and `userUpdatedAt`. Apply checks the exact snapshots, active account status, version-one compatibility, and session expiry and revocation before writing. Existing session versions are never overwritten. Verify reports remaining unversioned or stale sessions separately from blocking inconsistencies.

### Verified development migration

Phases 10A, 10B, 10B.1, and 10C are complete for MongoDB 7.0.14 on replica set `rs0`. The original development database backup was verified by SHA-256 and successfully restored. After fixing undefined index option serialization and adding sanitized failure diagnostics, interrupted migration recovery was tested successfully. Isolated apply and read-only verification passed, and an idempotency run produced zero additional changes. Apply and read-only verification also passed on the original development database.

| Verification item | Result |
| --- | --- |
| Collections and indexes | Six new collections and 18 new custom indexes created. The replacement email uniqueness index was verified before retiring `email_1`. |
| User and profile backfills | Three existing users received `securityVersion`, and one `LEGACY` student profile was created. |
| Legacy sessions | Six unversioned sessions were left unchanged and require fresh login. |
| Final development database | 10 collections, 2,143 documents, and 37 indexes. Zero blockers and zero incompatible indexes. |
| Offline validation | 91 unit tests passed. Backend, scripts, and tests TypeScript checks passed. |

Phase 11 covers backend runtime and API testing. Phase 12 covers frontend implementation and integration. Live OTP delivery and live Turnstile integration remain unverified. A production SMS provider and shared atomic CAPTCHA replay protection remain pending.

## Step 3.13 — Consolidated V1 scope

The historical Phase 3 approval covered the original ten-collection design and entity structures. The historical final student application submission route stays disabled until the Documents dependency is resolved. The revised admission process is implemented behind the disabled Phase 7.6 feature flag and awaits verification. Verification bypasses remain prohibited.

The original V1 scope deferred email replacement, password recovery, Aadhaar/NPR storage, course management, enrollment, payments, receipts, practice sessions, examinations, driving tests, licence tracking, advanced dashboards, and international addresses. Phase 7 now schedules course packages, payment/admission approval, password recovery and mobile-number change as separate phases. The admission/payment backend awaits verification.

### Open technical items

- Verify session schema and index compatibility on each remaining deployment target.
- Integrate the implemented revised OTP binding and proof contracts with authoritative parent workflows, resolve historical handoff proof rotation and implement the production 2Factor adapter.
- Establish the controlled Indian state and union territory data for manual addresses.
- Specify cross-collection concurrency safeguards, the exact transaction context implementation, and in-flight login and refresh protection.
- Set long-term audit retention and sensitive-data protection.
- Verify government-specific vehicle eligibility requirements.
- Confirm backup tooling and legacy session eligibility for each remaining deployment target.
- Define secure first-time mobile attachment versus mobile replacement.
- Resolve production delivery, CAPTCHA integration, and the compatibility policy for the legacy email-only registration endpoint before rollout.

## Phase 7.5 revised registration persistence

Implemented and developer-verified. The existing draft gains policy version 2, authorization fence, a verified mobile grant (phone, session ID, phone revision, verification time and expiry) and selected Course ID/version. Legacy records retain their unversioned representation. The two revised restricted scopes use the same credential-hash collection, retain the original 24-hour maximum session and seven-day maximum draft expiry, and rotate/revoke authorization without extension. Conditional revision checks and owned transaction fences protect updates and OTP authorization. Restart clears saved details, grant and selected Course. Finalization retains minimal activation metadata while removing redundant draft PII.

The Student profile gains optional immutable `originatingDraftId` and `courseSnapshot`, and internal `payment` with status PENDING and nullable confirmation metadata. Snapshot includes authoritative Course ID, code, name, vehicle class metadata, theory flag, amount in paise, INR, version and capture timestamp. No historical snapshots or amounts are fabricated. The `uq_student_profiles_originating_draft` partial unique index covers ObjectId origins. `uq_otp_operation_binding_v2` protects revised OTP operation bindings. Existing legacy indexes remain intact. The new fields are excluded from public responses and price-bearing fields are excluded from default profile queries.

The `students-v2` migration uses explicit target/replica-set confirmation and backup/restore/maintenance prerequisites. It verifies existing index definitions, detects duplicate bindings and origins, creates and verifies missing revised indexes before cancelling legacy self-registration drafts, revoking their scopes and invalidating legacy activation challenges. Cancelled drafts retain no active authorization and are purged no later than original expiry. `students-v1` refuses mixed-version revised records before any writes (A6-04 implementation). Migration tooling passed developer-controlled automated verification. Migration application and verification against an application database remain pending separate approval. Course migration remains independently authorized. Production provider and shared CAPTCHA prerequisites remain open.

## Phase 7.6 — Admissions and financial persistence

Course and private Student snapshot documents support optional version-1 financial terms. Existing snapshots and payment flags retain their original meaning. New registrations initialize an admission atomically when the admission feature is enabled. Five new native MongoDB collections use explicit validators and ten custom indexes.

| Collection | Responsibility | Custom indexes |
| --- | --- | --- |
| admissions | One record per Student/user, locked fee and terms, revision, review audit and effective paid total | Unique Student and user, creation order |
| payments | Immutable original and current effective payment, revision and operation digest | Unique admission/operation, history order |
| payment_corrections | Previous and corrected values, actor, reason and evidence | Unique admission/operation and payment/revision |
| payment_receipt_assets | Private asset binding, uploader, purpose, expiry and attachment | Unique asset, staged reconciliation |
| notification_outbox | Transactional event identity, type, audience and revision | Event time order |

Auth user/session authorization fences serialize protected mutations against credential and status changes. No new Auth index is required. Student payment and review projections update in the same transaction as the financial record and canonical Auth status. No TTL index removes receipt evidence.

The admissions-v1 script uses the existing confirmed-target, maintenance and verified-backup argument requirements. Dry-run and verify are read-only. Apply creates missing collections and indexes only, validates existing definitions and checks duplicates and financial totals. Existing migration apply paths reject revised admission records. No legacy payment amounts are backfilled. Zero reconciliation is deferred until an evidence policy is approved. Historical payment flags remain intact. Migration verification checks both parent and child relationships, including orphaned corrections, receipts, outbox events, missing revised admissions and conflicting operation identifiers. Legacy apply guards also detect revised Course terms and Student snapshots even when financial collections are empty. Actual execution, real provider provisioning and feature activation require separate authorization.
