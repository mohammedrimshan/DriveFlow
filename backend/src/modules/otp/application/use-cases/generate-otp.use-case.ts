import type { IOtpDeliveryDTO } from "../dto/otp.dto.js";
import type { ResolveOtpAuthorization } from "../services/otp-authorization.js";
import type { OtpIssuer } from "../services/otp-issuer.js";

export class GenerateOtpUseCase {
  constructor(private readonly issuer: OtpIssuer) {}

  execute(authorization: ResolveOtpAuthorization): Promise<IOtpDeliveryDTO> {
    return this.issuer.issue(authorization);
  }

  executeRegistrationPair(email: ResolveOtpAuthorization, sms: ResolveOtpAuthorization) {
    return this.issuer.issueRegistrationPair(email, sms);
  }
}
