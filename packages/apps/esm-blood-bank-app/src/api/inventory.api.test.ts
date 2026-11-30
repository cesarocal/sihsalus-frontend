import { openmrsFetch } from '@openmrs/esm-framework';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { newInventoryOperation } from '../sections/inventory/inventory-rules';
import type { IntakeDraft, IntakeReceipt, IntakeSubmission } from '../sections/inventory/unit-intake/unit-intake.types';
import { openmrsInventoryApi, openmrsUnitIntakeApi } from './inventory.api';
import { createMockUnitIntakeApi } from '../../test/doubles/api/mock-unit-intake.api';

vi.mock('@openmrs/esm-framework', () => ({ openmrsFetch: vi.fn() }));

const fetchMock = vi.mocked(openmrsFetch);
const base = '/ws/rest/v1/bloodbank/inventory';

function respond<T>(data: T) {
  fetchMock.mockResolvedValueOnce(Object.assign(new Response(null), { data }));
}

describe('clinical inventory API', () => {
  beforeEach(() => {
    fetchMock.mockReset();
  });

  it('reads stock and authoritative signatories from the OMOD', async () => {
    respond({ units: [], operations: [] });
    expect(await openmrsInventoryApi.list()).toEqual({
      units: [],
      operations: [],
    });
    expect(fetchMock).toHaveBeenLastCalledWith(base, {
      method: 'GET',
      rejectOnAuthFailure: true,
    });
    const signatories = {
      serviceResponsible: 'Servicio',
      epidemiologyResponsible: 'Epidemiología',
    };
    respond(signatories);
    expect(await openmrsInventoryApi.getDisposalSignatories()).toEqual(signatories);
    expect(fetchMock).toHaveBeenLastCalledWith(`${base}/disposal-signatories`, {
      method: 'GET',
      rejectOnAuthFailure: true,
    });
  });

  it('creates a seal operation then sends the previous revision on each saved transition', async () => {
    const draft = newInventoryOperation('qualitySeal');
    const ready = {
      ...draft,
      id: 'seal/test',
      stage: 'ready',
      revision: 1,
    } as const;
    respond(ready);
    expect(await openmrsInventoryApi.prepareSeal(draft)).toEqual(ready);
    expect(fetchMock).toHaveBeenLastCalledWith(`${base}/operations`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { operation: draft, action: 'prepare-seal' },
      rejectOnAuthFailure: true,
    });
    respond({ ...ready, stage: 'printRequested', revision: 2 });
    await openmrsInventoryApi.requestSealPrint(ready, 'Operator');
    expect(fetchMock).toHaveBeenLastCalledWith(`${base}/operations/seal%2Ftest/request-print`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: { operation: ready },
      rejectOnAuthFailure: true,
    });
  });
});

function newDraft(id: string): IntakeDraft {
  return {
    id,
    revision: 0,
    step: 0,
    header: { sourceId: '' },
    units: [
      {
        key: 'synthetic-draft-line',
        originalCode: '',
        component: '',
        aboGroup: '',
        rhFactor: '',
        decision: 'PENDIENTE',
      },
    ],
  };
}

describe('unit intake draft API', () => {
  beforeEach(() => {
    fetchMock.mockReset();
    sessionStorage.clear();
  });

  it('reads draft lists and sends the partial document to the authenticated draft endpoint', async () => {
    const workspace = { sources: [], intakes: [] };
    const draft = {
      ...newDraft('draft/test'),
      step: 1 as const,
      header: { sourceId: 'verified-origin', containerIdentifier: 'shipping-box' },
    };
    const saved = { ...draft, revision: 1 };
    const observedDraft: IntakeDraft = {
      ...draft,
      units: [{ ...draft.units[0], decision: 'OBSERVADA' }],
    };
    respond(workspace);
    expect(await openmrsUnitIntakeApi.list()).toEqual({
      ...workspace,
      drafts: [],
      storageLocations: [],
    });
    respond(saved);
    expect(await openmrsUnitIntakeApi.saveDraft(draft)).toEqual({ ...observedDraft, revision: 1 });
    expect(fetchMock).toHaveBeenLastCalledWith(`${base}/intakes/draft%2Ftest/draft`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: observedDraft,
      rejectOnAuthFailure: true,
    });
    const headerReceipt: IntakeReceipt = { id: draft.id, state: 'EN_REVISION', units: [] };
    respond({ ...workspace, intakes: [headerReceipt], drafts: [saved] });
    expect(await openmrsUnitIntakeApi.list()).toMatchObject({
      intakes: [headerReceipt],
      drafts: [{ ...observedDraft, revision: 1 }],
    });
  });

  it('opens an existing receipt for review and closes it using the receipt UUID', async () => {
    const review: IntakeSubmission = {
      id: 'pending/receipt',
      sourceId: 'origin',
      units: [
        {
          originalCode: 'DEMO-NEW',
          component: 'redCells',
          bloodGroup: 'O+',
          decision: 'PENDIENTE',
        },
      ],
    };
    respond(review);
    expect(await openmrsUnitIntakeApi.getReview(review.id)).toEqual({
      ...review,
      units: [{ ...review.units[0], decision: 'OBSERVADA' }],
    });
    expect(fetchMock).toHaveBeenLastCalledWith(`${base}/intakes/pending%2Freceipt/review`, {
      method: 'GET',
      rejectOnAuthFailure: true,
    });
    const closed = {
      ...review,
      units: [
        {
          ...review.units[0],
          decision: 'RECHAZADA' as const,
          integrityConforming: false,
          nonconformityReason: 'Bolsa dañada',
        },
      ],
    };
    const receipt = { id: review.id, state: 'FINALIZADO' };
    respond(receipt);
    expect(
      await openmrsUnitIntakeApi.close({
        ...closed,
        units: [{ ...closed.units[0], decision: 'ACEPTADA' }],
      }),
    ).toEqual(receipt);
    expect(fetchMock).toHaveBeenLastCalledWith(`${base}/intakes/pending%2Freceipt/close`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: closed,
      rejectOnAuthFailure: true,
    });
  });

  it('preserves saved mock drafts by owner, detects stale revisions and completes only the matching draft', async () => {
    const site = 'synthetic-site';
    const label = (number: number) => `Origin ${number}`;
    const olderReceipt: IntakeReceipt = {
      id: 'existing-receipt',
      state: 'EN_REVISION',
      stockOperationId: 'existing-operation',
      units: [
        {
          code: 'EXISTING',
          originalCode: 'DEMO-EXISTING',
          decision: 'PENDIENTE',
        },
      ],
    };
    sessionStorage.setItem(`sihsalus.blood-bank.unit-intake.v1:${site}`, JSON.stringify([olderReceipt]));
    const operator = createMockUnitIntakeApi(site, label, 'operator');
    const colleague = createMockUnitIntakeApi(site, label, 'colleague');
    const draft = newDraft('operator-receipt');
    const saved = await operator.saveDraft(draft);
    const other = await colleague.saveDraft(newDraft('colleague-receipt'));
    const reopened = createMockUnitIntakeApi(site, label, 'operator');
    expect(await reopened.list()).toMatchObject({
      drafts: [saved],
      intakes: [olderReceipt],
    });
    expect((await colleague.list()).drafts).toEqual([other]);
    await expect(reopened.saveDraft(draft)).rejects.toMatchObject({
      message: 'INTAKE_DRAFT_CONFLICT',
    });
    const firstSource = 'demo-stock-source-1';
    const updated = await reopened.saveDraft({
      ...saved,
      step: 1,
      header: { sourceId: firstSource, containerIdentifier: 'shipping-box' },
    });
    expect(updated).toMatchObject({ revision: 2, step: 1 });
    expect(await reopened.list()).toMatchObject({
      intakes: [{ id: draft.id, containerIdentifier: 'shipping-box', state: 'EN_REVISION', units: [] }, olderReceipt],
      drafts: [updated],
    });
    expect((await colleague.list()).drafts).toEqual([other]);
    await expect(colleague.saveDraft(updated)).rejects.toThrow('INTAKE_DRAFT_CONFLICT');
    const payload: IntakeSubmission = {
      id: draft.id,
      draftRevision: updated.revision,
      sourceId: 'unavailable-source',
      units: [
        {
          originalCode: 'DEMO-NEW',
          component: 'redCells',
          bloodGroup: 'O+',
          decision: 'PENDIENTE',
          screeningDocumentNumber: 'DOCUMENTO-PRUEBA',
          screeningTests: ['hiv', 'chagas'],
        },
      ],
    };
    await expect(reopened.save({ ...payload, draftRevision: saved.revision })).rejects.toThrow('INTAKE_DRAFT_CONFLICT');
    await expect(reopened.save(payload)).rejects.toThrow('INTAKE_SOURCE_UNAVAILABLE');
    expect((await reopened.list()).drafts).toEqual([updated]);
    const completed = await reopened.save({
      ...payload,
      sourceId: firstSource,
    });
    expect(completed.state).toBe('EN_REVISION');
    expect(completed.units[0]).toMatchObject({
      decision: 'OBSERVADA',
      component: 'redCells',
      bloodGroup: 'O+',
      screeningDocumentNumber: 'DOCUMENTO-PRUEBA',
      screeningTests: ['hiv', 'chagas'],
    });
    expect(await reopened.list()).toMatchObject({
      drafts: [],
      intakes: [
        expect.objectContaining({
          id: completed.id,
          stockOperationId: completed.stockOperationId,
        }),
        olderReceipt,
      ],
    });
    const review = await reopened.getReview(completed.id);
    expect(review.units[0].nonconformityReason).toBeUndefined();
    const rejection = { ...review.units[0], appearanceConforming: false };
    await expect(reopened.close({ ...review, units: [rejection] })).rejects.toThrow('INTAKE_NONCONFORMITY_REQUIRED');
    const closed = await reopened.close({
      ...review,
      units: [{ ...rejection, nonconformityReason: 'Aspecto no conforme' }],
    });
    expect(closed).toMatchObject({ state: 'FINALIZADO', units: [{ decision: 'RECHAZADA' }] });
    expect((await colleague.list()).drafts).toEqual([other]);
  });
});
