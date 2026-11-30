import { type FetchResponse, openmrsFetch } from '@openmrs/esm-framework';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { transfusionRequestsMock } from '../../../test/doubles/mocks/transfusions.mock';
import { readLinkedFr08 } from '../transfusions/transfusion-order.resource';
import { type Dispatch, reportDefaults, type UnitCase, validStage } from './hemovigilance';
import {
  hemovigilanceSaveError,
  listClinicalPatientHemovigilance,
  saveClinicalHemovigilance,
} from './hemovigilance.resource';

vi.mock('@openmrs/esm-framework', () => ({ openmrsFetch: vi.fn(), restBaseUrl: '/ws/rest/v1' }));
vi.mock('../transfusions/transfusion-order.resource', () => ({ readLinkedFr08: vi.fn() }));

const order = transfusionRequestsMock()[0].order;
const actor = { name: 'Operadora de prueba', personUuid: 'operator-id', license: '' };
const dispatch: Dispatch = {
  unitCode: 'UNIT-A',
  lot: 'LOT-A',
  component: 'redCells',
  bloodGroup: 'O+',
  seal: 'SEAL-A',
  deliveredAt: '2026-11-19T15:00:00Z',
};
const fields = { conductionDate: '2026-11-19', startTime: '10:00', endTime: '11:00', time0: '10:15' };
const saved = { uuid: 'conduction-a', at: dispatch.deliveredAt, actor, fields };

afterEach(() => vi.resetAllMocks());

describe('hemovigilance records', () => {
  it('keeps the FR02 and conduction attached to their exact dispatched unit', async () => {
    vi.mocked(readLinkedFr08).mockResolvedValue(order);
    const references = { orderId: order.id, patientUuid: order.patientId, deliveryLocation: 'Hospital Ejemplo' };
    vi.mocked(openmrsFetch).mockResolvedValue({
      data: [
        { ...references, dispatch, sections: { report: { ...saved, uuid: 'report-a' } } },
        { ...references, dispatch: { ...dispatch, unitCode: 'UNIT-B' }, sections: { conduction: saved } },
      ],
    } as FetchResponse<unknown>);

    const [first, second] = await listClinicalPatientHemovigilance(order.patientId);
    expect(first.sections.report?.uuid).toBe('report-a');
    expect(first.deliveryLocation).toBe('Hospital Ejemplo');
    expect(first.sections.conduction).toBeUndefined();
    expect(second.sections.report).toBeUndefined();
    expect(second.sections.conduction?.uuid).toBe(saved.uuid);
    expect(readLinkedFr08).toHaveBeenCalledTimes(1);
  });

  it('surfaces a rejected concurrent write without retrying the submission', async () => {
    const conflict = { response: new Response(null, { status: 409 }) };
    vi.mocked(openmrsFetch).mockRejectedValueOnce(conflict);
    const unit: UnitCase = { order, dispatch, sections: { conduction: saved } };
    await expect(saveClinicalHemovigilance(unit, 'conduction', fields)).rejects.toBe(conflict);
    expect(hemovigilanceSaveError(conflict)).toBe('saveConflict');
    expect(openmrsFetch).toHaveBeenCalledTimes(1);
  });

  it('copies actual start and volume without classifying monitoring readings as pre/post', () => {
    const report = reportDefaults({ startTime: '10:02', transfused: '150', temperature0: '37', temperature4: '39' });
    expect(report).toMatchObject({ startTime: '10:02', transfused: '150' });
    expect(report).not.toHaveProperty('temperatureAfter');
  });

  it('rejects unordered monitoring times', () => {
    expect(validStage('conduction', { ...fields, time1: '10:14' }, {})).toBe(false);
  });

  it('rejects edits to a finalized monitoring sheet', () => {
    expect(validStage('conduction', { ...fields, endTime: '10:30' }, { conduction: saved })).toBe(false);
  });

  it('requires the FR02 start and suspension times to match the saved start and end times', () => {
    const report = { ...reportDefaults(fields), transfused: '100', headache: 'yes' };
    expect(validStage('report', report, { conduction: saved })).toBe(true);
    expect(validStage('report', { ...report, stopTime: '10:30' }, { conduction: saved })).toBe(false);
  });
});
