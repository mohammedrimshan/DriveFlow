import type {
  Model,
  HydratedDocument,
} from "mongoose";

import type {
  IBaseRepository,
} from "../../../shared/interfaces/base.repository.interface.js";

export abstract class BaseRepository<
  TModel extends object,
  TEntity,
  TCreate
> implements IBaseRepository<TEntity, TCreate> {

  protected constructor(
    protected readonly model: Model<TModel>
  ) {}

  protected abstract toEntity(
    document: HydratedDocument<TModel>
  ): TEntity;

  protected abstract toPersistence(
    data: TCreate
  ): Partial<TModel>;

  async create(data: TCreate): Promise<TEntity> {
    const document = await this.model.create(
      this.toPersistence(data)
    );

    return this.toEntity(document);
  }

  async findById(id: string): Promise<TEntity | null> {
    const document = await this.model
      .findById(id)
      .exec();

    return document
      ? this.toEntity(document)
      : null;
  }
}