export type CaptchaAction = "student_registration_otp" | "student_registration_activation";

export type CaptchaVerificationResult =
  | { verified: true }
  | { verified: false; reason: "invalid" | "expired-or-replayed" | "unavailable" };

export interface ICaptchaVerificationService {
  // A successful result must redeem the token once across requests and instances,
  // and verify the expected binding, action, and configured site server-side.
  verify(input: {
    token: string;
    action: CaptchaAction;
    expectedBinding: string;
    remoteIp?: string;
  }): Promise<CaptchaVerificationResult>;
}
