# Student Registration and Profile Management — Business Requirements

This document records the completed Phase 1 business requirements. Section 2 lists confirmed decisions. Proposed policies, provisional lists, and open decisions are marked in the relevant sections. Existing Student account registration belongs to Authentication. The onboarding and profile workflow described here is planned.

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

1. Begin registration using email or mobile number and password.
2. Complete personal details.
3. Complete present and permanent addresses.
4. Select required classes of vehicles.
5. Verify mobile ownership through OTP.
6. Upload required documents.
7. Review registration information.
8. Submit for verification.
9. Await staff or Super Admin approval.
10. Access approved student functionality.

Mobile-only registration must not grant unrestricted authenticated account access before mobile ownership verification.

The exact draft persistence and restricted authentication mechanism will be finalized during database and API design.

## 5. Staff-assisted registration workflow

1. Authorized staff initiates student registration.
2. Staff enters student personal details.
3. Staff completes address information.
4. Staff selects vehicle classes.
5. Student independently verifies mobile ownership.
6. Student independently creates their password.
7. Required documents are uploaded.
8. Registration is reviewed and submitted.
9. Authorized staff or Super Admin reviews the registration.
10. Approved student functionality becomes available.

Staff must never impersonate the student or bypass ownership verification.

The precise activation handoff and student consent mechanism remain pending technical design.

## 6. Personal details

Capture the following student information:

- Applicant first name.
- Middle name.
- Last name.
- Relationship type.
- Related person's name.
- Optional Aadhaar/NPR information, subject to necessity and legal requirements.
- Name according to identification records, when applicable.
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

### Field validation and design considerations

- First name is required.
- Middle and last names are proposed as optional.
- Relationship type and related person's name are required.
- Gender and date of birth are required.
- Date of birth cannot be in the future.
- Age is derived from date of birth rather than stored independently.
- Place of birth is optional.
- Country of birth defaults to India but may support other countries.
- Educational qualification must reference an active qualification option.
- Blood group may default to UNKNOWN.
- Primary mobile number is required for completed registration.
- Indian mobile numbers should use a consistent canonical representation.
- Names should support legitimate spaces, hyphens and apostrophes.
- Driving eligibility based on age and vehicle class requires further verification.

Do not assume Aadhaar collection is legally authorized. Its exact storage, masking, encryption, retention and access policies require approval before implementation.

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

- Support manual address entry for other Indian states.
- Capture applicable state, district, locality and address information.
- Require a valid six-digit Indian PIN code.
- Do not support international residential addresses in V1.

### Address validation

- Validate geographical references and parent-child relationships.
- Validate active master data records.
- Do not permit manual address entry to bypass Kerala geographical validation.
- PIN code lookup assists address entry but does not automatically establish an LGD geographical relationship.
- Dependent frontend dropdowns must reset when their parent selection changes.
- Residence duration months must be between 0 and 11.

Exact required address lines and manual address field constraints will be finalized during database and API design.

## 8. Class of vehicle selection

- Students must select at least one vehicle class.
- Support multiple vehicle classes.
- Use existing active VEHICLE_CLASS master data options.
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

### Proposed security policy pending technical approval

- Six-digit cryptographically generated OTP.
- Five-minute validity.
- Sixty-second resend interval.
- Maximum four resends after the initial send.
- Maximum five incorrect verification attempts per challenge.
- Invalidate previous OTP challenges when a replacement is issued.
- Store OTPs using a keyed cryptographic hash rather than plaintext.
- Enforce single-use verification.
- Maintain persistent aggregate limits across challenges and resends.
- Never log OTP values.
- Use purpose-specific verification challenges.
- Use a provider-independent SMS service interface.

SMS provider selection, costs, DLT requirements, aggregate rate limits and exact challenge persistence remain unresolved.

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

Do not enable final submission until the Documents module is integrated. Do not introduce a temporary verification bypass.

## 11. Approved profile management

Approved students may update permitted non-sensitive information directly.

Sensitive changes require a separate review or verification process.

Proposed sensitive fields include:

- Applicant name.
- Date of birth.
- Gender.
- Identification information.
- Identification marks.
- Present and permanent addresses.
- Primary mobile number.
- Registered email address.
- Profile photo or identification documents.

Proposed directly editable fields include:

- Educational qualification.
- Blood group.
- Emergency contact number.
- Landline number.

Mobile changes require proof of ownership of the replacement number. Email changes require an appropriate verification mechanism.

The exact sensitive-field classification and verification requirements must be approved during technical design.

Existing approved profile information remains effective while a change request is pending.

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

Exact draft expiry, recovery, concurrency and transaction mechanisms remain pending.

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

- Collection boundaries and ownership.
- Nullable email support and index migration.
- Technical enforcement of verified mobile uniqueness.
- Registration draft and restricted session architecture.
- Staff-assisted activation handoff.
- Draft expiry and recovery.
- Existing student profile initialization.
- OTP challenge and persistent rate-limit persistence.
- SMS provider and configuration.
- Sensitive identification data handling.
- Profile change request structure.
- Transaction and concurrency boundaries.
- Exact API contracts.
- Legal verification of driving eligibility and required documents.

### Open workflow clarifications

- Confirm which actor uploads documents and submits the registration in the staff-assisted workflow.
- Confirm when self-registering mobile-only students set their password and when the account activates. The self-registration sequence places password entry at the start, while account activation requires verified mobile ownership. Draft access and restricted authentication remain pending.
