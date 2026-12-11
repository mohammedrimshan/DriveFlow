import {
  Types,
  type ClientSession,
} from "mongoose";

import {
  LocationModel,
} from "../../../modules/master-data/infrastructure/models/location.model.js";

import {
  LOCATION_SOURCE,
} from "../../../modules/master-data/infrastructure/constants/location-source.constants.js";

import {
  LGD_COUNTRY_CONFIG,
} from "../../../modules/master-data/infrastructure/constants/lgd.constants.js";

import {
  LgdProcessedReader,
} from "../../../modules/master-data/infrastructure/datasets/lgd/lgd-processed.reader.js";

import type {
  ILgdNormalizedLocation,
} from "../../../modules/master-data/infrastructure/datasets/lgd/lgd.types.js";

import {
  LocationType,
} from "../../../shared/constants/enums/index.js";

export interface ILocationSeedLevelResult {
  type: LocationType;
  total: number;
  inserted: number;
  skipped: number;
}

export interface ILocationSeedResult {
  stateCode: string;
  stateName: string;
  total: number;
  inserted: number;
  skipped: number;
  levels: ILocationSeedLevelResult[];
}

interface IResolvedLocation {
  location: ILgdNormalizedLocation;
  parentId: Types.ObjectId;
}

export class LocationSeeder {
  private readonly seedOrder: LocationType[] = [
    LocationType.STATE,
    LocationType.DISTRICT,
    LocationType.SUB_DISTRICT,
    LocationType.VILLAGE,
    LocationType.TOWN,
  ];

  private readonly batchSize = 1000;

  constructor(
    private readonly reader: LgdProcessedReader =
      new LgdProcessedReader(),
  ) {}

  public async execute(
    stateCode: string,
  ): Promise<ILocationSeedResult> {
    const dataset =
      await this.reader.readStateDataset(stateCode);

    const session =
      await LocationModel.db.startSession();

    try {
      return await session.withTransaction(
        async (): Promise<ILocationSeedResult> => {
          const locationIds = new Map<
            string,
            Types.ObjectId
          >();

          const countryId =
            await this.resolveIndiaCountry(session);

          locationIds.set(
            this.createLocationKey(
              LocationType.COUNTRY,
              LGD_COUNTRY_CONFIG.CODE,
            ),
            countryId,
          );

          const levels: ILocationSeedLevelResult[] =
            [];

          for (const type of this.seedOrder) {
            const locations =
              dataset.locations.filter(
                (location) => location.type === type,
              );

            const result = await this.seedLevel(
              type,
              locations,
              locationIds,
              session,
            );

            levels.push(result);
          }

          const inserted = levels.reduce(
            (total, level) =>
              total + level.inserted,
            0,
          );

          const skipped = levels.reduce(
            (total, level) =>
              total + level.skipped,
            0,
          );

          if (
            inserted + skipped !==
            dataset.locations.length
          ) {
            throw new Error(
              "LGD seeding result count mismatch",
            );
          }

          return {
            stateCode: dataset.stateCode,
            stateName: dataset.stateName,
            total: dataset.locations.length,
            inserted,
            skipped,
            levels,
          };
        },
      );
    } finally {
      await session.endSession();
    }
  }

  private async resolveIndiaCountry(
    session: ClientSession,
  ): Promise<Types.ObjectId> {
    const country = await LocationModel.findOne({
      source: LOCATION_SOURCE.FIRST_ORG,
      type: LocationType.COUNTRY,
      code: LGD_COUNTRY_CONFIG.CODE,
    })
      .session(session)
      .exec();

    if (!country) {
      throw new Error(
        "India country record not found. Run the country seeder first.",
      );
    }

    if (!country.isActive) {
      throw new Error(
        "India country record is inactive",
      );
    }

    if (country.parentId !== null) {
      throw new Error(
        "India country record has an invalid parent",
      );
    }

    return country._id;
  }

  private async seedLevel(
    type: LocationType,
    locations: ILgdNormalizedLocation[],
    locationIds: Map<string, Types.ObjectId>,
    session: ClientSession,
  ): Promise<ILocationSeedLevelResult> {
    let inserted = 0;
    let skipped = 0;

    for (
      let offset = 0;
      offset < locations.length;
      offset += this.batchSize
    ) {
      const batch = locations.slice(
        offset,
        offset + this.batchSize,
      );

      const resolvedLocations =
        this.resolveParentIds(
          batch,
          locationIds,
        );

      const result = await this.seedBatch(
        type,
        resolvedLocations,
        locationIds,
        session,
      );

      inserted += result.inserted;
      skipped += result.skipped;
    }

    return {
      type,
      total: locations.length,
      inserted,
      skipped,
    };
  }

  private resolveParentIds(
    locations: ILgdNormalizedLocation[],
    locationIds: Map<string, Types.ObjectId>,
  ): IResolvedLocation[] {
    return locations.map((location) => {
      const parentKey = this.createLocationKey(
        location.parentType,
        location.parentCode,
      );

      const parentId = locationIds.get(parentKey);

      if (!parentId) {
        throw new Error(
          `Unable to resolve parent ${parentKey} for ${location.type}:${location.code}`,
        );
      }

      return {
        location,
        parentId,
      };
    });
  }

  private async seedBatch(
    type: LocationType,
    resolvedLocations: IResolvedLocation[],
    locationIds: Map<string, Types.ObjectId>,
    session: ClientSession,
  ): Promise<{
    inserted: number;
    skipped: number;
  }> {
    const now = new Date();

    const operations = resolvedLocations.map(
      ({ location, parentId }) => ({
        updateOne: {
          filter: {
            source: LOCATION_SOURCE.LGD,
            type: location.type,
            code: location.code,
          },

          update: {
            $setOnInsert: {
              source: LOCATION_SOURCE.LGD,
              type: location.type,
              code: location.code,
              name: location.name,
              parentId,
              isActive: true,
              createdAt: now,
              updatedAt: now,
            },
          },

          upsert: true,
          timestamps: false,
        },
      }),
    );

    const result = await LocationModel.bulkWrite(
      operations,
      {
        ordered: true,
        timestamps: false,
        session,
      },
    );

    if (
      result.upsertedCount +
        result.matchedCount !==
      resolvedLocations.length
    ) {
      throw new Error(
        `LGD bulk write count mismatch for ${type}`,
      );
    }

    const codes = resolvedLocations.map(
      ({ location }) => location.code,
    );

    const persistedLocations =
      await LocationModel.find({
        source: LOCATION_SOURCE.LGD,
        type,
        code: {
          $in: codes,
        },
      })
        .session(session)
        .exec();

    if (
      persistedLocations.length !==
      resolvedLocations.length
    ) {
      throw new Error(
        `Persisted LGD location count mismatch for ${type}`,
      );
    }

    const persistedMap = new Map(
      persistedLocations.map((location) => [
        location.code,
        location,
      ]),
    );

    for (const {
      location,
      parentId,
    } of resolvedLocations) {
      const persisted = persistedMap.get(
        location.code,
      );

      if (!persisted) {
        throw new Error(
          `Persisted location not found: ${type}:${location.code}`,
        );
      }

      if (
        !persisted.parentId ||
        !persisted.parentId.equals(parentId)
      ) {
        throw new Error(
          `Existing location parent conflict: ${type}:${location.code}`,
        );
      }

      if (
        this.normalizeName(persisted.name) !==
        this.normalizeName(location.name)
      ) {
        throw new Error(
          `Existing location name conflict: ${type}:${location.code}`,
        );
      }

      if (!persisted.isActive) {
        throw new Error(
          `Existing location is inactive: ${type}:${location.code}`,
        );
      }

      locationIds.set(
        this.createLocationKey(
          type,
          location.code,
        ),
        persisted._id,
      );
    }

    return {
      inserted: result.upsertedCount,
      skipped: result.matchedCount,
    };
  }

  private createLocationKey(
    type: LocationType,
    code: string,
  ): string {
    return `${type}:${code}`;
  }

  private normalizeName(value: string): string {
    return value
      .normalize("NFC")
      .trim()
      .replace(/\s+/g, " ")
      .toLowerCase();
  }
}