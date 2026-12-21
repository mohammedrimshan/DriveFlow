import mongoose from "mongoose";
import { ACCEPTANCE_URI, assertAcceptanceDatabase, assertAcceptanceSettings } from "./safety.js";

export async function connectAcceptance() {
  assertAcceptanceSettings(process.env);
  if (mongoose.connection.readyState !== 0) throw new Error("Acceptance requires a fresh connection");
  // Prevent model initialization from creating any collections or indexes before
  // the live connection identity has been checked.
  mongoose.set("autoCreate", false);
  mongoose.set("autoIndex", false);
  await mongoose.connect(ACCEPTANCE_URI, { autoCreate: false, autoIndex: false, serverSelectionTimeoutMS: 5000 });
  const { db, host, port } = mongoose.connection;
  await assertAcceptanceDatabase(db, host, port);
  if (!db) throw new Error("Acceptance database unavailable");
  return db;
}
