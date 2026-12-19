import { Writable } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import { logger } from "../../../src/infrastructure/logger/logger.js";
import { FakeSmsService } from "../../../src/infrastructure/sms/fake-sms.service.js";
import { createDevelopmentTerminalWriter, MockSmsService } from "../../../src/infrastructure/sms/mock-sms.service.js";
import type { ISmsDeliveryResult, ISmsOtpMessage } from "../../../src/modules/otp/domain/services/sms.service.interface.js";
import { ErrorMessage, OtpPurpose } from "../../../src/shared/constants/enums/index.js";

const message: ISmsOtpMessage = { destination: "+919876543210", purpose: OtpPurpose.STUDENT_REGISTRATION, otp: "123456" };
const accepted = { outcome: "accepted", providerMessageId: "synthetic-id" } as const;
const uncertain = { outcome: "uncertain" } as const;

function development(showOtp = false) {
  vi.stubEnv("NODE_ENV", "development");
  vi.stubEnv("SMS_PROVIDER", "mock");
  vi.stubEnv("SMS_DEV_SHOW_OTP", String(showOtp));
}

function testRuntime() {
  vi.stubEnv("NODE_ENV", "test");
  vi.stubEnv("SMS_PROVIDER", "fake");
  vi.stubEnv("SMS_DEV_SHOW_OTP", "false");
}

function deferred<T>() {
  let resolve!: (value: T) => void;
  let reject!: (reason: unknown) => void;
  const promise = new Promise<T>((yes, no) => { resolve = yes; reject = no; });
  return { promise, resolve, reject };
}

afterEach(() => { vi.unstubAllEnvs(); vi.restoreAllMocks(); });

describe("development MockSmsService", () => {
  it("accepts simulation without credentials, external fetch or default terminal display", async () => {
    development();
    const writer = vi.fn();
    const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Network must remain unused"));
    const provider = new MockSmsService("development", writer);
    await expect(provider.sendOtp(message)).resolves.toEqual({ outcome: "accepted", providerMessageId: null });
    expect(writer).not.toHaveBeenCalled();
    expect(fetch).not.toHaveBeenCalled();
  });

  it("displays only explicitly enabled simulated OTP and a masked destination", async () => {
    development(true);
    const writer = vi.fn();
    const info = vi.spyOn(logger, "info");
    const log = vi.spyOn(logger, "log");
    const provider = new MockSmsService("development", writer, true);
    await expect(provider.sendOtp(message)).resolves.toEqual({ outcome: "accepted", providerMessageId: null });
    expect(writer).toHaveBeenCalledExactlyOnceWith("[Development SMS simulation — no SMS sent] STUDENT_REGISTRATION | +91******3210 | OTP: 123456");
    expect(info).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it("preserves the existing historical Staff activation purpose", async () => {
    development(true);
    const writer = vi.fn();
    const provider = new MockSmsService("development", writer, true);
    await expect(provider.sendOtp({ ...message, purpose: OtpPurpose.STAFF_ASSISTED_ACTIVATION })).resolves.toMatchObject({ outcome: "accepted" });
    expect(writer).toHaveBeenCalledExactlyOnceWith("[Development SMS simulation — no SMS sent] STAFF_ASSISTED_ACTIVATION | +91******3210 | OTP: 123456");
  });

  it("does not display an OTP when the instance is not explicitly enabled", async () => {
    development(true);
    const writer = vi.fn();
    await expect(new MockSmsService("development", writer).sendOtp(message)).resolves.toMatchObject({ outcome: "accepted" });
    expect(writer).not.toHaveBeenCalled();
  });

  it.each(["production", "test", "staging", undefined])("rejects direct development mock construction under runtime %s", (runtime) => {
    vi.stubEnv("NODE_ENV", runtime);
    vi.stubEnv("SMS_PROVIDER", "mock");
    vi.stubEnv("SMS_DEV_SHOW_OTP", "true");
    const writer = vi.fn();
    expect(() => new MockSmsService("development", writer, true)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(() => new MockSmsService("development", writer)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(writer).not.toHaveBeenCalled();
  });

  it.each(["false", undefined, "TRUE", "1"])("rejects direct plaintext display without exact opt-in %s", (flag) => {
    development(true);
    vi.stubEnv("SMS_DEV_SHOW_OTP", flag);
    const writer = vi.fn();
    expect(() => new MockSmsService("development", writer, true)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(writer).not.toHaveBeenCalled();
  });

  it("requires actual mock selection for direct plaintext display", () => {
    development(true);
    vi.stubEnv("SMS_PROVIDER", "disabled");
    const writer = vi.fn();
    expect(() => new MockSmsService("development", writer, true)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(writer).not.toHaveBeenCalled();
  });

  it("rejects a constructor runtime other than development even in development", () => {
    development(true);
    expect(() => new MockSmsService("production", vi.fn(), true)).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  });

  it.each(["production", "test", undefined])("rechecks runtime %s before every dispatch", async (runtime) => {
    development(true);
    const writer = vi.fn();
    const provider = new MockSmsService("development", writer, true);
    vi.stubEnv("NODE_ENV", runtime);
    await expect(provider.sendOtp(message)).rejects.toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(writer).not.toHaveBeenCalled();
  });

  it("rechecks the display flag and provider after construction", async () => {
    development(true);
    const writer = vi.fn();
    const provider = new MockSmsService("development", writer, true);
    vi.stubEnv("SMS_DEV_SHOW_OTP", "false");
    await expect(provider.sendOtp(message)).rejects.toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    vi.stubEnv("SMS_DEV_SHOW_OTP", "true");
    vi.stubEnv("SMS_PROVIDER", "disabled");
    await expect(provider.sendOtp(message)).rejects.toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(writer).not.toHaveBeenCalled();
  });

  it("rejects invalid dispatches before displaying any plaintext", async () => {
    development(true);
    const writer = vi.fn();
    const provider = new MockSmsService("development", writer, true);
    await expect(provider.sendOtp({ ...message, otp: "12345x" })).rejects.toThrow(ErrorMessage.INVALID_OTP);
    await expect(provider.sendOtp({ ...message, destination: "not a phone" })).rejects.toThrow(ErrorMessage.INVALID_OTP);
    const invalidPurpose: unknown = Reflect.apply(provider.sendOtp, provider, [{ ...message, purpose: "INVALID_PURPOSE" }]);
    await expect(invalidPurpose).rejects.toThrow(ErrorMessage.INVALID_OTP);
    expect(writer).not.toHaveBeenCalled();
  });

  it("does not display an already aborted dispatch", async () => {
    development(true);
    const writer = vi.fn();
    const provider = new MockSmsService("development", writer, true);
    const controller = new AbortController();
    controller.abort();
    await expect(provider.sendOtp(message, controller.signal)).resolves.toEqual(uncertain);
    expect(writer).not.toHaveBeenCalled();
  });

  it("safely reports uncertainty after a terminal writer failure", async () => {
    development(true);
    const writer = vi.fn(() => { throw new Error(`Synthetic writer failure containing ${message.otp}`); });
    const provider = new MockSmsService("development", writer, true);
    await expect(provider.sendOtp(message)).resolves.toEqual(uncertain);
    expect(writer).toHaveBeenCalledTimes(1);
  });

  it("also sanitizes an asynchronous writer rejection", async () => {
    development(true);
    const writer = vi.fn(async () => { throw new Error(`Synthetic async failure containing ${message.otp}`); });
    const provider = new MockSmsService("development", writer, true);
    await expect(provider.sendOtp(message)).resolves.toEqual(uncertain);
    expect(writer).toHaveBeenCalledTimes(1);
  });

  it("settles an in-progress terminal operation as uncertain on cancellation and handles its late rejection", async () => {
    development(true);
    const completion = deferred<void>();
    const writer = vi.fn(() => completion.promise);
    const provider = new MockSmsService("development", writer, true);
    const controller = new AbortController();
    const result = provider.sendOtp(message, controller.signal);
    expect(writer).toHaveBeenCalledTimes(1);
    controller.abort();
    await expect(result).resolves.toEqual(uncertain);
    completion.reject(new Error("synthetic late writer failure"));
    await Promise.resolve();
    expect(writer).toHaveBeenCalledTimes(1);
  });
});

describe("dedicated development terminal writer", () => {
  it("requires the existing development plaintext opt-in on direct invocation", async () => {
    development(false);
    const factory = vi.fn<() => Writable>();
    const writer = createDevelopmentTerminalWriter(factory);
    await expect(writer("synthetic line")).rejects.toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(factory).not.toHaveBeenCalled();
  });

  it("writes a complete masked line and removes only its own listeners", async () => {
    development(true);
    const output: string[] = [];
    const stream = new Writable({ write(chunk: Buffer, _encoding, callback) {
      output.push(chunk.toString());
      callback();
    } });
    const unrelated = vi.fn();
    stream.on("error", unrelated);
    const provider = new MockSmsService("development", createDevelopmentTerminalWriter(() => stream), true);
    await expect(provider.sendOtp(message)).resolves.toEqual({ outcome: "accepted", providerMessageId: null });
    expect(output).toHaveLength(1);
    expect(output[0]).toContain(`+91******3210 | OTP: ${message.otp}\n`);
    expect(output[0]).not.toContain(message.destination);
    expect(stream.listeners("error")).toEqual([unrelated]);
    expect(stream.listenerCount("finish")).toBe(0);
    expect(stream.listenerCount("close")).toBe(0);
    expect(unrelated).not.toHaveBeenCalled();
  });

  it("handles a synchronous stream write failure with cleanup", async () => {
    development(true);
    const stream = new Writable({ write(_chunk, _encoding, callback) { callback(); } });
    vi.spyOn(stream, "end").mockImplementation(() => { throw new Error("synthetic write failure"); });
    const provider = new MockSmsService("development", createDevelopmentTerminalWriter(() => stream), true);
    await expect(provider.sendOtp(message)).resolves.toEqual(uncertain);
    expect(stream.listenerCount("error")).toBe(0);
    expect(stream.listenerCount("close")).toBe(0);
  });

  it("waits for the error event following a write-callback failure and sanitizes the rejection", async () => {
    development(true);
    const pending = deferred<(error?: Error | null) => void>();
    const stream = new Writable({ write(_chunk, _encoding, callback) { pending.resolve(callback); } });
    const unrelated = vi.fn();
    stream.on("error", unrelated);
    const writer = createDevelopmentTerminalWriter(() => stream);
    const result = Promise.resolve(writer("synthetic line"));
    const assertion = expect(result).rejects.toThrow(new Error(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE));
    const callback = await pending.promise;
    callback(new Error(`synthetic callback failure ${message.otp}`));
    await assertion;
    expect(unrelated).toHaveBeenCalledTimes(1);
    expect(stream.listeners("error")).toEqual([unrelated]);
    expect(stream.listenerCount("finish")).toBe(0);
  });

  it("reports an error-event failure once and tolerates late write completion", async () => {
    development(true);
    const pending = deferred<(error?: Error | null) => void>();
    const stream = new Writable({ write(_chunk, _encoding, callback) { pending.resolve(callback); } });
    const provider = new MockSmsService("development", createDevelopmentTerminalWriter(() => stream), true);
    const settled = vi.fn();
    const result = provider.sendOtp(message).then(settled);
    const callback = await pending.promise;
    stream.destroy(new Error(`synthetic stream failure ${message.otp}`));
    await result;
    callback(new Error("synthetic late callback failure"));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(settled).toHaveBeenCalledExactlyOnceWith(uncertain);
    expect(stream.listenerCount("error")).toBe(0);
    expect(stream.listenerCount("close")).toBe(0);
  });

  it("isolates repeated writes after an asynchronous callback failure", async () => {
    development(true);
    const output = vi.fn();
    const failed = new Writable({ write(_chunk, _encoding, callback) { setImmediate(() => callback(new Error("synthetic failure"))); } });
    const successful = new Writable({ write(chunk: Buffer, _encoding, callback) { output(chunk.toString()); callback(); } });
    const factory = vi.fn<() => Writable>().mockReturnValueOnce(failed).mockReturnValueOnce(successful);
    const provider = new MockSmsService("development", createDevelopmentTerminalWriter(factory), true);
    await expect(provider.sendOtp(message)).resolves.toEqual(uncertain);
    await expect(provider.sendOtp(message)).resolves.toEqual({ outcome: "accepted", providerMessageId: null });
    expect(output).toHaveBeenCalledTimes(1);
    expect(factory).toHaveBeenCalledTimes(2);
    expect(failed.listenerCount("error")).toBe(0);
    expect(successful.listenerCount("error")).toBe(0);
  });

  it("bounds concurrent output without queuing or retrying plaintext lines", async () => {
    development(true);
    const pending = deferred<(error?: Error | null) => void>();
    const firstStream = new Writable({ write(_chunk, _encoding, callback) { pending.resolve(callback); } });
    const secondStream = new Writable({ write(_chunk, _encoding, callback) { callback(); } });
    const factory = vi.fn<() => Writable>().mockReturnValueOnce(firstStream).mockReturnValueOnce(secondStream);
    const provider = new MockSmsService("development", createDevelopmentTerminalWriter(factory), true);
    const first = provider.sendOtp(message);
    const callback = await pending.promise;
    await expect(provider.sendOtp(message)).resolves.toEqual(uncertain);
    expect(factory).toHaveBeenCalledTimes(1);
    callback();
    await expect(first).resolves.toEqual({ outcome: "accepted", providerMessageId: null });
    await expect(provider.sendOtp(message)).resolves.toEqual({ outcome: "accepted", providerMessageId: null });
    expect(factory).toHaveBeenCalledTimes(2);
    expect(firstStream.listenerCount("error")).toBe(0);
    expect(secondStream.listenerCount("error")).toBe(0);
  });

  it("retains isolated error handling after cancellation until late failure completes", async () => {
    development(true);
    const pending = deferred<(error?: Error | null) => void>();
    const stream = new Writable({ write(_chunk, _encoding, callback) { pending.resolve(callback); } });
    const factory = vi.fn(() => stream);
    const writer = createDevelopmentTerminalWriter(factory);
    const provider = new MockSmsService("development", writer, true);
    const controller = new AbortController();
    const settled = vi.fn();
    const result = provider.sendOtp(message, controller.signal).then(settled);
    const callback = await pending.promise;
    controller.abort();
    await result;
    expect(settled).toHaveBeenCalledExactlyOnceWith(uncertain);
    expect(stream.listenerCount("error")).toBeGreaterThan(0);
    await expect(provider.sendOtp(message)).resolves.toEqual(uncertain);
    expect(factory).toHaveBeenCalledTimes(1);
    callback(new Error("synthetic late callback failure"));
    await new Promise<void>((resolve) => setImmediate(resolve));
    expect(stream.listenerCount("error")).toBe(0);
    expect(stream.listenerCount("close")).toBe(0);
    expect(settled).toHaveBeenCalledTimes(1);
  });
});

describe("test-only FakeSmsService", () => {
  it("preserves default and boolean constructor outcomes", async () => {
    testRuntime();
    const provider = new FakeSmsService("test");
    await expect(provider.sendOtp(message)).resolves.toEqual({ outcome: "accepted", providerMessageId: "fake-1" });
    await expect(provider.sendOtp(message)).resolves.toEqual({ outcome: "accepted", providerMessageId: "fake-2" });
    await expect(new FakeSmsService("test", false).sendOtp(message)).resolves.toEqual({ outcome: "failed" });
  });

  it.each([accepted, { outcome: "failed" } as const, uncertain])("supports configured %j without network or terminal output", async (result) => {
    testRuntime();
    const fetch = vi.spyOn(globalThis, "fetch").mockRejectedValue(new Error("Network must remain unused"));
    const stdout = vi.spyOn(process.stdout, "write").mockReturnValue(true);
    const info = vi.spyOn(logger, "info");
    const log = vi.spyOn(logger, "log");
    const provider = new FakeSmsService("test", result);
    const delivered = await provider.sendOtp(message);
    const terminalOutput = stdout.mock.calls.some(([value]) => String(value).includes(message.otp));
    stdout.mockRestore();
    expect(delivered).toEqual(result);
    expect(fetch).not.toHaveBeenCalled();
    expect(terminalOutput).toBe(false);
    expect(info).not.toHaveBeenCalled();
    expect(log).not.toHaveBeenCalled();
  });

  it("supports synchronous callbacks and controlled exceptions", async () => {
    testRuntime();
    const callback = vi.fn(() => accepted);
    const provider = new FakeSmsService("test", callback);
    await expect(provider.sendOtp(message)).resolves.toEqual(accepted);
    expect(callback).toHaveBeenCalledTimes(1);
    expect(callback.mock.calls).toHaveLength(1);
    const failure = new Error("synthetic provider failure");
    const throwing = new FakeSmsService("test", () => { throw failure; });
    await expect(throwing.sendOtp(message)).rejects.toBe(failure);
    expect(throwing.sentMessages).toEqual([message]);
  });

  it("supports deterministic deferred completion", async () => {
    testRuntime();
    const started = deferred<void>();
    const outcome = deferred<ISmsDeliveryResult>();
    const provider = new FakeSmsService("test", async (payload) => {
      expect(payload).toEqual(message);
      expect(Object.isFrozen(payload)).toBe(true);
      started.resolve();
      return outcome.promise;
    });
    const result = provider.sendOtp(message);
    await started.promise;
    expect(provider.sentMessages).toEqual([message]);
    outcome.resolve(accepted);
    await expect(result).resolves.toEqual(accepted);
  });

  it("isolates recorded messages from caller mutation and separate instances", async () => {
    testRuntime();
    const first = new FakeSmsService("test");
    const second = new FakeSmsService("test");
    const input = { ...message };
    await first.sendOtp(input);
    input.otp = "222222";
    const records = first.sentMessages;
    Object.assign(records[0], { otp: "333333" });
    expect(first.sentMessages).toEqual([message]);
    expect(second.sentMessages).toEqual([]);
    await second.sendOtp(input);
    expect(second.sentMessages).toEqual([input]);
    first.reset();
    expect(first.sentMessages).toEqual([]);
    expect(second.sentMessages).toEqual([input]);
  });

  it.each(["production", "development", "staging", undefined])("rejects fake construction outside actual test runtime %s", (runtime) => {
    vi.stubEnv("NODE_ENV", runtime);
    expect(() => new FakeSmsService("test")).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  });

  it("rejects a constructor runtime other than test even in test", () => {
    testRuntime();
    expect(() => new FakeSmsService("development")).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  });

  it("rejects dispatch and call inspection when runtime changes after construction", async () => {
    testRuntime();
    const provider = new FakeSmsService("test");
    await provider.sendOtp(message);
    vi.stubEnv("NODE_ENV", "production");
    await expect(provider.sendOtp(message)).rejects.toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
    expect(() => provider.sentMessages).toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  });

  it("does not return acceptance after runtime changes during asynchronous dispatch", async () => {
    testRuntime();
    const started = deferred<void>();
    const completion = deferred<ISmsDeliveryResult>();
    const provider = new FakeSmsService("test", async () => { started.resolve(); return completion.promise; });
    const result = provider.sendOtp(message);
    await started.promise;
    vi.stubEnv("NODE_ENV", "production");
    completion.resolve(accepted);
    await expect(result).rejects.toThrow(ErrorMessage.EXTERNAL_SERVICE_UNAVAILABLE);
  });

  it("does not record or invoke a callback for a pre-aborted dispatch", async () => {
    testRuntime();
    const callback = vi.fn(() => accepted);
    const provider = new FakeSmsService("test", callback);
    const controller = new AbortController();
    controller.abort();
    await expect(provider.sendOtp(message, controller.signal)).resolves.toEqual(uncertain);
    expect(callback).not.toHaveBeenCalled();
    expect(provider.sentMessages).toEqual([]);
  });

  it.each(["accept", "reject"] as const)("returns uncertainty on cancellation and safely handles late %s", async (late) => {
    testRuntime();
    const started = deferred<void>();
    const completion = deferred<ISmsDeliveryResult>();
    const callback = vi.fn(async (_payload: Readonly<ISmsOtpMessage>, signal: AbortSignal) => {
      expect(signal.aborted).toBe(false);
      started.resolve();
      return completion.promise;
    });
    const provider = new FakeSmsService("test", callback);
    const controller = new AbortController();
    const result = provider.sendOtp(message, controller.signal);
    await started.promise;
    controller.abort();
    await expect(result).resolves.toEqual(uncertain);
    expect(callback.mock.calls[0][1].aborted).toBe(true);
    if (late === "accept") completion.resolve(accepted); else completion.reject(new Error("synthetic late failure"));
    await Promise.resolve();
    expect(provider.sentMessages).toEqual([message]);
    expect(callback).toHaveBeenCalledTimes(1);
  });

  it("bounds recording at 100 calls without eviction and allows a reset", async () => {
    testRuntime();
    const callback = vi.fn(() => accepted);
    const provider = new FakeSmsService("test", callback);
    for (let index = 0; index < 100; index++) {
      await expect(provider.sendOtp({ ...message, otp: String(index).padStart(6, "0") })).resolves.toEqual(accepted);
    }
    await expect(provider.sendOtp(message)).resolves.toEqual({ outcome: "failed" });
    expect(provider.sentMessages).toHaveLength(100);
    expect(provider.sentMessages[0].otp).toBe("000000");
    expect(callback).toHaveBeenCalledTimes(100);
    provider.reset();
    await expect(provider.sendOtp(message)).resolves.toEqual(accepted);
    expect(provider.sentMessages).toEqual([message]);
  });

  it.each(["accept", "reject"] as const)("cancels pending outcomes on reset and isolates subsequent recording from late %s", async (late) => {
    testRuntime();
    const started = deferred<void>();
    const completion = deferred<ISmsDeliveryResult>();
    const provider = new FakeSmsService("test", (payload) => {
      if (payload.otp === message.otp) { started.resolve(); return completion.promise; }
      return accepted;
    });
    const oldResult = provider.sendOtp(message);
    await started.promise;
    provider.reset();
    await expect(oldResult).resolves.toEqual(uncertain);
    const nextMessage = { ...message, otp: "654321" };
    await expect(provider.sendOtp(nextMessage)).resolves.toEqual(accepted);
    if (late === "accept") completion.resolve(accepted); else completion.reject(new Error("synthetic late reset failure"));
    await Promise.resolve();
    expect(provider.sentMessages).toEqual([nextMessage]);
  });
});
