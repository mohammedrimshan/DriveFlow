import nodemailer from "nodemailer";
import { z } from "zod";

import { OTP_CONFIG } from "../../config/otp.config.js";
import type { IEmailOtpMessage, IEmailOtpService } from "../../modules/otp/domain/services/email-otp.service.interface.js";
import { ErrorMessage, OtpPurpose } from "../../shared/constants/enums/index.js";
import { parseEmailOtpEnvironment, type EmailOtpConfig } from "./email.config.js";

export class FakeEmailOtpService implements IEmailOtpService {
  private readonly deliveries: IEmailOtpMessage[] = [];

  get sentMessages(): readonly Readonly<IEmailOtpMessage>[] {
    return this.deliveries.map((message) => ({ ...message }));
  }

  async sendOtp(message: IEmailOtpMessage) {
    assertSimulationRuntime("test");
    validateMessage(message);
    this.deliveries.push({ ...message });
    return { accepted: true, providerMessageId: null };
  }
}

function assertSimulationRuntime(expected: "development" | "test"): void {
  const runtime = process.env.NODE_ENV;
  if (runtime !== undefined && runtime !== expected) {
    throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  }
}

const emailAddress = z.email();

function validateMessage(message: IEmailOtpMessage): void {
  if (!emailAddress.safeParse(message.destination).success ||
    message.otp.length !== OTP_CONFIG.LENGTH || /[^0-9]/.test(message.otp) ||
    !Object.values(OtpPurpose).includes(message.purpose)) {
    throw new Error(ErrorMessage.INVALID_REQUEST);
  }
}

export function createEmailOtpService(
  config: EmailOtpConfig,
  terminalWrite: (line: string) => void = (line) => { process.stdout.write(line + "\n"); },
): IEmailOtpService {
  const validated = parseEmailOtpEnvironment(config);
  switch (validated.EMAIL_OTP_PROVIDER) {
    case "mock":
      assertSimulationRuntime("development");
      return {
        async sendOtp(message) {
          assertSimulationRuntime("development");
          validateMessage(message);
          terminalWrite(`[Development email simulation — no email sent] ${message.purpose}: ${message.otp}`);
          return { accepted: true, providerMessageId: null };
        },
      };
    case "fake":
      assertSimulationRuntime("test");
      return new FakeEmailOtpService();
    case "smtp": {
      const transporter = nodemailer.createTransport({
        host: validated.SMTP_HOST,
        port: validated.SMTP_PORT,
        secure: validated.SMTP_PORT === 465,
        requireTLS: true,
        auth: { user: validated.SMTP_USER, pass: validated.SMTP_PASSWORD },
        logger: false,
        debug: false,
      });
      return {
        async sendOtp(message) {
          validateMessage(message);
          try {
            const delivery = await transporter.sendMail({
              from: validated.SMTP_FROM,
              to: message.destination,
              subject: "DriveFlow verification code",
              text: `Your DriveFlow verification code is ${message.otp}.`,
              disableFileAccess: true,
              disableUrlAccess: true,
            });
            return delivery.accepted.length > 0
              ? { accepted: true, providerMessageId: delivery.messageId }
              : { accepted: false, providerMessageId: null };
          } catch {
            // Provider failures can contain addresses or other transport details.
            return { accepted: false, providerMessageId: null };
          }
        },
      };
    }
  }
}
