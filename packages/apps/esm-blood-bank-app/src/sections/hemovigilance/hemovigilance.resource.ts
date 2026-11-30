import { openmrsFetch, restBaseUrl } from '@openmrs/esm-framework';
import { readLinkedFr08 } from '../transfusions/transfusion-order.resource';
import type { TransfusionOrder } from '../transfusions/transfusions.types';
import type { Fields, SavedSection, Stage, UnitCase } from './hemovigilance';

type ClinicalCase = Omit<UnitCase, 'order'> & { orderId: string; patientUuid: string };

const clinicalResource = 'bloodbank/hemovigilance';

const endpoint = (resource: string, params: Record<string, string>) =>
  `${restBaseUrl}/${resource}?${new URLSearchParams(params)}`;

async function listClinicalCases(query: { patientUuid: string } | { scope: 'queue' }): Promise<UnitCase[]> {
  const { data } = await openmrsFetch<ClinicalCase[]>(endpoint(clinicalResource, query), {
    cache: 'no-store',
    rejectOnAuthFailure: true,
  });
  const orders = new Map<string, Promise<TransfusionOrder>>();
  return Promise.all(
    data.map(async ({ orderId, patientUuid, dispatch, deliveryLocation, sections }) => {
      if ('patientUuid' in query && query.patientUuid !== patientUuid) throw new Error('FR08_RECIPIENT_MISMATCH');
      const key = `${orderId}/${patientUuid}`;
      let order = orders.get(key);
      if (!order) {
        order = readLinkedFr08(orderId, patientUuid);
        orders.set(key, order);
      }
      return { order: await order, dispatch, deliveryLocation, sections };
    }),
  );
}

export function listClinicalPatientHemovigilance(patientUuid: string) {
  return listClinicalCases({ patientUuid });
}

export function listClinicalHemovigilanceQueue() {
  return listClinicalCases({ scope: 'queue' });
}

export async function saveClinicalHemovigilance(unit: UnitCase, stage: Stage, fields: Fields): Promise<SavedSection> {
  const { order, dispatch, sections } = unit;
  const orderId = encodeURIComponent(order.id);
  const unitCode = encodeURIComponent(dispatch.unitCode);
  const { data } = await openmrsFetch<SavedSection>(
    `${restBaseUrl}/${clinicalResource}/${orderId}/units/${unitCode}/${stage}`,
    {
      method: 'PUT',
      rejectOnAuthFailure: true,
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ previous: sections[stage]?.uuid ?? '', fields }),
    },
  );
  return data;
}

function responseStatus(error: unknown) {
  return error && typeof error === 'object' && 'response' in error && error.response instanceof Response
    ? error.response.status
    : 0;
}

export function hemovigilanceSaveError(error: unknown) {
  if (error instanceof Error) {
    if (error.message === 'HEMOVIGILANCE_CONFLICT') return 'saveConflict';
    if (error.message === 'INVALID_HEMOVIGILANCE_ENCOUNTER') return 'saveVisitMissing';
  }
  const status = responseStatus(error);
  if (status === 401 || status === 403) return 'saveAccessDenied';
  if (status === 409) return 'saveConflict';
  if (status === 400) return 'saveRejected';
  return 'saveFailed';
}

export async function searchPremedications(query: string, signal: AbortSignal) {
  const { data } = await openmrsFetch<{ results: { uuid: string; display: string; retired: boolean }[] }>(
    endpoint('concept', { q: query, class: 'Drug', limit: '15', v: 'custom:(uuid,display,retired)' }),
    { signal },
  );
  return data.results.filter(({ retired }) => !retired);
}

export async function actorLicense(personUuid: string, providerUuid: string) {
  if (!personUuid || !providerUuid) return '';
  const { data } = await openmrsFetch<{
    person: { uuid: string } | null;
    retired: boolean;
    attributes: { attributeType: { display: string }; value: unknown; voided?: boolean }[];
  }>(
    endpoint(`provider/${encodeURIComponent(providerUuid)}`, {
      v: 'custom:(person:(uuid),retired,attributes:(attributeType:(display),value,voided))',
    }),
  );
  if (data.retired || data.person?.uuid !== personUuid) return '';
  const registration = data.attributes.find(
    ({ attributeType, voided }) => !voided && attributeType.display === 'Número de Colegiatura',
  )?.value;
  return typeof registration === 'string' ? registration : '';
}
