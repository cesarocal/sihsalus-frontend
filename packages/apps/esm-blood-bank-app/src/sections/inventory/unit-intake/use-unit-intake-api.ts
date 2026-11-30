import { useConfig, useSession } from '@openmrs/esm-framework';
import { useMemo } from 'react';
import { openmrsUnitIntakeApi } from '../../../api/inventory.api';
import { createMockUnitIntakeApi } from '../../../api/mock-unit-intake.api';
import type { BloodBankConfig } from '../../../config-schema';
import type { ProcessingTranslate } from '../../../shared/processing-page.component';

export function useUnitIntakeApi(t: ProcessingTranslate) {
  const { sessionLocation, user } = useSession();
  const { useMockData } = useConfig<BloodBankConfig>();
  const site = sessionLocation?.uuid;
  const storageLabel = sessionLocation?.display;
  const owner = user?.uuid;
  const api = useMemo(
    () =>
      useMockData
        ? createMockUnitIntakeApi(
            site ?? 'demo',
            (number) => t('intakeDemoSource', { number: String(number) }),
            owner,
            storageLabel ?? t('intakeDemoStorageLocation'),
          )
        : openmrsUnitIntakeApi,
    [useMockData, site, owner, storageLabel, t],
  );
  return { api, site, owner, availableSession: useMockData || !!site };
}
