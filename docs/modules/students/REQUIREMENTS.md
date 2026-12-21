# Student Registration and Profile Management — Business Requirements

This document retains the confirmed historical decisions approved through Phase 4 and Phase 6D, followed by the approved revised Phase 7 direction. Proposed policies, provisional contracts, and open decisions are marked in the relevant sections. Existing Student account registration belongs to Authentication. Phase 7.3A implements the revised OTP infrastructure. The revised onboarding and course package backend is implemented and developer-verified. Admission and manual payment backend implementation awaits verification. [Database design](DATABASE_DESIGN.md) · [API contracts](API_CONTRACTS.md)

## 1. Module objective

Provide a secure student registration, onboarding, profile management and verification workflow for the DriveFlow driving-school ERP.

Student onboarding must be completed before students can access protected driving-school business functionality.

## 2. Confirmed business decisions

1. Support both student self-registration and authorized staff-assisted registration.
2. Use geographical dropdowns for Kerala addresses and manual address entry for other Indian states.
3. Support mobile-only student accounts.
4. Sensitive changes to approved profiles require reverification.
5. After exhausting the OTP resend limit, allow recovery after a 30-minute cooldown, subject to applicable security limits.
6. Verified, active staff and Super Admins can approve student profiles.
7. Document management must be implemented as a separate module and integrated before final registration submission is enabled.
8. Aadhaar/NPR information is optional and must only be collected and stored securely when necessary and legally permitted.
9. Students can log in using either their registered email or verified mobile number with their password.
10. Mobile-only students complete personal details, address and vehicle class selection before mobile verification.
11. Multiple student accounts cannot share the same verified login mobile number.
12. Staff and Super Admin accounts continue to require email addresses.
13. Staff-assisted students must independently verify their mobile number and create their own password.
14. Manual address entry is limited to Indian states outside Kerala. International residential addresses are outside V1 scope.
15. Authorized staff who created a student registration may also approve it, with proper audit information.
16. Existing approved profile information remains effective while a sensitive profile change request is pending.
17. Applicant email and login email represent the same canonical email address.
18. Primary mobile and verified login mobile represent the same canonical mobile number.
19. Mobile-only self-registration students set their password after successful OTP verification.
20. Both authorized staff and the student can upload documents during staff-assisted registration, subject to authorization and the future Documents module.
21. The student must personally confirm and submit staff-assisted registration.
22. Email-based registration must atomically create the user account and initial student profile.
23. The Students application layer coordinates onboarding, activation and review through narrow Auth, OTP and Master Data contracts.
24. Accept Indian 10-digit mobile numbers and +91 formats, including spaces and hyphens. Normalize accepted values into canonical E.164 format.
25. Preserve existing email authentication behavior. Email verification is not mandatory for email login.
26. Contact replacement requires current password confirmation and verification of the exact new contact.
27. Successful contact replacement revokes all existing authenticated sessions and requires fresh login.
28. Blocked Student accounts retain ownership of their verified mobile numbers.
29. Release the previous mobile number for future verified registration only after successful authorized replacement.
30. Preserve existing user IDs, password hashes, email login behavior and valid sessions during schema enhancement. Initialize missing student profiles through a later compatibility strategy.
31. Preserve strict email registration contracts and introduce a separate proof-gated mobile activation operation.
32. Registration drafts expire after 7 days.
33. Restricted draft sessions expire after 24 hours and cannot outlive their drafts.
34. Staff handoff credentials expire after 30 minutes.
35. OTP codes contain 6 digits.
36. OTP validity is 5 minutes.
37. OTP resend cooldown is 60 seconds.
38. Maximum 4 resends, giving 5 total sends per cycle.
39. Maximum 5 incorrect verification attempts per challenge.
40. Use a separate otp_rate_limits collection.
41. Verification proofs expire after 10 minutes.
42. Maximum 10 SMS sends per destination per rolling hour.
43. Maximum 20 SMS sends per destination per rolling 24 hours.
44. Maximum 10 aggregate incorrect attempts per rolling 30 minutes, enforced independently per destination and subject.
45. Retain temporary OTP metadata for 24 hours after the relevant operation ends.
46. Use a provider-independent SMS service with no production mock fallback.
47. Allow direct updates to qualification, blood group, landline and emergency contact. Require review for sensitive profile fields.
48. Require a reason for every sensitive change request.
49. Allow only one active change request per student profile.
50. Separate mobile and email replacement requests from ordinary profile changes.
51. Require fresh password and contact verification after staff authorization.
52. Allow student cancellation only while PENDING.
53. Embed append-only review history inside profiles and change requests for V1.
54. Use profile revisions and affected-field comparisons to prevent stale approvals.
55. Defer email replacement until secure email verification is implemented.
56. Use a separate registration_draft_sessions collection.
57. Use partial unique indexes for nullable email and verified student mobile ownership.
58. Allow only one live OTP challenge per subject and purpose.
59. Purge abandoned drafts after their 7-day validity.
60. Retain minimal activated draft metadata for 24 hours and immediately remove redundant personal information.
61. Expire authorized contact replacement requests after 7 days without confirmation.
62. Preserve expired requests in review history.
63. Use controlled production index migrations instead of unrestricted syncIndexes().
64. Introduce a shared technology-independent transaction manager.
65. Use rolling windows for hourly, daily and aggregate OTP limits.
66. Count reserved SMS attempts even when provider delivery fails.
67. Require normal login after successful mobile-only or staff-assisted activation.
68. Assign reviewers when review starts and permit audited Super Admin reassignment.
69. Introduce securityVersion in users and sessions.
70. Use operation-specific duplicate protection without a generic idempotency collection in V1.
71. Keep external SMS and email delivery outside database transactions.
72. Use a controlled maintenance window for incompatible migrations.
73. Require a verified backup and read-only preflight.
74. Preserve existing users, credentials and eligible valid sessions.
75. Initialize missing student profiles through idempotent upserts.
76. Use LEGACY registration source and nullable registrar attribution when provenance is unknown.
77. Use versioned migration scripts with dry-run, apply and verify modes, without a migration framework or collection.
78. Prefer forward-fix recovery after incompatible writes or security changes.
79. Enable new registration functionality only after migration verification and regression checks succeed.
80. Approve the consolidated ten-collection architecture and entity structures.
81. Use complete-step persistence for personal details and addresses.
82. Require a new anonymous draft when its credential is lost or expired.
83. Allow authorized staff to reissue handoff credentials before secure student claim.
84. Prevent staff editing after secure student claim.
85. Use restricted session scopes and rotate credentials after handoff verification.
86. Use a 30-second pending OTP delivery timeout.
87. Start the 30-minute recovery period after the fifth reserved SMS send while preserving the last valid OTP.
88. Preserve historical approved Master Data references and reject inactive options for new selections.
89. Reject stale sensitive change requests with an audited reason and require resubmission.
90. Use server-generated operation binding for OTP challenges and proofs.
91. Approve V1 implementation scope and defer remaining modules.
92. Approve the proposed API routes and module prefixes.
93. Use restricted session context for self-registration draft endpoints.
94. Use shared OTP generation, resend and verification endpoints with server-derived authorization.
95. Use PUT for complete-step updates and PATCH for direct non-sensitive updates.
96. Use explicit POST actions for review and lifecycle transitions.
97. Use revision-based concurrency checks for profile and draft updates.
98. Use page-based pagination with default limit 10 and maximum 100.
99. Preserve existing Auth contracts and keep final submission disabled until Documents integration.

### Phase 6D — Dual-contact self-registration

Decisions 1–99 are retained as the historical record. For the new self-registration flow, this revision supersedes mobile-only enrollment in decision 3, profile-first ordering in decision 10, and the mobile-only password and activation path in decisions 19 and 31. Legacy mobile-only accounts remain supported. The new flow moves the atomic account/profile creation in decision 22 to final activation. Decision 67 still requires normal login after activation and now applies to dual-contact self-registration. Decision 58 now applies independently per channel. The existing Auth endpoint from decision 99 remains a compatibility path pending a separate decision.

### Phase 7 — Revised mobile-only registration

The following business direction is approved for the revised student self-registration and admission workflow. Phase 7.3A provides the OTP infrastructure. Course packages, parent authorization, registration, payment confirmation and admission approval, and the frontend are scheduled in the [revised roadmap](../../PROJECT_STATUS.md#revised-phase-7-roadmap).

1. Register students using their mobile number. Mobile OTP verification is mandatory, and student email verification is excluded from the revised registration requirement.
2. Keep the verified mobile number read-only until an authorized restart or mobile-number change workflow is completed.
3. Collect personal details, addresses and the selected course package in a unified form. Require password creation, password confirmation and CAPTCHA.
4. Super Admin configures fixed course package prices. Student-facing responses and client storage must never expose course prices. The backend owns historical course price snapshots.
5. Permit normal student login after successful registration and restrict the student dashboard until admission approval.
6. The historical full-payment-before-approval decision is superseded by Phase 7.6: successful review and confirmed payments meeting the immutable minimum advance are both required. Audit actor and timestamp information is mandatory.
7. Configurable installments and manual payment recording are approved in Phase 7.6. Online payment gateways, discounts and individual price overrides remain deferred.

This direction supersedes the Phase 6D dual-contact requirements for new registrations, the historical profile-first mobile verification order in decision 10, and vehicle-class-only selection as the revised onboarding flow. Existing email accounts and login behavior remain a compatibility concern. The current historical submission route remains disabled as recorded in decisions 7 and 99. The revised admission workflow will use the approved payment and admission requirements, with document collection and its relationship to admission awaiting a separate decision. Detailed Staff-assisted registration and phone-change approval requirements remain unresolved. The legacy email-only registration compatibility policy also remains pending.

The historical role, profile, address and workflow descriptions below remain available for compatibility and migration context. Where they conflict with the revised direction above, the revised requirements govern future mobile-only registration implementation. No new registration endpoint or admission state transition is approved by this document alone.

## 3. User roles and permissions

### Student

- Register independently.
- Complete and update permitted profile information.
- Verify mobile ownership.
- Upload required documents when the Documents module becomes available.
- Submit completed registration for review.
- View verification status and rejection reasons.
- Correct rejected registration details and resubmit.
- Request sensitive changes after approval.
- Cannot approve their own profile.

### Staff

- Must be active and approved to perform student management operations.
- Can initiate staff-assisted registration.
- Can enter student information.
- Can upload documents for staff-assisted registrations when authorized and once the Documents module is integrated.
- Can review, approve or reject student registrations.
- Can approve registrations they initiated, with audit information.
- Cannot bypass student mobile verification.
- Cannot create or access the student's password or authenticated session.
- Cannot block or unblock student accounts.

### Super Admin

- Can review, approve and reject student registrations.
- Can block and unblock accounts.
- Must satisfy applicable authentication and authorization requirements.

## 4. Student self-registration workflow

This is the historical Phase 6D dual-contact workflow, retained for the mounted legacy contracts and migration context. Phase 7 supersedes it for future self-registration with the revised mobile-only requirements above.

1. Enter a valid email and Indian mobile number on the contact verification page. One Send OTP action initiates separate email and SMS deliveries using different six-digit codes.
2. Submit both codes through one Verify & Continue action. Track outcomes independently and allow separate resends. A failure or resend on one channel leaves the other channel's valid state intact.
3. Consume both valid bound proofs in one transaction and rotate to a contact-verified restricted session. Its authorization lasts at most 24 hours and cannot outlive the draft. Profile completion uses this grant after the OTP proofs have been consumed.
4. Display verified email and mobile as read-only on the profile completion page. Complete personal details, both addresses, and vehicle class selection. Enter and confirm a password and complete server-verified CAPTCHA.
5. Revalidate the active session, bound contacts, draft revision, completeness, and uniqueness. Atomically create an active Auth user with both contacts verified and an incomplete profile, create the Student profile, revoke draft sessions, and scrub activated draft PII.
6. Continue to normal login using email or verified mobile with password. Final admission submission remains disabled until Documents integration. Account activation is separate from staff approval.

A change to either contact invalidates its previous authorization. During contact verification the unchanged channel remains usable within its own limits. Profile completion allows no direct contact edits. Any restart of contact verification must revoke the elevated grant and require fresh authorization for a changed contact.

The existing public email-only Auth endpoint stays available for compatibility. It can create a Student account outside the verified-contact flow, so production rollout requires an explicit compatibility decision. Staff-assisted verification requirements are historical and require separate reconciliation for the revised workflow. [API contracts](API_CONTRACTS.md)

## 5. Staff-assisted registration workflow

1. Authorized staff creates a registration draft.
2. Staff enters student personal details.
3. Staff completes address information.
4. Staff selects vehicle classes.
5. Student independently verifies mobile ownership.
6. Student independently creates their password.
7. Atomically activate the user account and permanent student profile. The student then logs in normally.
8. Authorized staff or the student can upload required documents, subject to authorization and Documents module integration.
9. The student personally confirms and submits the registration once the Documents module is integrated.
10. Authorized staff or a Super Admin reviews the registration.
11. Approved student functionality becomes available.

Staff must never impersonate the student or bypass ownership verification.

Staff may reissue handoff credentials before secure student claim. After claim, staff editing ends and the restricted credential is rotated. The exact proof rotation and confirmation mechanisms remain implementation decisions.

## 6. Personal details

Capture the following student information:

- Applicant first name.
- Middle name.
- Last name.
- Relationship type.
- Related person's name.
- Gender.
- Date of birth.
- Place of birth.
- Country of birth.
- Educational qualification.
- Blood group.
- Optional landline number.
- Optional applicant email address.
- Primary mobile number.
- Optional emergency contact number.
- Optional identification marks.

Auth owns the canonical email and mobile values. Applicant email is the login email, and primary mobile becomes the login mobile when verified. Student profiles do not duplicate these values.

### Field validation and design considerations

- First name is required.
- Middle and last names are nullable.
- Relationship type and related person's name are required.
- Gender and date of birth are required.
- Date of birth cannot be in the future.
- Age is derived from date of birth rather than stored independently.
- Place of birth is optional.
- Country of birth defaults to India but may support other countries.
- New educational qualification selections must reference active options. Preserve historical approved references after deactivation.
- Blood group may default to UNKNOWN.
- Primary mobile number is required for completed registration.
- Accept Indian 10-digit and +91 mobile formats with spaces and hyphens and normalize them to canonical E.164.
- Names support Unicode letters and combining marks, spaces, apostrophes, and hyphens. First, middle, and last names have a 60-character limit each. The related person's name has a 150-character limit.
- Place of birth has a 100-character limit. Each identification mark has a 250-character limit. Text limits count Unicode code points after trimming.
- Optional emergency contacts use the Indian mobile validator and normalize to E.164. Landline remains nullable, with nonblank text required when supplied. The landline dialing format remains undecided.
- Driving eligibility based on age and vehicle class requires further verification.

Aadhaar/NPR collection and storage are deferred for V1. Any later implementation requires approval of legal necessity, storage, masking, encryption, retention and access policies.

## 7. Address management

Support separate present and permanent residential addresses.

For Kerala addresses, use existing geographical master data:

- Country.
- State.
- District.
- Sub-district.
- Residence type: VILLAGE or TOWN.
- Village or town.
- House/address line 1.
- Street/address line 2.
- Location/address line 3.
- PIN code.

Support present-address residence duration in years and months.

Provide a same-as-present-address option for permanent address.

When selected, the backend must copy the applicable present-address information rather than trust independently supplied permanent-address values.

Residence duration is not automatically copied to the permanent address.

### Addresses outside Kerala

- Support manual address entry for supported Indian states and union territories outside Kerala.
- Capture applicable state, district, locality and address information.
- Require a valid six-digit Indian PIN code.
- Do not support international residential addresses in V1.

### Address validation

- Validate geographical references and parent-child relationships.
- Validate active Master Data records for new selections and preserve historical approved references after deactivation.
- Do not permit manual address entry to bypass Kerala geographical validation.
- PIN code lookup assists address entry but does not automatically establish an LGD geographical relationship.
- Dependent frontend dropdowns must reset when their parent selection changes.
- Each address line has a 150-character limit and each manual geographical name has a 100-character limit. A PIN code must contain six digits and start with 1–9.
- Residence duration uses non-negative integer years and integer months from 0 to 11. Once date of birth and duration are both saved, changing either checks that duration fits within the student's age in completed UTC calendar months. Account activation repeats this check.

The approved address variants are in the [database design](DATABASE_DESIGN.md#address-entities). The supported state and union territory list for rollout remains pending.

## 8. Class of vehicle selection

- Students must select at least one vehicle class.
- Support multiple vehicle classes.
- Use active VEHICLE_CLASS Master Data options for new selections and preserve historical approved references after deactivation.
- Prevent duplicate selections.
- Validate selected references on the backend.
- Existing seed definitions include `LMV`, `MCWG`, `MCWOG`, and `TRANS`.
- Vehicle class selection does not automatically create a course enrollment or payment obligation.
- Class-specific age and licensing eligibility rules remain subject to verification.

## 9. Mobile OTP verification

Mobile verification is mandatory for completed student registration.

### Confirmed rules

- OTP resend exhaustion has a 30-minute recovery cooldown.
- Staff cannot bypass OTP verification.
- Verified mobile ownership must be established before mobile-only account activation.
- One verified student login mobile number cannot belong to multiple student accounts.

### Approved OTP policy

The rules below describe the historical OTP policy. The revised policy applies to canonical SMS purposes and requires generation-specific verification, a maximum ten-minute proof bounded by parent authorization, and a five-send rolling hourly normalized-phone limit. The historical hourly destination ceiling remains 10; revised daily sends are capped at 20 and aggregate incorrect attempts at 10 per 30 minutes. The five-minute OTP lifetime, 30-second pending delivery timeout, 60-second resend cooldown, five sends per cycle, five incorrect attempts per generation and 30-minute recovery period are retained in the revised design. Failed or uncertain replacement preserves any previous eligible code through its existing expiry.

- Six-digit cryptographically generated OTP.
- Five-minute validity.
- Sixty-second resend interval.
- Maximum four resends after the initial send.
- Maximum five incorrect verification attempts per challenge.
- Enforce one live OTP challenge per subject, purpose, and channel. Preserve the last valid OTP through its own validity period when the fifth reserved send starts recovery.
- Store OTPs using a keyed cryptographic hash rather than plaintext.
- Enforce single-use verification.
- Maintain persistent aggregate limits across challenges and resends.
- Never log OTP values through ordinary application logging. The revised development-only terminal simulation is an explicitly authorized exception under the configuration documented in [architecture](../../ARCHITECTURE.md#otp-providers-and-runtime-configuration).
- Use purpose-specific verification challenges.
- Use a provider-independent SMS service interface.

The historical limits and challenge persistence are recorded in the [database design](DATABASE_DESIGN.md#otp-policy-and-retention). Revised binding and persistence infrastructure are implemented as described in the [Phase 7.3A design](DATABASE_DESIGN.md#phase-73a-revised-otp-persistence). Production 2Factor delivery, provider requirements and actual workflow authorization remain pending.

## 10. Student verification lifecycle

Reuse the existing `VerificationStatus` enum.

### Expected verification transitions

Detailed enforcement of these transitions remains pending technical design.

| Current status | Next status | Event |
| --- | --- | --- |
| `INCOMPLETE` | `PENDING` | Valid final submission |
| `PENDING` | `UNDER_REVIEW` | Review begins |
| `UNDER_REVIEW` | `APPROVED` or `REJECTED` | Reviewer decision |
| `REJECTED` | `PENDING` | Correction and valid resubmission |

### Review rules

- Incomplete registrations remain editable within permitted boundaries.
- Submitted registrations must be protected from unauthorized changes.
- Rejected students can correct permitted information and resubmit.
- Rejection requires a reason.
- Review operations require reviewer identity and timestamps.
- Students cannot approve their own profiles.
- Authorized staff may approve registrations they created.
- Account blocking remains independent of profile verification.
- Only Super Admins can block or unblock student accounts.

Final submission must validate all required information, mobile verification and document requirements.

The historical final submission route remains disabled until its Documents dependency is resolved. The revised admission process requires successful review and confirmed payment of the minimum advance. Mandatory document management remains deferred. Phase 7.6 defines rejection and Super Admin reconsideration with a fresh review. Verification bypasses are prohibited.

## 11. Approved profile management

Approved students may update permitted non-sensitive information directly.

Sensitive changes require a separate review or verification process.

Sensitive profile changes require review. The approved V1 field rules are recorded in the [database design](DATABASE_DESIGN.md#profile-change-requests). They include:

- Applicant name.
- Date of birth.
- Gender.
- Identification marks.
- Present and permanent addresses.
- Primary mobile number.
- Registered email address.

Directly editable fields are:

- Educational qualification.
- Blood group.
- Emergency contact number.
- Landline number.

Email and mobile replacements follow the sensitive-change review policy and require current password confirmation and verification of the exact replacement contact. Successful replacement revokes all existing authenticated sessions and requires fresh login.

Mobile and email use separate contact replacement request types. Email replacement is deferred until secure email verification is implemented. Profile photos and identification documents belong to the future Documents module.

Existing approved profile information remains effective while a change request is pending.

The previous mobile remains reserved until successful authorized replacement. Blocking a Student account preserves ownership of its verified mobile.

Do not overwrite approved information before the relevant change request is approved.

## 12. Document management dependency

Documents will be managed through a separate module.

Potential document requirements include:

- Applicant photograph.
- Signature.
- Identity proof.
- Age proof.
- Address proof.
- Medical or eye examination documents.
- Existing driving licence, where applicable.

This list is provisional. Exact mandatory and conditional document requirements require legal and business verification.

Documents must use private, authorized storage with appropriate access controls and review information.

Student registration must not bypass mandatory document validation.

## 13. Registration progress and data integrity

- Support saving and resuming registration.
- Validate individual registration steps.
- Derive registration completeness on the server.
- Revalidate required information during final submission.
- Protect against duplicate submissions and concurrent updates.
- Preserve existing authentication and authorization controls.
- Ensure unverified mobile numbers cannot be used as proof of identity or account recovery.
- Ensure staff-assisted activation cannot expose student credentials.
- Maintain appropriate review and change-request audit information.

Draft validity, scope and recovery rules are approved. Exact transaction context and cross-collection concurrency safeguards remain pending implementation design.

## 14. Scope exclusions

The current Student module does not implement:

- Course pricing.
- Course enrollment.
- Payments.
- Receipts.
- Practice session scheduling.
- Driving test scheduling.
- Licence issuance tracking.
- Full administrative dashboard.
- Full Documents module.
- Password recovery.
- Frontend implementation.

These will be handled in their respective future phases or modules.

## 15. Pending design decisions

- Actual MongoDB index compatibility, backup tooling and legacy session eligibility.
- Historical handoff proof rotation and revised registration, password recovery and phone-change parent authorization integration. The revised OTP digest construction is implemented.
- Secure first-time mobile attachment versus replacement.
- Production 2Factor SMS adapter, live delivery verification and rollout configuration.
- Sensitive identification data handling.
- Exact transaction context and cross-collection concurrency safeguards.
- Long-term audit retention and sensitive-data protection.
- Controlled Indian state and union territory data.
- Provisional API details for first-time mobile attachment, initial replacement proof, handoff proof binding, record-level staff authorization, and review request concurrency. [API contracts](API_CONTRACTS.md)
- Legal verification of driving eligibility and required documents.

## Phase 7.5 approved implementation decisions

The revised self-registration workflow starts with an Indian mobile number, CAPTCHA-protected SMS OTP and restricted credential rotation. Verified mobile ownership is read-only within a registration. Changing the number explicitly restarts verification, clears all saved form data and revokes obsolete registration authorization without extending original expiry or resetting abuse budgets. After personal details and addresses, the student chooses a Course by opaque ID and version, creates a password and submits with final CAPTCHA. The mobile-only account is ACTIVE with admission PENDING and verified phone, null email and unverified email. Payment is PENDING, with confirmation actor and timestamp null. Authentication requires separate login. Full Student access requires approved admission. Document collection remains deferred. Phase 7.6 adds admission and payment workflows behind a disabled feature flag.

Course choices expose controlled vehicle-class labels, opaque IDs, version and theory inclusion only. Historical internal pricing and arbitrary editable text are private. Student registration requires every vehicle class to exist, remain active and have a recognized controlled label (LMV, MCWG, MCWOG or TRANS). The entire Course is excluded when any reference fails this rule. Listing, selection and submission enforce the rule, while administrative Course availability is preserved. Identical choices need a separate display-policy decision if additional semantics are required. Phase 7.6 restricts normal Student Master Data access to approved accounts when enabled. The revised backend workflow is implemented and developer-approved following automated verification. Live frontend registration and production deployment remain pending. Historical business decisions are preserved above for legacy context.

## Phase 7.6 — Approved admission and manual payment requirements

The approved initial Course fees and advances are configurable, in INR.

| Package | Fee | Minimum advance |
| --- | ---: | ---: |
| LMV + MC full training | 16500 | 5000 |
| LMV full training | 10000 | 4000 |
| MC full training | 7500 | 3000 |
| LMV + MC limited practice | 12000 | 4000 |
| LMV + MC license only | 5500 | 3000 |
| LMV license only | 4500 | 2500 |
| MC license only | 3000 | 2000 |

Full training includes 25 car classes and 5 H-practice sessions for LMV, and 25 motorcycle classes of 20 minutes for MC. Combined training totals 55 sessions. Car and H-practice duration, limited-practice allowances and installment schedules require explicit configuration. License-only packages may include practice and require full payment before driving-test scheduling. Extra car and H-practice sessions cost INR 300 each, extra motorcycle practice of 30 minutes INR 250, and retest INR 600. These are configurable initial values; FULL_TRAINING allowances remain dynamically configurable and no default packages are automatically activated.

Successful review and confirmed minimum advance activate admission. Staff or Super Admin can review and record CASH or UPI payments with mandatory private JPG/JPEG, PNG or PDF evidence (maximum 5 MiB). Super Admin corrections preserve original amounts, receipt evidence and audit history. Rejection preserves login and own financial/status access, disallows new payments, and requires Super Admin reopening with an audit reason and fresh review. Corrections below the advance preserve approved admission and restrict further classes or tests as applicable. Pending, incomplete, under-review and rejected accounts cannot access admitted-Student Master Data with the admission flag enabled.

The installment policy uses verified completed sessions, including car, H-practice and motorcycle classes. Early payments contribute to later milestones. No attendance source or scheduling workflow exists yet. Full document management, production approval, payment overrides, additional-charge billing, refunds, delivery notifications, and permanent evidence retention remain deferred. Legacy unknown payment balances remain unknown and prevent financial mutations requiring a known balance. Historical approval and payment flags are preserved. Zero reconciliation requires a separately approved historical evidence policy. Current eligibility summaries use preliminary advance-only information because authoritative attendance is unavailable. Phase 7.6 backend corrective implementation awaits verification.
