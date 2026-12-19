import type {
  ISmsDeliveryResult,
  ISmsOtpMessage,
  ISmsService,
} from "../../modules/otp/domain/services/sms.service.interface.js";
import { ErrorMessage } from "../../shared/constants/enums/index.js";

type FakeSmsBehavior = boolean | ISmsDeliveryResult |
  ((message: Readonly<ISmsOtpMessage>, signal: AbortSignal) => ISmsDeliveryResult | Promise<ISmsDeliveryResult>);

const MAX_RECORDED_MESSAGES = 100;
const uncertain: ISmsDeliveryResult = { outcome: "uncertain" };

export class FakeSmsService implements ISmsService {
  private readonly deliveries: ISmsOtpMessage[] = [];
  private readonly active = new Set<AbortController>();

  constructor(runtime: string, private readonly behavior: FakeSmsBehavior = true) {
    if (runtime !== "test") {
      throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    }
    this.assertTestRuntime();
  }

  get sentMessages(): readonly Readonly<ISmsOtpMessage>[] {
    this.assertTestRuntime();
    return this.deliveries.map((message) => ({ ...message }));
  }

  reset(): void {
    // Old completions cannot record again. Cancel their waiting outcomes before clearing.
    for (const controller of this.active) controller.abort();
    this.active.clear();
    this.deliveries.length = 0;
  }

  async sendOtp(message: ISmsOtpMessage, signal?: AbortSignal): Promise<ISmsDeliveryResult> {
    this.assertTestRuntime();

    if (signal?.aborted) return { ...uncertain };
    // Refuse additional calls without eviction or invoking the fixture callback.
    if (this.deliveries.length >= MAX_RECORDED_MESSAGES) return { outcome: "failed" };
    const snapshot = { destination: message.destination, purpose: message.purpose, otp: message.otp };
    this.deliveries.push(snapshot);
    const providerMessageId = `fake-${this.deliveries.length}`;
    const controller = new AbortController();
    this.active.add(controller);
    const dispatchSignal = signal ? AbortSignal.any([signal, controller.signal]) : controller.signal;
    let onAbort: (() => void) | undefined;
    try {
      const cancellation = new Promise<ISmsDeliveryResult>((resolve) => {
        onAbort = () => resolve({ ...uncertain });
        dispatchSignal.addEventListener("abort", onAbort, { once: true });
        if (dispatchSignal.aborted) onAbort();
      });
      const delivery = Promise.resolve().then((): ISmsDeliveryResult | Promise<ISmsDeliveryResult> => {
        this.assertTestRuntime();
        if (dispatchSignal.aborted) return { ...uncertain };
        if (typeof this.behavior === "function") return this.behavior(Object.freeze({ ...snapshot }), dispatchSignal);
        if (typeof this.behavior === "boolean") return this.behavior ? { outcome: "accepted", providerMessageId } : { outcome: "failed" };
        return { ...this.behavior };
      });
      // Both branches have rejection handling. Late completion after cancellation or reset
      // cannot change the returned outcome or write to the recording array.
      const result = await Promise.race([delivery, cancellation]);
      if (dispatchSignal.aborted) return { ...uncertain };
      this.assertTestRuntime();
      return { ...result };
    } finally {
      if (onAbort) dispatchSignal.removeEventListener("abort", onAbort);
      this.active.delete(controller);
    }
  }

  private assertTestRuntime(): void {
    if (process.env.NODE_ENV !== "test") throw new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  }
}
