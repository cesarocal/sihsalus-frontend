import { InlineNotification } from '@carbon/react';
import { useConfig, useLeftNav, userHasAccess, useSession } from '@openmrs/esm-framework';
import { AppErrorBoundary, RequirePrivilege } from '@sihsalus/esm-rbac';
import { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bloodBankPrivileges } from './access/blood-bank-privileges';
import { openmrsBloodBankApi } from './api';
import {
  type SavedBloodBankSettings,
  readBloodBankSettings,
  updateBloodBankSettings,
} from './api/blood-bank-settings.api';
import { createCollectionLabelConceptLoader } from './api/collection-label-concepts.api';
import { createLaboratoryCatalogs } from './api/laboratory-catalogs.api';
import { BloodBankApp } from './blood-bank-app.component';
import type { BloodBankConfig } from './config-schema';
import { appName, basePath, moduleName } from './constants';
import {
  type BloodBankSettings,
  defaultBloodBankSettings,
  isExpiryWarningDays,
  isStockMinimum,
} from './sections/settings/blood-bank-settings';

function BloodBankContent({ config }: { config: BloodBankConfig }) {
  const modulePath = `${globalThis.getOpenmrsSpaBase().slice(0, -1)}${basePath}`;
  const leftNav = useMemo(() => ({ name: 'blood-bank-nav-slot', basePath: modulePath }), [modulePath]);
  useLeftNav(leftNav);
  const { collectionLabelConcepts, laboratoryCatalogs } = config;
  const { authenticated, sessionLocation, user } = useSession();
  const locationUuid = sessionLocation?.uuid;
  const [persisted, setPersisted] = useState<{ locationUuid: string; settings: SavedBloodBankSettings }>();
  const defaults = defaultBloodBankSettings(config);
  const realSettings = persisted?.locationUuid === locationUuid ? persisted?.settings : undefined;
  const settings = realSettings ?? defaults;
  const canConfigure = authenticated && userHasAccess([bloodBankPrivileges.module, bloodBankPrivileges.settings], user);
  const canLoadSettings = Boolean(authenticated && (canConfigure || userHasAccess(bloodBankPrivileges.inventory, user)));
  const defaultWarningDays = defaults.expiryWarningDays;

  useEffect(() => {
    setPersisted(undefined);
    if (!locationUuid || !canLoadSettings) return;
    let current = true;
    void readBloodBankSettings(locationUuid, defaultWarningDays)
      .then((settings) => {
        if (current) setPersisted({ locationUuid, settings });
      })
      .catch(() => {
        if (current) setPersisted(undefined);
      });
    return () => {
      current = false;
    };
  }, [locationUuid, canLoadSettings, defaultWarningDays]);

  const canSave = Boolean(canConfigure && locationUuid && realSettings);
  const saveSettings = async (next: BloodBankSettings) => {
    if (
      !canSave ||
      !locationUuid ||
      !realSettings ||
      !isExpiryWarningDays(next.expiryWarningDays) ||
      !Object.values(next.stockMinimums).every(isStockMinimum)
    )
      throw new Error('BLOOD_BANK_SETTINGS_UNAVAILABLE');

    const persistedSettings = await updateBloodBankSettings(locationUuid, { ...next, revision: realSettings.revision });
    setPersisted((current) =>
      current?.locationUuid === locationUuid ? { locationUuid, settings: persistedSettings } : current,
    );
  };
  const api = useMemo(() => {
    const concepts = collectionLabelConcepts ?? {};
    const catalogs = createLaboratoryCatalogs(laboratoryCatalogs ?? {}, concepts.anticoagulantSetUuid);
    return {
      ...openmrsBloodBankApi,
      collection: {
        ...openmrsBloodBankApi.collection,
        listLabelConcepts: createCollectionLabelConceptLoader(concepts),
      },
      fractionation: {
        ...openmrsBloodBankApi.fractionation,
        listLabelConcepts: (field: Parameters<typeof catalogs.listLabelConcepts>[0]) => {
          const options = {
            anticoagulant: concepts.anticoagulantSetUuid,
            storageTemperature: laboratoryCatalogs?.storageTemperatureSetUuid,
            antibodies: laboratoryCatalogs?.irregularAntibodySetUuid,
          };
          return options[field]
            ? catalogs.listLabelConcepts(field)
            : openmrsBloodBankApi.fractionation.listLabelConcepts(field);
        },
        getModifierLocation: catalogs.getModifierLocation,
        modifierLocationUuid: laboratoryCatalogs?.modifierLocationUuid,
      },
      screening: { ...openmrsBloodBankApi.screening, listAdditionalTestConcepts: catalogs.listAdditionalTestConcepts },
    };
  }, [collectionLabelConcepts, laboratoryCatalogs]);

  return (
    <BloodBankApp
      api={api}
      settings={settings}
      saveSettings={canSave ? saveSettings : undefined}
      settingsLocationUuid={locationUuid && (realSettings ? locationUuid : `${locationUuid}:pending`)}
      transfusionOrders={config.transfusionOrders}
      basename={modulePath}
      router="browser"
    />
  );
}

export default function Root() {
  const config = useConfig<BloodBankConfig>();
  const { t } = useTranslation(moduleName);

  return (
    <AppErrorBoundary appName={appName}>
      <RequirePrivilege privilege={bloodBankPrivileges.module}>
        {config.enabled ? (
          <BloodBankContent config={config} />
        ) : (
          <InlineNotification
            hideCloseButton
            kind="info"
            title={t('moduleDisabled', 'Banco de Sangre deshabilitado')}
          />
        )}
      </RequirePrivilege>
    </AppErrorBoundary>
  );
}
