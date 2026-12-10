export interface ICountryData {
  code: string;
  name: string;
}

export interface ICountryService {
  fetchCountries(): Promise<ICountryData[]>;
}