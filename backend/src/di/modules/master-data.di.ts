import {
  instanceCachingFactory,
  type DependencyContainer,
} from "tsyringe";

import { DI_TOKENS } from "../tokens.js";

// Repository interfaces
import type { IMasterDataRepository } from "../../modules/master-data/domain/repositories/master-data.repository.interface.js";
import type { IVehicleClassReferenceRepository } from "../../modules/master-data/domain/repositories/vehicle-class-reference.repository.interface.js";

import type { ILocationRepository } from "../../modules/master-data/domain/repositories/location.repository.interface.js";

// Repository implementations
import { MasterDataRepository } from "../../modules/master-data/infrastructure/repositories/master-data.repository.js";

import { LocationRepository } from "../../modules/master-data/infrastructure/repositories/location.repository.js";

// Static dropdown use cases
import { GetGenderOptionsUseCase } from "../../modules/master-data/application/use-cases/get-gender-options.use-case.js";

import { GetBloodGroupOptionsUseCase } from "../../modules/master-data/application/use-cases/get-blood-group-options.use-case.js";

import { GetRelationTypeOptionsUseCase } from "../../modules/master-data/application/use-cases/get-relation-type-options.use-case.js";

import { GetResidenceTypeOptionsUseCase } from "../../modules/master-data/application/use-cases/get-residence-type-options.use-case.js";

// Dynamic retrieval use cases
import { GetMasterDataByTypeUseCase } from "../../modules/master-data/application/use-cases/get-master-data-by-type.use-case.js";

import { GetMasterDataListUseCase } from "../../modules/master-data/application/use-cases/get-master-data-list.use-case.js";

// Management use cases
import { CreateMasterDataUseCase } from "../../modules/master-data/application/use-cases/create-master-data.use-case.js";

import { UpdateMasterDataUseCase } from "../../modules/master-data/application/use-cases/update-master-data.use-case.js";

import { UpdateMasterDataStatusUseCase } from "../../modules/master-data/application/use-cases/update-master-data-status.use-case.js";

// Geographical use cases
import { GetCountriesUseCase } from "../../modules/master-data/application/use-cases/get-countries.use-case.js";

import { GetLocationsByParentUseCase } from "../../modules/master-data/application/use-cases/get-locations-by-parent.use-case.js";

import type { ICountryService } from "../../modules/master-data/domain/services/country.service.interface.js";

import type { IPostalService } from "../../modules/master-data/domain/services/postal.service.interface.js";

import { CountryService } from "../../modules/master-data/infrastructure/services/country.service.js";

import { PostalService } from "../../modules/master-data/infrastructure/services/postal.service.js";

import { LookupPincodeUseCase } from "../../modules/master-data/application/use-cases/lookup-pincode.use-case.js";


export function registerMasterDataDependencies(
  container: DependencyContainer,
): void {
  const tokens = DI_TOKENS.MASTER_DATA;

  // ==============================
  // Repositories
  // ==============================

  container.register<IMasterDataRepository>(
    tokens.MASTER_DATA_REPOSITORY,
    {
      useFactory: instanceCachingFactory(
        () => new MasterDataRepository(),
      ),
    },
  );

  container.register<ILocationRepository>(
    tokens.LOCATION_REPOSITORY,
    {
      useFactory: instanceCachingFactory(
        () => new LocationRepository(),
      ),
    },
  );

  container.register<IVehicleClassReferenceRepository>(tokens.VEHICLE_CLASS_REFERENCE_REPOSITORY, {
    useToken: tokens.MASTER_DATA_REPOSITORY,
  });

  // ==============================
  // Static dropdown use cases
  // ==============================

  container.register<GetGenderOptionsUseCase>(
    tokens.GET_GENDER_OPTIONS_USE_CASE,
    {
      useFactory: () => new GetGenderOptionsUseCase(),
    },
  );

  container.register<GetBloodGroupOptionsUseCase>(
    tokens.GET_BLOOD_GROUP_OPTIONS_USE_CASE,
    {
      useFactory: () => new GetBloodGroupOptionsUseCase(),
    },
  );

  container.register<GetRelationTypeOptionsUseCase>(
    tokens.GET_RELATION_TYPE_OPTIONS_USE_CASE,
    {
      useFactory: () => new GetRelationTypeOptionsUseCase(),
    },
  );

  container.register<GetResidenceTypeOptionsUseCase>(
    tokens.GET_RESIDENCE_TYPE_OPTIONS_USE_CASE,
    {
      useFactory: () => new GetResidenceTypeOptionsUseCase(),
    },
  );

  // ==============================
  // Dynamic retrieval use cases
  // ==============================

  container.register<GetMasterDataByTypeUseCase>(
    tokens.GET_MASTER_DATA_BY_TYPE_USE_CASE,
    {
      useFactory: (dependencyContainer) =>
        new GetMasterDataByTypeUseCase(
          dependencyContainer.resolve<IMasterDataRepository>(
            tokens.MASTER_DATA_REPOSITORY,
          ),
        ),
    },
  );

  container.register<GetMasterDataListUseCase>(
    tokens.GET_MASTER_DATA_LIST_USE_CASE,
    {
      useFactory: (dependencyContainer) =>
        new GetMasterDataListUseCase(
          dependencyContainer.resolve<IMasterDataRepository>(
            tokens.MASTER_DATA_REPOSITORY,
          ),
        ),
    },
  );

  // ==============================
  // Management use cases
  // ==============================

  container.register<CreateMasterDataUseCase>(
    tokens.CREATE_MASTER_DATA_USE_CASE,
    {
      useFactory: (dependencyContainer) =>
        new CreateMasterDataUseCase(
          dependencyContainer.resolve<IMasterDataRepository>(
            tokens.MASTER_DATA_REPOSITORY,
          ),
        ),
    },
  );

  container.register<UpdateMasterDataUseCase>(
    tokens.UPDATE_MASTER_DATA_USE_CASE,
    {
      useFactory: (dependencyContainer) =>
        new UpdateMasterDataUseCase(
          dependencyContainer.resolve<IMasterDataRepository>(
            tokens.MASTER_DATA_REPOSITORY,
          ),
        ),
    },
  );

  container.register<UpdateMasterDataStatusUseCase>(
    tokens.UPDATE_MASTER_DATA_STATUS_USE_CASE,
    {
      useFactory: (dependencyContainer) =>
        new UpdateMasterDataStatusUseCase(
          dependencyContainer.resolve<IMasterDataRepository>(
            tokens.MASTER_DATA_REPOSITORY,
          ),
        ),
    },
  );

  // ==============================
  // Geographical use cases
  // ==============================

  container.register<GetCountriesUseCase>(
    tokens.GET_COUNTRIES_USE_CASE,
    {
      useFactory: (dependencyContainer) =>
        new GetCountriesUseCase(
          dependencyContainer.resolve<ILocationRepository>(
            tokens.LOCATION_REPOSITORY,
          ),
        ),
    },
  );

  container.register<GetLocationsByParentUseCase>(
    tokens.GET_LOCATIONS_BY_PARENT_USE_CASE,
    {
      useFactory: (dependencyContainer) =>
        new GetLocationsByParentUseCase(
          dependencyContainer.resolve<ILocationRepository>(
            tokens.LOCATION_REPOSITORY,
          ),
        ),
    },
  );
  // ==============================
  // External services
  // ==============================

  container.register<ICountryService>(
    tokens.COUNTRY_SERVICE,
    {
      useFactory: instanceCachingFactory(
        () => new CountryService(),
      ),
    },
  );

  container.register<IPostalService>(
    tokens.POSTAL_SERVICE,
    {
      useFactory: instanceCachingFactory(
        () => new PostalService(),
      ),
    },
  );

  // ==============================
  // Postal use cases
  // ==============================

  container.register<LookupPincodeUseCase>(
    tokens.LOOKUP_PINCODE_USE_CASE,
    {
      useFactory: (dependencyContainer) =>
        new LookupPincodeUseCase(
          dependencyContainer.resolve<IPostalService>(
            tokens.POSTAL_SERVICE,
          ),
        ),
    },
  );
}
