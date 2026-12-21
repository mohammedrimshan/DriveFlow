import mongoose from "mongoose";
import { assertAcceptanceSettings, assertEmptyBootstrap } from "./safety.js";
import { connectAcceptance } from "./connect.js";
import { normalizeIndianMobile } from "../../src/shared/validators/indian-mobile.validator.js";

export const ACCEPTANCE_ADMIN_EMAIL = "acceptance-admin@example.test";
export const ACCEPTANCE_STAFF_EMAIL = "acceptance-staff@example.test";
export const BOOTSTRAP_COLLECTION = "acceptance_metadata";
export interface BootstrapRecord { _id: string; state: "initializing" | "ready"; phones: string[] }

export function acceptancePhones(settings: NodeJS.ProcessEnv): string[] {
  const a = normalizeIndianMobile(settings.ACCEPTANCE_STUDENT_A_PHONE);
  const b = normalizeIndianMobile(settings.ACCEPTANCE_STUDENT_B_PHONE);
  if (!a || !b || a === b) throw new Error("Two distinct synthetic acceptance mobile numbers are required");
  return [a, b];
}

export async function bootstrapAcceptance(): Promise<void> {
  assertAcceptanceSettings(process.env);
  if (process.env.DRIVEFLOW_ACCEPTANCE_BOOTSTRAP !== "yes") throw new Error("Explicit acceptance bootstrap authorization required");
  const phones = acceptancePhones(process.env);
  const adminPassword = process.env.SUPER_ADMIN_PASSWORD;
  const staffPassword = process.env.ACCEPTANCE_STAFF_PASSWORD;
  if (!adminPassword || !staffPassword || adminPassword === staffPassword ||
    [adminPassword, staffPassword].some((password) => password.length < 16 || Buffer.byteLength(password, "utf8") > 72)) {
    throw new Error("Distinct synthetic account passwords of 16 to 72 bytes are required");
  }
  if (process.env.SUPER_ADMIN_EMAIL !== ACCEPTANCE_ADMIN_EMAIL) throw new Error("Synthetic administrator address required");
  try {
    const db = await connectAcceptance();
    await assertEmptyBootstrap(db);
    // The unique marker fences simultaneous bootstrap attempts. A partial failure
    // leaves an initializing marker, which requires explicit reconciliation.
    const metadata = db.collection<BootstrapRecord>(BOOTSTRAP_COLLECTION);
    await metadata.insertOne({ _id: "bootstrap", state: "initializing", phones });
    const { UserModel } = await import("../../src/modules/auth/infrastructure/models/user.model.js");
    const { SessionModel } = await import("../../src/modules/auth/infrastructure/models/session.model.js");
    const { MasterDataModel } = await import("../../src/modules/master-data/infrastructure/models/master-data.model.js");
    const { LocationModel } = await import("../../src/modules/master-data/infrastructure/models/location.model.js");
    const { MasterDataSeeder } = await import("../../src/infrastructure/database/seeders/master-data.seeder.js");
    const { CountrySeeder } = await import("../../src/infrastructure/database/seeders/country.seeder.js");
    const { BcryptPasswordService } = await import("../../src/modules/auth/infrastructure/services/bcrypt-password.service.js");
    const { UserRepository } = await import("../../src/modules/auth/infrastructure/repositories/user.repository.js");
    const { AccountStatus, VerificationStatus, UserRole, LocationType } = await import("../../src/shared/constants/enums/index.js");
    const { AdminSeeder } = await import("../../src/infrastructure/database/seeders/admin.seeder.js");
    for (const model of [UserModel, SessionModel, MasterDataModel, LocationModel]) {
      await model.createCollection();
      await model.createIndexes();
    }
    await new MasterDataSeeder().execute();
    await new CountrySeeder({ fetchCountries: async () => [{ code: "IN", name: "India" }] }).execute();
    const country = await LocationModel.findOne({ type: LocationType.COUNTRY, code: "IN" }).orFail();
    const state = await LocationModel.create({ type: LocationType.STATE, code: "32", name: "Kerala", source: "LGD", parentId: country._id });
    const district = await LocationModel.create({ type: LocationType.DISTRICT, code: "ACCEPTANCE-DISTRICT", name: "Synthetic District", source: "LGD", parentId: state._id });
    const subDistrict = await LocationModel.create({ type: LocationType.SUB_DISTRICT, code: "ACCEPTANCE-SUBDISTRICT", name: "Synthetic Subdistrict", source: "LGD", parentId: district._id });
    await LocationModel.create({ type: LocationType.TOWN, code: "ACCEPTANCE-TOWN", name: "Synthetic Town", source: "LGD", parentId: subDistrict._id });
    const repository = new UserRepository();
    const passwords = new BcryptPasswordService();
    await new AdminSeeder(repository, passwords).execute();
    await repository.create({ email: ACCEPTANCE_STAFF_EMAIL, phone: null, passwordHash: await passwords.hash(staffPassword),
      role: UserRole.STAFF, accountStatus: AccountStatus.ACTIVE, verificationStatus: VerificationStatus.APPROVED,
      isEmailVerified: false, isPhoneVerified: false, lastLoginAt: null });
    await metadata.updateOne({ _id: "bootstrap", state: "initializing" }, { $set: { state: "ready" } });
    console.log("Acceptance bootstrap completed; migrations are required before server startup.");
  } finally {
    await mongoose.disconnect();
  }
}
