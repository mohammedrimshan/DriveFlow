import { z } from "zod";

import { AddressMode, BloodGroup, ErrorMessage, Gender, LocationType, MasterDataType, RelationType, ResidenceType } from "../../../../shared/constants/enums/index.js";
import { ValidationError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import type { ILocationRepository } from "../../../master-data/domain/repositories/location.repository.interface.js";
import type { IMasterDataRepository } from "../../../master-data/domain/repositories/master-data.repository.interface.js";
import type { IStudentAddress, IStudentPresentAddress } from "../../domain/entities/student-address.entity.js";
import type { IStudentPersonalDetails } from "../../domain/entities/student-personal-details.entity.js";
import type { StudentRegistrationStep } from "../../domain/repositories/student-profile.repository.interface.js";
import type { SaveSelfRegistrationStepDTO } from "../dto/self-registration.dto.js";

export interface IManualIndianStatePolicy {
  isSupportedOutsideKerala(stateName: string): boolean;
}

const id = z.string().regex(/^[a-f0-9]{24}$/);
const text = z.string().trim().min(1);
const optionalText = text.nullable();
const birthDate = z.iso.date();
export const personalDetailsSchema = z.strictObject({
  firstName: text, middleName: optionalText, lastName: optionalText, relationshipType: z.enum(RelationType),
  relatedPersonName: text, gender: z.enum(Gender), dateOfBirth: birthDate, placeOfBirth: optionalText,
  countryOfBirthId: id, qualificationId: id, bloodGroup: z.enum(BloodGroup),
  landlineNumber: optionalText, emergencyContactNumber: optionalText,
  identificationMark1: optionalText, identificationMark2: optionalText,
});
const addressBase = {
  countryId: id, residenceType: z.enum(ResidenceType),
  addressLine1: text, addressLine2: optionalText, addressLine3: optionalText,
  pincode: z.string().length(6).regex(/^[0-9]{6}$/),
};
const structured = { ...addressBase, mode: z.literal(AddressMode.MASTER_DATA),
  stateId: id, districtId: id, subDistrictId: id, localityId: id };
const manual = { ...addressBase, mode: z.literal(AddressMode.MANUAL),
  stateName: text, districtName: text, subDistrictName: text, localityName: text };
const residenceDuration = z.strictObject({ years: z.number().int().nonnegative(), months: z.number().int().min(0).max(11) });
export const addressSchema = z.discriminatedUnion("mode", [z.strictObject(structured), z.strictObject(manual)]);
export const presentAddressSchema = z.discriminatedUnion("mode", [
  z.strictObject({ ...structured, residenceDuration }), z.strictObject({ ...manual, residenceDuration }),
]);
export const vehicleClassIdsSchema = z.array(id).min(1);
const vehicles = vehicleClassIdsSchema.refine((ids) => new Set(ids).size === ids.length);

function parse<T>(schema: z.ZodType<T>, value: unknown): T {
  const parsed = schema.safeParse(value);
  if (!parsed.success) throw new ValidationError(ErrorMessage.INVALID_REQUEST);
  return parsed.data;
}

export class SelfRegistrationValidation {
  constructor(
    private readonly locations: Pick<ILocationRepository, "findByIds">,
    private readonly masterData: Pick<IMasterDataRepository, "findById">,
    private readonly manualStates: IManualIndianStatePolicy,
  ) {}

  async prepare(input: SaveSelfRegistrationStepDTO, context: ITransactionContext): Promise<StudentRegistrationStep> {
    switch (input.step) {
      case "personalDetails": {
        const details = parse(personalDetailsSchema, input.personalDetails);
        const dateOfBirth = new Date(details.dateOfBirth + "T00:00:00.000Z");
        if (dateOfBirth.getTime() > Date.now()) throw new ValidationError(ErrorMessage.INVALID_REQUEST);
        const personalDetails = { ...details, dateOfBirth };
        await this.checkPersonalReferences(personalDetails, context);
        return { step: input.step, personalDetails };
      }
      case "addresses": {
        const presentAddress = parse(presentAddressSchema, input.presentAddress);
        let permanentAddress: IStudentAddress;
        if (input.permanent.sameAsPresentAddress === true) {
          const { residenceDuration: _duration, ...copy } = presentAddress;
          permanentAddress = copy;
        } else if (input.permanent.sameAsPresentAddress === false) {
          permanentAddress = parse(addressSchema, input.permanent.address);
        } else {
          throw new ValidationError(ErrorMessage.INVALID_REQUEST);
        }
        await this.checkAddress(presentAddress, context);
        await this.checkAddress(permanentAddress, context);
        return { step: input.step, presentAddress, permanentAddress };
      }
      case "vehicleClasses": {
        const selectedVehicleClassIds = parse(vehicles, input.selectedVehicleClassIds);
        for (const vehicleId of selectedVehicleClassIds) {
          const item = await this.masterData.findById(vehicleId, context);
          if (!item?.isActive || item.type !== MasterDataType.VEHICLE_CLASS) {
            throw new ValidationError(ErrorMessage.INVALID_REQUEST);
          }
        }
        return { step: input.step, selectedVehicleClassIds };
      }
      default:
        throw new ValidationError(ErrorMessage.INVALID_REQUEST);
    }
  }

  async revalidate(profile: {
    personalDetails: IStudentPersonalDetails; presentAddress: IStudentPresentAddress;
    permanentAddress: IStudentAddress; selectedVehicleClassIds: string[];
  }, context: ITransactionContext): Promise<void> {
    const { personalDetails, presentAddress, permanentAddress, selectedVehicleClassIds } = profile;
    const date = personalDetails.dateOfBirth.toISOString();
    if (!date.endsWith("T00:00:00.000Z")) throw new ValidationError(ErrorMessage.INVALID_REQUEST);
    await this.prepare({ step: "personalDetails", revision: 0, personalDetails: { ...personalDetails, dateOfBirth: date.slice(0, 10) } }, context);
    await this.prepare({ step: "addresses", revision: 0, presentAddress, permanent: {
      sameAsPresentAddress: false, address: permanentAddress,
    } }, context);
    await this.prepare({ step: "vehicleClasses", revision: 0, selectedVehicleClassIds }, context);
  }

  private async checkPersonalReferences(details: IStudentPersonalDetails, context: ITransactionContext): Promise<void> {
    const [country] = await this.locations.findByIds([details.countryOfBirthId], context);
    const qualification = await this.masterData.findById(details.qualificationId, context);
    if (!country?.isActive || country.type !== LocationType.COUNTRY ||
      !qualification?.isActive || qualification.type !== MasterDataType.QUALIFICATION) {
      throw new ValidationError(ErrorMessage.INVALID_REQUEST);
    }
  }

  private async checkAddress(address: IStudentAddress, context: ITransactionContext): Promise<void> {
    const ids = address.mode === AddressMode.MASTER_DATA
      ? [address.countryId, address.stateId, address.districtId, address.subDistrictId, address.localityId]
      : [address.countryId];
    const locations = new Map((await this.locations.findByIds(ids, context)).map((location) => [location.id, location]));
    const country = locations.get(address.countryId);
    if (!country?.isActive || country.type !== LocationType.COUNTRY || country.code !== "IN") {
      throw new ValidationError(ErrorMessage.INVALID_LOCATION_HIERARCHY);
    }
    if (address.mode === AddressMode.MANUAL) {
      if (address.stateName.normalize("NFKC").toLowerCase() === "kerala" ||
        !this.manualStates.isSupportedOutsideKerala(address.stateName)) {
        throw new ValidationError(ErrorMessage.INVALID_LOCATION_HIERARCHY);
      }
      return;
    }

    const state = locations.get(address.stateId);
    const district = locations.get(address.districtId);
    const subDistrict = locations.get(address.subDistrictId);
    const locality = locations.get(address.localityId);
    if (!state?.isActive || state.type !== LocationType.STATE || state.code !== "32" || state.parentId !== country.id ||
      !district?.isActive || district.type !== LocationType.DISTRICT || district.parentId !== state.id ||
      !subDistrict?.isActive || subDistrict.type !== LocationType.SUB_DISTRICT || subDistrict.parentId !== district.id ||
      !locality?.isActive || locality.parentId !== subDistrict.id ||
      locality.type !== (address.residenceType === ResidenceType.VILLAGE ? LocationType.VILLAGE : LocationType.TOWN)) {
      throw new ValidationError(ErrorMessage.INVALID_LOCATION_HIERARCHY);
    }
  }
}
