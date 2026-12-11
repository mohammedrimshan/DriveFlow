
import type {
  ICountryService,
} from "../../../modules/master-data/domain/services/country.service.interface.js";

import {
  LocationModel,
} from "../../../modules/master-data/infrastructure/models/location.model.js";

import {
  LOCATION_SOURCE,
} from "../../../modules/master-data/infrastructure/constants/location-source.constants.js";

import {
  LocationType,
} from "../../../shared/constants/enums/index.js";

export interface ICountrySeedResult {
  total: number;
  inserted: number;
  skipped: number;
}

export class CountrySeeder {
  constructor(
    private readonly countryService: ICountryService,
  ) {}

  async execute(): Promise<ICountrySeedResult> {
    const countries =
      await this.countryService.fetchCountries();

    let inserted = 0;
    let skipped = 0;

    for (const country of countries) {
      const now = new Date();

      const result = await LocationModel.updateOne(
        {
          source: LOCATION_SOURCE.FIRST_ORG,
          type: LocationType.COUNTRY,
          code: country.code,
        },
        {
          $setOnInsert: {
            source: LOCATION_SOURCE.FIRST_ORG,
            type: LocationType.COUNTRY,
            code: country.code,
            name: country.name,
            parentId: null,
            isActive: true,
            createdAt: now,
            updatedAt: now,
          },
        },
        {
          upsert: true,
          runValidators: true,
          timestamps: false,
          setDefaultsOnInsert: true,
        },
      );

      if (result.upsertedCount === 1) {
        inserted++;
      } else {
        skipped++;
      }
    }

    return {
      total: countries.length,
      inserted,
      skipped,
    };
  }
}
