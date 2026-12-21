import { createServer } from "node:http";
import { createInterface } from "node:readline";
import { once } from "node:events";
import mongoose from "mongoose";
import { ACCEPTANCE_HOST, ACCEPTANCE_PORT, assertAcceptanceSettings } from "./safety.js";
import { connectAcceptance } from "./connect.js";
import { acceptancePhones, bootstrapAcceptance, BOOTSTRAP_COLLECTION, type BootstrapRecord } from "./bootstrap.js";
import { OfflineCaptchaTransport } from "./offline-captcha.js";

async function serve(): Promise<void> {
  const phones = acceptancePhones(process.env);
  if (!process.stdin.isTTY || !process.stdout.isTTY) throw new Error("Private interactive terminal required");
  const secret = process.env.TURNSTILE_SECRET_KEY;
  if (!secret) throw new Error("Acceptance CAPTCHA configuration required");
  const captcha = new OfflineCaptchaTransport(secret);
  const db = await connectAcceptance();
  const marker = await db.collection<BootstrapRecord>(BOOTSTRAP_COLLECTION).findOne({ _id: "bootstrap", state: "ready" });
  if (!marker || JSON.stringify(marker.phones) !== JSON.stringify(phones)) throw new Error("Acceptance bootstrap identity mismatch");
  const { assertCoursePersistenceReady } = await import("../../src/infrastructure/database/migrations/courses-migration-indexes.js");
  const { assertMobileRegistrationReady } = await import("../../src/infrastructure/database/migrations/students-v2-migration.js");
  const { assertAdmissionPersistenceReady } = await import("../../src/infrastructure/database/migrations/admissions-migration-indexes.js");
  await assertCoursePersistenceReady(true, db);
  await assertMobileRegistrationReady(true, db);
  await assertAdmissionPersistenceReady(true, db);
  const { registerDependencies } = await import("../../src/di/register-dependencies.js");
  const { diContainer } = await import("../../src/di/container.js");
  const { DI_TOKENS } = await import("../../src/di/tokens.js");
  const { FakeSmsService } = await import("../../src/infrastructure/sms/fake-sms.service.js");
  const { OtpPurpose } = await import("../../src/shared/constants/enums/index.js");
  registerDependencies(diContainer, process.env, captcha.request);
  const sms = diContainer.resolve(DI_TOKENS.OTP.SMS);
  if (!(sms instanceof FakeSmsService)) throw new Error("Acceptance SMS provider rejected");
  const { createApp } = await import("../../src/app.js");
  // The marker only authorizes the two synthetic Students and the bootstrap identities.
  const { UserModel } = await import("../../src/modules/auth/infrastructure/models/user.model.js");
  const { UserRole } = await import("../../src/shared/constants/enums/index.js");
  const { ACCEPTANCE_ADMIN_EMAIL, ACCEPTANCE_STAFF_EMAIL } = await import("./bootstrap.js");
  if (await UserModel.exists({ $nor: [
    { role: UserRole.SUPER_ADMIN, email: ACCEPTANCE_ADMIN_EMAIL },
    { role: UserRole.STAFF, email: ACCEPTANCE_STAFF_EMAIL },
    { role: UserRole.STUDENT, phone: { $in: phones }, email: null },
  ] })) throw new Error("Unexpected identity in acceptance database");
  const server = createServer(createApp());
  server.listen(ACCEPTANCE_PORT, ACCEPTANCE_HOST);
  await once(server, "listening");
  const terminal = createInterface({ input: process.stdin, output: process.stdout, terminal: true });
  const consumed = new Set<number>();
  console.log("Acceptance HTTP ready on loopback port 5001. Private commands: otp A|B, captcha otp|activation <binding>, stop.");
  terminal.on("line", (line) => {
    const [command, parameter, binding, ...extra] = line.trim().split(/\s+/);
    try {
      if (command === "stop" && !parameter) { terminal.close(); return; }
      if (command === "otp" && (parameter === "A" || parameter === "B") && !binding) {
        const messages = sms.sentMessages;
        let index = messages.length - 1;
        while (index >= 0 && (messages[index].purpose !== OtpPurpose.STUDENT_REGISTRATION || messages[index].destination !== phones[parameter === "A" ? 0 : 1])) index--;
        if (index < 0 || consumed.has(index)) throw new Error("No new synthetic delivery");
        consumed.add(index);
        // Explicit operator-only terminal output, never the application logger or HTTP.
        process.stdout.write(`Private synthetic OTP: ${messages[index].otp}\n`);
      } else if (command === "captcha" && (parameter === "otp" || parameter === "activation") && binding && extra.length === 0) {
        process.stdout.write(`Private CAPTCHA token: ${captcha.issue(parameter === "otp" ? "student_registration_otp" : "student_registration_activation", binding)}\n`);
      } else {
        console.log("Unknown acceptance console command");
      }
    } catch { console.log("Private acceptance command rejected"); }
  });
  try { await once(terminal, "close"); }
  finally {
    sms.reset();
    const closed = once(server, "close");
    server.close();
    server.closeAllConnections();
    await closed;
  }
}

async function main() {
  assertAcceptanceSettings(process.env);
  // Block country/PIN and other external fetch consumers in this dedicated process.
  // Siteverify uses its private injected transport.
  globalThis.fetch = async () => { throw new Error("External HTTP disabled in acceptance runtime"); };
  const args = process.argv.slice(2);
  if (args.length !== 1 || !["bootstrap", "serve"].includes(args[0])) throw new Error("Use acceptance bootstrap or serve explicitly");
  if (args[0] === "bootstrap") await bootstrapAcceptance();
  else await serve();
}

void main().finally(async () => { await mongoose.disconnect(); })
  .catch(() => { console.error("Acceptance startup or operation rejected. Check runtime, target, authorization and prerequisites."); process.exitCode = 1; });
