import { Types } from "mongoose";

import type { StudentRegistrationStep } from "../../domain/repositories/student-profile.repository.interface.js";
import {
  toStudentAddressPersistence,
  toStudentPersonalDetailsPersistence,
  toStudentPresentAddressPersistence,
} from "../mappers/student-embedded.mapper.js";

export function toRegistrationStepPersistence(step: StudentRegistrationStep) {
  switch (step.step) {
    case "personalDetails":
      return { personalDetails: toStudentPersonalDetailsPersistence(step.personalDetails) };
    case "addresses":
      return {
        presentAddress: toStudentPresentAddressPersistence(step.presentAddress),
        permanentAddress: toStudentAddressPersistence(step.permanentAddress),
      };
    case "vehicleClasses":
      return { selectedVehicleClassIds: step.selectedVehicleClassIds.map((id) => new Types.ObjectId(id)) };
  }
}
