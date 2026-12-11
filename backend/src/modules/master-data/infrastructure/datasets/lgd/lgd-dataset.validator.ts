import type {
    ILgdParentDataset,
    ILgdStateDataset,
    ILgdVillageCategoryRecord,
} from "./lgd.types.js";

export class LgdDatasetValidator {
    validateParentDataset(
        dataset: ILgdParentDataset
    ): void {
        this.assertNotEmpty(dataset.states, "States");

        this.assertNotEmpty(
            dataset.districts,
            "Districts"
        );

        this.assertNotEmpty(
            dataset.subDistricts,
            "Sub-districts"
        );

        const states = this.createUniqueMap(
            dataset.states,
            (record) => record.state_code,
            "State"
        );

        const districts = this.createUniqueMap(
            dataset.districts,
            (record) => record.district_code,
            "District"
        );

        this.createUniqueMap(
            dataset.subDistricts,
            (record) => record.subdistrict_code,
            "Sub-district"
        );

        for (const district of dataset.districts) {
            const state = states.get(district.state_code);

            if (!state) {
                throw new Error(
                    `Missing state ${district.state_code} ` +
                    `for district ${district.district_code}`
                );
            }

            this.assertMatchingName(
                state.state_name_english,
                district.state_name_english,
                `District ${district.district_code} state`
            );
        }

        for (const subDistrict of dataset.subDistricts) {
            const district = districts.get(
                subDistrict.district_code
            );

            if (!district) {
                throw new Error(
                    `Missing district ${subDistrict.district_code} ` +
                    `for sub-district ${subDistrict.subdistrict_code}`
                );
            }

            if (
                district.state_code !== subDistrict.state_code
            ) {
                throw new Error(
                    `State hierarchy mismatch for sub-district ` +
                    `${subDistrict.subdistrict_code}`
                );
            }

            this.assertMatchingName(
                district.district_name_english,
                subDistrict.district_name_english,
                `Sub-district ${subDistrict.subdistrict_code} district`
            );

            this.assertMatchingName(
                district.state_name_english,
                subDistrict.state_name_english,
                `Sub-district ${subDistrict.subdistrict_code} state`
            );
        }
    }

    validateStateDataset(
        dataset: ILgdStateDataset
    ): void {
        const stateCode = dataset.state.state_code;
        const stateName = dataset.state.state_name_english;

        this.validateParentDataset({
            states: [dataset.state],
            districts: dataset.districts,
            subDistricts: dataset.subDistricts,
        });

        this.assertNotEmpty(
            dataset.villages,
            `${stateName} locality records`
        );

        const districts = this.createUniqueMap(
            dataset.districts,
            (record) => record.district_code,
            "District"
        );

        const subDistricts = this.createUniqueMap(
            dataset.subDistricts,
            (record) => record.subdistrict_code,
            "Sub-district"
        );

        this.createUniqueMap(
            dataset.villages,
            (record) => record.villageCode,
            "Locality"
        );

        for (const village of dataset.villages) {
            if (village.stateCode !== stateCode) {
                throw new Error(
                    `State mismatch for locality ${village.villageCode}`
                );
            }

            const district = districts.get(
                village.districtCode
            );

            if (!district) {
                throw new Error(
                    `Missing district ${village.districtCode} ` +
                    `for locality ${village.villageCode}`
                );
            }

            const subDistrict = subDistricts.get(
                village.subdistrictCode
            );

            if (!subDistrict) {
                throw new Error(
                    `Missing sub-district ${village.subdistrictCode} ` +
                    `for locality ${village.villageCode}`
                );
            }

            if (
                subDistrict.district_code !== village.districtCode ||
                subDistrict.state_code !== village.stateCode
            ) {
                throw new Error(
                    `Invalid parent hierarchy for locality ` +
                    `${village.villageCode}`
                );
            }

            this.assertMatchingName(
                stateName,
                village.stateNameEnglish,
                `Locality ${village.villageCode} state`
            );

            this.assertMatchingName(
                district.district_name_english,
                village.districtNameEnglish,
                `Locality ${village.villageCode} district`
            );

            this.assertMatchingName(
                subDistrict.subdistrict_name_english,
                village.subdistrictNameEnglish,
                `Locality ${village.villageCode} sub-district`
            );
        }
    }

    validateCategoryDataset(
        parentDataset: ILgdParentDataset,
        records: ILgdVillageCategoryRecord[],
        stateCode: string
    ): void {
        this.validateParentDataset(parentDataset);

        const normalizedStateCode = stateCode.trim();

        const state = parentDataset.states.find(
            (record) => record.state_code === normalizedStateCode
        );

        if (!state) {
            throw new Error(
                `LGD state not found: ${normalizedStateCode}`
            );
        }

        this.assertNotEmpty(records, "Category localities");

        const districts = new Map(
            parentDataset.districts.map((record) => [
                record.district_code,
                record,
            ])
        );

        const subDistricts = new Map(
            parentDataset.subDistricts.map((record) => [
                record.subdistrict_code,
                record,
            ])
        );

        const villageCodes = new Set<string>();

        for (const record of records) {
            if (villageCodes.has(record.villageCode)) {
                throw new Error(
                    `Duplicate category village code: ${record.villageCode}`
                );
            }

            villageCodes.add(record.villageCode);

            if (record.stateCode !== normalizedStateCode) {
                throw new Error(
                    `Unexpected state code ${record.stateCode} for village ${record.villageCode}`
                );
            }

            const district = districts.get(record.districtCode);

            if (!district) {
                throw new Error(
                    `Missing district ${record.districtCode} for village ${record.villageCode}`
                );
            }

            const subDistrict = subDistricts.get(
                record.subDistrictCode
            );

            if (!subDistrict) {
                throw new Error(
                    `Missing sub-district ${record.subDistrictCode} for village ${record.villageCode}`
                );
            }

            if (district.state_code !== record.stateCode) {
                throw new Error(
                    `District-state mismatch for village ${record.villageCode}`
                );
            }

            if (subDistrict.state_code !== record.stateCode) {
                throw new Error(
                    `Sub-district-state mismatch for village ${record.villageCode}`
                );
            }

            if (
                subDistrict.district_code !== record.districtCode
            ) {
                throw new Error(
                    `Sub-district-district mismatch for village ${record.villageCode}`
                );
            }

            this.assertMatchingName(
                state.state_name_english,
                record.stateName,
                `State for village ${record.villageCode}`
            );

            this.assertMatchingName(
                district.district_name_english,
                record.districtName,
                `District for village ${record.villageCode}`
            );

            this.assertMatchingName(
                subDistrict.subdistrict_name_english,
                record.subDistrictName,
                `Sub-district for village ${record.villageCode}`
            );
        }
    }


    private createUniqueMap<T>(
        records: T[],
        getCode: (record: T) => string,
        entityName: string
    ): Map<string, T> {
        const result = new Map<string, T>();

        for (const record of records) {
            const code = getCode(record);

            if (result.has(code)) {
                throw new Error(
                    `Duplicate ${entityName.toLowerCase()} code: ${code}`
                );
            }

            result.set(code, record);
        }

        return result;
    }

    private assertNotEmpty<T>(
        records: T[],
        entityName: string
    ): void {
        if (records.length === 0) {
            throw new Error(
                `LGD dataset is empty: ${entityName}`
            );
        }
    }

    private assertMatchingName(
        expected: string,
        actual: string,
        context: string
    ): void {
        const normalize = (value: string): string =>
            value
                .normalize("NFC")
                .trim()
                .replace(/\s+/g, " ")
                .toLowerCase();

        if (normalize(expected) !== normalize(actual)) {
            throw new Error(
                `${context} name mismatch: ` +
                `expected "${expected}", received "${actual}"`
            );
        }
    }
}