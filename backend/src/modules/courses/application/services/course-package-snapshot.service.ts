import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { IVehicleClassReferenceRepository } from "../../../master-data/domain/repositories/vehicle-class-reference.repository.interface.js";
import type { ICoursePackageRepository } from "../../domain/repositories/course-package.repository.interface.js";
import { normalizeCoursePackageId, validateCourseVersion } from "../../domain/services/course-package-policy.js";
import { createCoursePackageSnapshot } from "../../domain/entities/course-package-snapshot.entity.js";
import { courseConflict, courseNotFound, courseUnavailable, fenceReferences } from "../use-cases/course-package.use-cases.js";

import { checkTrainingReferences } from "../../domain/services/course-financial-terms.js";

export class CoursePackageSnapshotService {
  constructor(private readonly repository: ICoursePackageRepository, private readonly references: IVehicleClassReferenceRepository) {}

  // The caller retains the original selected version across transaction retries and must propagate failures.
  async capture(id: string, selectedVersion: number, context: ITransactionContext) {
    const normalized = normalizeCoursePackageId(id);
    const version = validateCourseVersion(selectedVersion);
    const fenced = await this.repository.fenceForSubmission(normalized, version, context);
    if (!fenced) {
      const current = await this.repository.findById(normalized, context);
      if (!current) throw courseNotFound();
      if (current.version !== version) throw courseConflict();
      throw courseUnavailable();
    }
    const references = await fenceReferences(this.references, fenced.vehicleClassIds, context);
    if (fenced.financialTerms) checkTrainingReferences(fenced.financialTerms, references.map((reference) => reference.code));
    return createCoursePackageSnapshot(fenced, references, new Date());
  }
}
