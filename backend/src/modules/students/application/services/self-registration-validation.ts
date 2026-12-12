import { z } from "zod";

import { AddressMode, BloodGroup, ErrorMessage, Gender, LocationType, MasterDataType, RelationType, ResidenceType } from "../../../../shared/constants/enums/index.js";
import { ValidationError } from "../../../../shared/errors/index.js";
import type { ITransactionContext } from "../../../../shared/interfaces/transaction-context.interface.js";
import { normalizeIndianMobile } from "../../../../shared/validators/indian-mobile.validator.js";
import { INDIAN_PINCODE_PATTERN } from "../../../../shared/validators/indian-pincode.validator.js";
import type { ILocationRepository } from "../../../master-data/domain/repositories/location.repository.interface.js";
import type { IMasterDataRepository } from "../../../master-data/domain/repositories/master-data.repository.interface.js";
import type { IResidenceDuration, IStudentAddress, IStudentPresentAddress } from "../../domain/entities/student-address.entity.js";
import type { IStudentPersonalDetails } from "../../domain/entities/student-personal-details.entity.js";
import type { IStudentRegistrationDraft } from "../../domain/entities/student-registration-draft.entity.js";
import type { StudentRegistrationStep } from "../../domain/repositories/student-profile.repository.interface.js";
import type { SaveSelfRegistrationStepDTO } from "../dto/self-registration.dto.js";

export interface IManualIndianStatePolicy {
  isSupportedOutsideKerala(stateName: string): boolean;
}

const id = z.string().regex(/^[a-f0-9]{24}$/);
const text = z.string().trim().min(1);
const fieldLimits = {
  name: 60, relatedPersonName: 150, placeOfBirth: 100, identificationMark: 250,
  addressLine: 150, manualLocationName: 100,
} as const;
const textWithin = (max: number) => text.refine((value) => [...value].length <= max, ErrorMessage.INVALID_REQUEST);
const nameWithin = (max: number) => textWithin(max).refine(
  (value) => /\p{L}/u.test(value) && !/[^\p{L}\p{M} '’‐‑-]/u.test(value),
  ErrorMessage.INVALID_REQUEST,
);
const name = nameWithin(fieldLimits.name);
const mark = textWithin(fieldLimits.identificationMark).nullable();
const addressLine = textWithin(fieldLimits.addressLine);
const manualLocationName = textWithin(fieldLimits.manualLocationName);
const birthDate = z.iso.date();
const landline = text.nullable(); // The current contract specifies nullable text and leaves the dialing format open.
const emergencyContact = z.string().transform((value, context) => {
  const mobile = normalizeIndianMobile(value);
  if (mobile !== null) return mobile;
  context.addIssue({ code: "custom", message: ErrorMessage.INVALID_REQUEST });
  return z.NEVER;
}).nullable();
export const personalDetailsSchema = z.strictObject({
  firstName: name, middleName: name.nullable(), lastName: name.nullable(), relationshipType: z.enum(RelationType),
  relatedPersonName: nameWithin(fieldLimits.relatedPersonName), gender: z.enum(Gender),
  dateOfBirth: birthDate, placeOfBirth: textWithin(fieldLimits.placeOfBirth).nullable(),
  countryOfBirthId: id, qualificationId: id, bloodGroup: z.enum(BloodGroup),
  landlineNumber: landline, emergencyContactNumber: emergencyContact,
  identificationMark1: mark, identificationMark2: mark,
});
const addressBase = {
  countryId: id, residenceType: z.enum(ResidenceType),
  addressLine1: addressLine, addressLine2: addressLine.nullable(), addressLine3: addressLine.nullable(),
  pincode: z.string().length(6).regex(INDIAN_PINCODE_PATTERN, ErrorMessage.INVALID_PINCODE),
};
const structured = { ...addressBase, mode: z.literal(AddressMode.MASTER_DATA),
  stateId: id, districtId: id, subDistrictId: id, localityId: id };
const manual = { ...addressBase, mode: z.literal(AddressMode.MANUAL),
  stateName: manualLocationName, districtName: manualLocationName,
  subDistrictName: manualLocationName, localityName: manualLocationName };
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

type PersonalDetailsInput = Extract<SaveSelfRegistrationStepDTO, { step: "personalDetails" }>["personalDetails"];
type PermanentAddressInput = Extract<SaveSelfRegistrationStepDTO, { step: "addresses" }>["permanent"];
type RegistrationSnapshot = Pick<IStudentRegistrationDraft, "personalDetails" | "presentAddress">;

function checkResidenceAge(dateOfBirth: Date, { years, months }: IResidenceDuration, today: Date): void {
  // Use completed calendar months on the UTC calendar used for stored birth dates.
  const ageInMonths = (today.getUTCFullYear() - dateOfBirth.getUTCFullYear()) * 12 +
    today.getUTCMonth() - dateOfBirth.getUTCMonth() - Number(today.getUTCDate() < dateOfBirth.getUTCDate());
  if (!Number.isFinite(ageInMonths) || years * 12 + months > ageInMonths) {
    throw new ValidationError(ErrorMessage.INVALID_REQUEST);
  }
}

export class SelfRegistrationValidation {
  constructor(
    private readonly locations: Pick<ILocationRepository, "findByIds">,
    private readonly masterData: Pick<IMasterDataRepository, "findById">,
    private readonly manualStates: IManualIndianStatePolicy,
  ) {}

  async prepare(
    input: SaveSelfRegistrationStepDTO,
    draft: RegistrationSnapshot,
    context: ITransactionContext,
  ): Promise<StudentRegistrationStep> {
    const today = new Date();
    switch (input.step) {
      case "personalDetails": {
        const personalDetails = await this.preparePersonalDetails(
          input.personalDetails, draft.presentAddress?.residenceDuration, today, context,
        );
        return { step: input.step, personalDetails };
      }
      case "addresses": {
        const addresses = await this.prepareAddresses(
          input.presentAddress, input.permanent, draft.personalDetails?.dateOfBirth, today, context,
        );
        return { step: input.step, ...addresses };
      }
      case "vehicleClasses":
        return { step: input.step, selectedVehicleClassIds: await this.prepareVehicleClasses(input.selectedVehicleClassIds, context) };
      default:
        throw new ValidationError(ErrorMessage.INVALID_REQUEST);
    }
  }

  async revalidate(profile: {
    personalDetails: IStudentPersonalDetails; presentAddress: IStudentPresentAddress;
    permanentAddress: IStudentAddress; selectedVehicleClassIds: string[];
  }, context: ITransactionContext) {
    const { personalDetails, presentAddress, permanentAddress, selectedVehicleClassIds } = profile;
    if (!Number.isFinite(personalDetails.dateOfBirth.getTime())) throw new ValidationError(ErrorMessage.INVALID_REQUEST);
    const date = personalDetails.dateOfBirth.toISOString();
    if (!date.endsWith("T00:00:00.000Z")) throw new ValidationError(ErrorMessage.INVALID_REQUEST);
    const today = new Date();
    const validatedDetails = await this.preparePersonalDetails(
      { ...personalDetails, dateOfBirth: date.slice(0, 10) }, undefined, today, context,
    );
    const addresses = await this.prepareAddresses(presentAddress, { sameAsPresentAddress: false, address: permanentAddress },
      validatedDetails.dateOfBirth, today, context);
    return {
      personalDetails: validatedDetails,
      ...addresses,
      selectedVehicleClassIds: await this.prepareVehicleClasses(selectedVehicleClassIds, context),
    };
  }

  private async preparePersonalDetails(
    input: PersonalDetailsInput, duration: IResidenceDuration | undefined, today: Date, context: ITransactionContext,
  ): Promise<IStudentPersonalDetails> {
    const details = parse(personalDetailsSchema, input);
    const dateOfBirth = new Date(details.dateOfBirth + "T00:00:00.000Z");
    if (dateOfBirth > today) throw new ValidationError(ErrorMessage.INVALID_REQUEST);
    if (duration !== undefined) checkResidenceAge(dateOfBirth, parse(residenceDuration, duration), today);
    const personalDetails = { ...details, dateOfBirth };
    await this.checkPersonalReferences(personalDetails, context);
    return personalDetails;
  }

  private async prepareAddresses(
    input: IStudentPresentAddress, permanent: PermanentAddressInput, dateOfBirth: Date | undefined,
    today: Date, context: ITransactionContext,
  ) {
    const presentAddress = parse(presentAddressSchema, input);
    if (dateOfBirth) checkResidenceAge(dateOfBirth, presentAddress.residenceDuration, today);
    let permanentAddress: IStudentAddress;
    if (permanent.sameAsPresentAddress === true) {
      const { residenceDuration: _duration, ...copy } = presentAddress;
      permanentAddress = copy;
    } else if (permanent.sameAsPresentAddress === false) {
      permanentAddress = parse(addressSchema, permanent.address);
    } else {
      throw new ValidationError(ErrorMessage.INVALID_REQUEST);
    }
    await this.checkAddress(presentAddress, context);
    await this.checkAddress(permanentAddress, context);
    return { presentAddress, permanentAddress };
  }

  private async prepareVehicleClasses(input: string[], context: ITransactionContext): Promise<string[]> {
    const selectedVehicleClassIds = parse(vehicles, input);
    for (const vehicleId of selectedVehicleClassIds) {
      const item = await this.masterData.findById(vehicleId, context);
      if (!item?.isActive || item.type !== MasterDataType.VEHICLE_CLASS) {
        throw new ValidationError(ErrorMessage.INVALID_REQUEST);
      }
    }
    return selectedVehicleClassIds;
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
