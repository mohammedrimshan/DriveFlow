import { isDeepStrictEqual } from "node:util";
import type { mongo } from "mongoose";

export const COURSE_COLLECTION = "course_packages";
export const COURSE_INDEXES: readonly { name: string; key: Readonly<Record<string, 1>>; unique?: true }[] = [
  { name: "uq_course_packages_code", key: { code: 1 }, unique: true },
  { name: "idx_course_packages_name", key: { name: 1, _id: 1 } },
  { name: "idx_course_packages_active_name", key: { isActive: 1, name: 1, _id: 1 } },
];

export function planCourseIndexes(indexes: readonly mongo.IndexDescriptionInfo[]) {
  const missing: typeof COURSE_INDEXES[number][] = [];
  const incompatible: string[] = [];
  for (const expected of COURSE_INDEXES) {
    const sameKey = (actual: mongo.IndexDescriptionInfo) => isDeepStrictEqual(Object.entries(actual.key), Object.entries(expected.key));
    const candidates = indexes.filter((actual) => actual.name === expected.name || sameKey(actual));
    if (candidates.length === 0) {
      missing.push(expected);
    } else if (candidates.length !== 1 || !candidates.every((actual) => actual.name === expected.name && sameKey(actual) &&
      Boolean(actual.unique) === Boolean(expected.unique) && !actual.sparse && !actual.hidden &&
      actual.partialFilterExpression === undefined && actual.expireAfterSeconds === undefined && actual.collation === undefined)) {
      incompatible.push(expected.name);
    }
  }
  return { missing, incompatible };
}

export async function inspectCoursePersistence(db: mongo.Db) {
  const [collection] = await db.listCollections({ name: COURSE_COLLECTION }, { nameOnly: false }).toArray();
  const exists = collection !== undefined;
  const incompatibleCollection = exists && (collection.type !== "collection" || !collection.options ||
    Boolean(collection.options.capped || collection.options.collation || collection.options.timeseries ||
      collection.options.validator || collection.options.clusteredIndex));
  const indexes = exists && !incompatibleCollection ? await db.collection(COURSE_COLLECTION).listIndexes().toArray() : [];
  const plan = planCourseIndexes(indexes);
  return { exists, incompatibleCollection, ...plan };
}

export async function assertCoursePersistenceReady(enabled: boolean, db: mongo.Db | undefined): Promise<void> {
  if (!enabled) return;
  if (!db) throw new Error("Course persistence prerequisites are missing");
  const result = await inspectCoursePersistence(db);
  if (!result.exists || result.incompatibleCollection || result.missing.length || result.incompatible.length) {
    throw new Error("Course persistence prerequisites are missing or incompatible");
  }
  const hello = await db.command({ hello: 1 });
  if (!hello.setName || hello.isWritablePrimary !== true || hello.msg === "isdbgrid" ||
    !(hello.logicalSessionTimeoutMinutes > 0) || !(hello.maxWireVersion >= 17)) {
    throw new Error("Course persistence requires a supported writable replica set");
  }
}
