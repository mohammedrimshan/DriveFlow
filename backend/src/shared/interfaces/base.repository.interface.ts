export interface IBaseRepository<TEntity, TCreate> {
  create(data: TCreate): Promise<TEntity>;

  findById(id: string): Promise<TEntity | null>;
}