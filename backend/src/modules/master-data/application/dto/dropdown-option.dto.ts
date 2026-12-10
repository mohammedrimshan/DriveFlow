export interface IDropdownOptionDTO<
  TValue extends string = string,
> {
  value: TValue;
  label: string;
}