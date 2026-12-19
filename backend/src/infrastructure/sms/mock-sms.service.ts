import { write } from "node:fs";
import { Writable } from "node:stream";
import { finished } from "node:stream/promises";
import { OTP_CONFIG } from "../../config/otp.config.js";
import type {
  ISmsDeliveryResult,
  ISmsOtpMessage,
  ISmsService,
} from "../../modules/otp/domain/services/sms.service.interface.js";
import { ErrorMessage, OtpPurpose } from "../../shared/constants/enums/index.js";
import { normalizeIndianMobile } from "../../shared/validators/indian-mobile.validator.js";

type DevelopmentTerminalWriter = (line: string) => void | Promise<void>;

function assertDevelopmentRuntime(showOtp: boolean): void {
  if (process.env.NODE_ENV !== "development" || (showOtp &&
    (process.env.SMS_PROVIDER !== "mock" || process.env.SMS_DEV_SHOW_OTP !== "true"))) {
    throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  }
}

function createTerminalStream(): Writable {
  // Own the writable lifecycle while borrowing the terminal descriptor. Destroying
  // this adapter never closes stdout or installs listeners on the shared stream.
  return new Writable({
    write(chunk: Buffer, _encoding, callback) {
      function writeRemaining(offset: number): void {
        try {
          write(process.stdout.fd, chunk, offset, chunk.length - offset, null, (error, written) => {
            if (error || written <= 0) callback(new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE));
            else if (offset + written < chunk.length) writeRemaining(offset + written);
            else callback();
          });
        } catch {
          callback(new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE));
        }
      }
      writeRemaining(0);
    },
  });
}

export function createDevelopmentTerminalWriter(createStream: () => Writable = createTerminalStream): DevelopmentTerminalWriter {
  let writing = false;
  return async (line) => {
    assertDevelopmentRuntime(true);
    // Do not queue plaintext lines behind a stalled terminal. A canceled caller
    // can return immediately, but the outstanding write still owns the adapter.
    if (writing) throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    writing = true;
    try {
      const stream = createStream();
      // Listen until the dedicated stream finishes or emits its error. A write
      // callback can fail before the corresponding error event is emitted.
      const completion = finished(stream, { cleanup: true });
      try {
        stream.end(`${line}\n`);
      } catch {
        stream.destroy();
        await completion.catch(() => undefined);
        throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
      }
      await completion;
    } catch {
      throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    } finally {
      writing = false;
    }
  };
}

const writeDevelopmentLine = createDevelopmentTerminalWriter();

export class MockSmsService implements ISmsService {
  constructor(runtime: string, private readonly terminalWrite: DevelopmentTerminalWriter = writeDevelopmentLine,
    private readonly showOtp = false) {
    if (runtime !== "development" || typeof showOtp !== "boolean") {
      throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    }
    assertDevelopmentRuntime(this.showOtp);
  }

  async sendOtp(message: ISmsOtpMessage, signal?: AbortSignal): Promise<ISmsDeliveryResult> {
    assertDevelopmentRuntime(this.showOtp);

    if (signal?.aborted) return { outcome: "uncertain" };
    const destination = normalizeIndianMobile(message.destination);
    if (!destination || typeof message.otp !== "string" || message.otp.length !== OTP_CONFIG.LENGTH || /[^0-9]/.test(message.otp) ||
      !Object.values(OtpPurpose).includes(message.purpose)) {
      throw new Error(ErrorMessage.INVALID_OTP);
    }

    if (this.showOtp) {
      // A dedicated, explicitly enabled local terminal channel. Never send this to a logger.
      let onAbort: (() => void) | undefined;
      try {
        const displayed = Promise.resolve(this.terminalWrite(`[Development SMS simulation — no SMS sent] ${message.purpose} | +91******${destination.slice(-4)} | OTP: ${message.otp}`)).then(() => true);
        if (signal) {
          const canceled = new Promise<boolean>((resolve) => {
            onAbort = () => resolve(false);
            signal.addEventListener("abort", onAbort, { once: true });
            if (signal.aborted) onAbort();
          });
          if (!await Promise.race([displayed, canceled]) || signal.aborted) return { outcome: "uncertain" };
        } else {
          await displayed;
        }
        assertDevelopmentRuntime(this.showOtp);
      } catch {
        // A writer may already have emitted part of the message. Neither propagate its
        // potentially sensitive error nor claim successful simulated acceptance.
        return { outcome: "uncertain" };
      } finally {
        if (onAbort) signal?.removeEventListener("abort", onAbort);
      }
    }
    return { outcome: "accepted", providerMessageId: null };
  }
}
