import type { BloodBankConfig } from '../../config-schema';
import { componentTypes } from '../laboratory/fractionation/fractionation-rules';
import type { ComponentType } from '../laboratory/fractionation/fractionation.types';

export const defaultExpiryWarningDays = 7;
export const maxExpiryWarningDays = 365;
export const signatoryLookupError = 'BLOOD_BANK_SETTINGS_SIGNATORY_UNAVAILABLE';

export type StockMinimums = Partial<Record<ComponentType, number>>;

export interface BloodBankSettings {
  expiryWarningDays: number;
  stockMinimums: StockMinimums;
  inventoryCardComponents: readonly ComponentType[];
  servicePersonUuid: string;
  epidemiologyPersonUuid: string;
}

export const isExpiryWarningDays = (value: number | undefined): value is number =>
  value !== undefined && Number.isInteger(value) && value >= 1 && value <= maxExpiryWarningDays;

export const isStockMinimum = (value: unknown): value is number =>
  typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;

export function defaultBloodBankSettings(config?: BloodBankConfig): BloodBankSettings {
  const days = config?.dashboardExpiryWarningDays;
  return {
    expiryWarningDays: isExpiryWarningDays(days) ? days : defaultExpiryWarningDays,
    stockMinimums: {},
    inventoryCardComponents: componentTypes,
    servicePersonUuid: '',
    epidemiologyPersonUuid: '',
  };
}
