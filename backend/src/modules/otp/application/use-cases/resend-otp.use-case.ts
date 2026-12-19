import type { IOtpDeliveryDTO, IRevisedOtpDeliveryDTO, IRevisedOtpResendDTO } from "../dto/otp.dto.js";
import type { ResolveOtpAuthorization, ResolveRevisedOtpAuthorization } from "../services/otp-authorization.js";
import type { OtpIssuer } from "../services/otp-issuer.js";

export class ResendOtpUseCase {
  constructor(private readonly issuer: OtpIssuer) {}

  execute(challengeId: string, authorization: ResolveOtpAuthorization): Promise<IOtpDeliveryDTO> {
    return this.issuer.issue(authorization, challengeId);
  }

  executeRevised(input: IRevisedOtpResendDTO, authorization: ResolveRevisedOtpAuthorization): Promise<IRevisedOtpDeliveryDTO> {
    // Always supply an explicit resend reference; a malformed reference cannot become initial issuance.
    return this.issuer.issueRevised(input, authorization, input);
  }
}
