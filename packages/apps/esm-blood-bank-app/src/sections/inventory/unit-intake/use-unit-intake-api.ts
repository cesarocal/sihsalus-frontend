import { useSession } from '@openmrs/esm-framework';
import { openmrsUnitIntakeApi } from '../../../api/inventory.api';

export function useUnitIntakeApi() {
  const { sessionLocation, user } = useSession();
  const site = sessionLocation?.uuid;
  return { api: openmrsUnitIntakeApi, site, owner: user?.uuid, availableSession: !!site };
}
