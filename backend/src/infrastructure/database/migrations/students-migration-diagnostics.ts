import { mongo } from "mongoose";

const safeCodeNames: ReadonlyMap<number, string> = new Map([
  [2, "BadValue"], [9, "FailedToParse"], [13, "Unauthorized"], [14, "TypeMismatch"],
  [26, "NamespaceNotFound"], [27, "IndexNotFound"], [48, "NamespaceExists"], [50, "MaxTimeMSExpired"],
  [67, "CannotCreateIndex"], [72, "InvalidOptions"], [85, "IndexOptionsConflict"], [86, "IndexKeySpecsConflict"],
  [91, "ShutdownInProgress"], [197, "InvalidIndexSpecificationOption"], [276, "IndexBuildAborted"],
  [12587, "BackgroundOperationInProgressForNamespace"], [10107, "NotWritablePrimary"],
  [11000, "DuplicateKey"], [11600, "InterruptedAtShutdown"], [11601, "Interrupted"],
  [11602, "InterruptedDueToReplStateChange"],
]);

type MigrationStage =
  | "confirm-target" | "read-preflight" | "check-apply-prerequisites" | "create-collection"
  | "create-index" | "verify-indexes" | "invalidate-legacy-otp" | "retire-index"
  | "backfill-data" | "verify-migration" | "close-client";

interface IMigrationOperation {
  stage: MigrationStage;
  // Use only schema-owned identifiers. Catalog-supplied names may contain arbitrary text.
  collection?: string;
  index?: string;
}

export interface IMigrationDiagnostic extends IMigrationOperation {
  code?: number;
  codeName?: string;
}

export class StudentsMigrationFailure extends Error {
  readonly diagnostic: IMigrationDiagnostic;

  constructor(operation: IMigrationOperation, error?: unknown) {
    super("Students migration failed");
    this.diagnostic = { ...operation };
    if (error instanceof mongo.MongoServerError && typeof error.code === "number" && Number.isSafeInteger(error.code)) {
      this.diagnostic.code = error.code;
      const name = safeCodeNames.get(error.code);
      if (name !== undefined && error.codeName === name) this.diagnostic.codeName = name;
    }
  }
}

export async function runMigrationStage<T>(operation: IMigrationOperation, execute: () => T | Promise<T>): Promise<T> {
  try {
    return await execute();
  } catch (error) {
    if (error instanceof StudentsMigrationFailure) throw error;
    throw new StudentsMigrationFailure(operation, error);
  }
}
