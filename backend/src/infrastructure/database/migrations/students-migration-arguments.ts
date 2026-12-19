export const STUDENTS_MIGRATION_VERSION = "students-v1";

export type StudentsMigrationMode = "dry-run" | "apply" | "verify";

export interface IStudentsMigrationArguments {
  mode: StudentsMigrationMode;
  database: string;
  replicaSet: string;
  apply?: {
    backupFile: string;
    backupSha256: string;
    sessionReviewFile?: string;
  };
}

export const STUDENTS_MIGRATION_USAGE =
  "Use --mode dry-run|apply|verify --database <database> --confirm-database <database> --replica-set <name>. " +
  "Apply additionally requires --maintenance-authorized yes --restore-verified yes --backup-file <path> " +
  "--backup-sha256 <64-hex> and accepts --session-review-file <path>.";

const reservedDatabases = new Set(["admin", "config", "local"]);

export function parseStudentsMigrationArguments(args: readonly string[]): IStudentsMigrationArguments {
  const values = new Map<string, string>();
  for (let index = 0; index < args.length; index += 2) {
    const flag = args[index];
    const value = args[index + 1];
    if (!["--mode", "--database", "--confirm-database", "--replica-set", "--maintenance-authorized",
      "--restore-verified", "--backup-file", "--backup-sha256", "--session-review-file"].includes(flag) ||
      values.has(flag) || !value || value.startsWith("--")) {
      throw new Error(STUDENTS_MIGRATION_USAGE);
    }
    values.set(flag, value);
  }

  const mode = values.get("--mode");
  const database = values.get("--database");
  const replicaSet = values.get("--replica-set");
  if ((mode !== "dry-run" && mode !== "apply" && mode !== "verify") ||
    database === undefined || database.length > 63 || !/^[A-Za-z0-9]/.test(database) ||
    /[^A-Za-z0-9_-]/.test(database) ||
    reservedDatabases.has(database.toLowerCase()) || database !== values.get("--confirm-database") ||
    !replicaSet || replicaSet.length > 128 || /[^A-Za-z0-9_.-]/.test(replicaSet)) {
    throw new Error(STUDENTS_MIGRATION_USAGE);
  }

  if (mode !== "apply") {
    if (values.size !== 4) throw new Error(STUDENTS_MIGRATION_USAGE);
    return { mode, database, replicaSet };
  }

  const backupFile = values.get("--backup-file");
  const backupSha256 = values.get("--backup-sha256");
  if (values.get("--maintenance-authorized") !== "yes" || values.get("--restore-verified") !== "yes" ||
    !backupFile || !backupSha256 || backupSha256.length !== 64 || /[^a-f0-9]/i.test(backupSha256)) {
    throw new Error(STUDENTS_MIGRATION_USAGE);
  }
  return { mode, database, replicaSet, apply: { backupFile, backupSha256: backupSha256.toLowerCase(),
    sessionReviewFile: values.get("--session-review-file") } };
}

export function assertStudentsMigrationUri(uri: string, database: string): void {
  const selected = /^mongodb(?:\+srv)?:\/\/[^/]+\/([^/?]+)(?:\?|$)/.exec(uri)?.[1];
  if (selected !== database) throw new Error("The URI must explicitly select the confirmed database.");
}
