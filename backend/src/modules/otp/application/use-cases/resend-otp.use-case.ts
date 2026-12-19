import type { IOtpDeliveryDTO } from "../dto/otp.dto.js";
import type { ResolveOtpAuthorization } from "../services/otp-authorization.js";
import type { OtpIssuer } from "../services/otp-issuer.js";

export class ResendOtpUseCase {
  constructor(private readonly issuer: OtpIssuer) {}

  execute(challengeId: string, authorization: ResolveOtpAuthorization): Promise<IOtpDeliveryDTO> {
    return this.issuer.issue(authorization, challengeId);
  }
}
