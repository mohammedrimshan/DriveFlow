import { LocationType } from "../../../../../shared/constants/enums/index.js";

import { LOCATION_SOURCE } from "../../constants/location-source.constants.js";

import { LGD_COUNTRY_CONFIG } from "../../constants/lgd.constants.js";

import type {
    ILgdStateRecord,
    ILgdDistrictRecord,
    ILgdSubDistrictRecord,
    ILgdVillageRecord,
    ILgdParentDataset,
    ILgdStateDataset,
    ILgdNormalizedLocation,
    ILgdVillageCategoryRecord,
} from "./lgd.types.js";

export class LgdNormalizer {
    extractStateDataset(
        parentDataset: ILgdParentDataset,
        villages: ILgdVillageRecord[],
        stateCode: string
    ): ILgdStateDataset {
        const normalizedStateCode = stateCode.trim();

        const state = parentDataset.states.find(
            (record) =>
                record.state_code === normalizedStateCode
        );

        if (!state) {
            throw new Error(
                `LGD state not found: ${normalizedStateCode}`
            );
        }

        const districts = parentDataset.districts.filter(
            (record) =>
                record.state_code === normalizedStateCode
        );

        const subDistricts =
            parentDataset.subDistricts.filter(
                (record) =>
                    record.state_code === normalizedStateCode
            );

        if (
            villages.some(
                (record) =>
                    record.stateCode !== normalizedStateCode
            )
        ) {
            throw new Error(
                `Unexpected village state code in ${state.state_name_english} dataset`
            );
        }

        return {
            state,
            districts,
            subDistricts,
            villages,
        };
    }

    normalizeState(
        record: ILgdStateRecord
    ): ILgdNormalizedLocation {
        return {
            type: LocationType.STATE,
            code: record.state_code,
            name: record.state_name_english,
            parentCode: LGD_COUNTRY_CONFIG.CODE,
            parentType: LocationType.COUNTRY,
            source: LOCATION_SOURCE.LGD,
        };
    }

    normalizeDistrict(
        record: ILgdDistrictRecord
    ): ILgdNormalizedLocation {
        return {
            type: LocationType.DISTRICT,
            code: record.district_code,
            name: record.district_name_english,
            parentCode: record.state_code,
            parentType: LocationType.STATE,
            source: LOCATION_SOURCE.LGD,
        };
    }

    normalizeSubDistrict(
        record: ILgdSubDistrictRecord
    ): ILgdNormalizedLocation {
        return {
            type: LocationType.SUB_DISTRICT,
            code: record.subdistrict_code,
            name: record.subdistrict_name_english,
            parentCode: record.district_code,
            parentType: LocationType.DISTRICT,
            source: LOCATION_SOURCE.LGD,
        };
    }

    normalizeLocality(
        record: ILgdVillageRecord,
        type: LocationType.VILLAGE | LocationType.TOWN
    ): ILgdNormalizedLocation {
        if (
            type !== LocationType.VILLAGE &&
            type !== LocationType.TOWN
        ) {
            throw new Error(
                `Invalid locality type for LGD code ${record.villageCode}`
            );
        }

        return {
            type,
            code: record.villageCode,
            name: record.villageNameEnglish,
            parentCode: record.subdistrictCode,
            parentType: LocationType.SUB_DISTRICT,
            source: LOCATION_SOURCE.LGD,
        };
    }

    normalizeCategoryLocality(
        record: ILgdVillageCategoryRecord,
        type: LocationType.VILLAGE | LocationType.TOWN
    ): ILgdNormalizedLocation {
        if (
            type !== LocationType.VILLAGE &&
            type !== LocationType.TOWN
        ) {
            throw new Error(
                `Invalid locality type for LGD code ${record.villageCode}`
            );
        }

        return {
            type,
            code: record.villageCode,
            name: record.villageName,
            parentCode: record.subDistrictCode,
            parentType: LocationType.SUB_DISTRICT,
            source: LOCATION_SOURCE.LGD,
        };
    }

    normalizeStateParents(
        dataset: ILgdStateDataset
    ): ILgdNormalizedLocation[] {
        return [
            this.normalizeState(dataset.state),

            ...dataset.districts.map(
                (record) => this.normalizeDistrict(record)
            ),

            ...dataset.subDistricts.map(
                (record) => this.normalizeSubDistrict(record)
            ),
        ];
    }

    normalizeAllParents(
        dataset: ILgdParentDataset
    ): ILgdNormalizedLocation[] {
        return [
            ...dataset.states.map(
                (record) => this.normalizeState(record)
            ),

            ...dataset.districts.map(
                (record) => this.normalizeDistrict(record)
            ),

            ...dataset.subDistricts.map(
                (record) => this.normalizeSubDistrict(record)
            ),
        ];
    }
}