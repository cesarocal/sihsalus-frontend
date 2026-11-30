import { type FetchResponse, openmrsFetch, showSnackbar } from '@openmrs/esm-framework';
import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import english from '../../../translations/en.json';
import spanish from '../../../translations/es.json';
import { bloodBankPrivileges } from '../../access/blood-bank-privileges';
import { createDisposalSignatoriesLoader } from '../../api/inventory.api';
import { mockBloodBankApi } from '../../api/mock-blood-bank.api';
import { createMockInventoryApi } from '../../api/mock-inventory.api';
import { printDocument } from '../../shared/print-document';
import { readDashboardShortcut } from '../dashboard/dashboard-shortcuts';
import { componentTypes } from '../laboratory/fractionation/fractionation-rules';
import { disposalCauses } from './disposal-causes';
import { DisposalAct, QualitySeals } from './inventory-documents.component';
import { InventoryPage } from './inventory-page.component';
import { newInventoryOperation } from './inventory-rules';
import { disposalOperation, sealOperation, seedInventoryReadyUnits } from './inventory-test-fixtures';
import { InventoryWorkflow } from './inventory-workflow.component';
import { intakeChecks } from './unit-intake/unit-intake.types';
import type { IntakeDraft, IntakeReceipt, IntakeSubmission, IntakeWorkspace } from './unit-intake/unit-intake.types';

const sessionPerson = vi.hoisted(() => ({
  uuid: 'operator-person',
  display: 'Operador de prueba',
  preferredName: undefined as { givenName: string; familyName: string } | undefined,
}));
const allowedPrivileges = vi.hoisted(() => new Set<string>());

vi.mock('@openmrs/esm-framework', () => ({
  useConfig: () => ({ useMockData: false }),
  useSession: () => ({
    authenticated: true,
    user: {
      username: 'operador.prueba',
      display: 'operador.prueba',
      person: sessionPerson,
    },
    sessionLocation: {
      uuid: 'inventory-test-location',
      display: 'Hospital DEMO',
    },
  }),
  userHasAccess: (privilege: string) => allowedPrivileges.has(privilege),
  openmrsFetch: vi.fn(),
  restBaseUrl: '/ws/rest/v1',
  formatDatetime: () => '06 oct 2026, 12:00',
  showSnackbar: vi.fn(),
  StockManagementPictogram: () => <svg />,
  PageHeader: ({ children }: { children: ReactNode }) => <header>{children}</header>,
  PageHeaderContent: ({ title }: { title: string }) => <div>{title}</div>,
}));
vi.mock('react-i18next', () => ({
  useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }),
}));
vi.mock(import('../../shared/print-document'), async (original) => ({
  ...(await original()),
  printDocument: vi.fn(),
}));
vi.mock('./inventory.scss', () => ({
  default: { expiringRow: 'expiringRow' },
}));
const t = (key: string) => (spanish.processing as Record<string, string>)[key] ?? key;
const signatories = {
  serviceResponsible: 'Rosa Torres',
  epidemiologyResponsible: 'Elena Díaz',
};
const inventoryApi = () => ({
  ...createMockInventoryApi(),
  getDisposalSignatories: async () => signatories,
});
const instance = () => ({
  ...mockBloodBankApi,
  inventory: inventoryApi(),
});

const intakeUrl = '/ws/rest/v1/bloodbank/inventory/intakes';
const intakeSource = { id: 'intake-source', label: 'Centro de prueba' };
const intakeStorageLocation = {
  id: 'inventory-test-location',
  label: 'Almacén de prueba',
};

function mockIntakeStorage(initialDraft?: IntakeDraft, otherReceipts: IntakeReceipt[] = []) {
  let draft = initialDraft;
  let receipt: IntakeReceipt | undefined;
  const saveDraft = vi.fn((input: IntakeDraft) => {
    draft = { ...input, revision: input.revision + 1 };
    if (input.step === 1) {
      receipt = {
        id: input.id,
        state: 'EN_REVISION',
        source: intakeSource.label,
        containerIdentifier: input.header.containerIdentifier,
        units: [],
      };
    }
    return draft;
  });
  const registerReceipt = vi.fn<(input: IntakeSubmission) => Promise<IntakeReceipt>>();
  vi.mocked(openmrsFetch).mockImplementation(async (path, options) => {
    if (options?.method === 'GET' && path === intakeUrl) {
      const workspace: IntakeWorkspace = {
        sources: [intakeSource],
        storageLocations: [intakeStorageLocation],
        intakes: receipt ? [receipt, ...otherReceipts] : otherReceipts,
        drafts: draft ? [draft] : [],
      };
      return { data: workspace } as FetchResponse<IntakeWorkspace>;
    }
    if (options?.method === 'PUT') {
      const input = options.body as IntakeDraft;
      expect(path).toBe(`${intakeUrl}/${input.id}/draft`);
      return { data: saveDraft(input) } as FetchResponse<IntakeDraft>;
    }
    if (options?.method === 'POST' && path === intakeUrl) {
      receipt = await registerReceipt(options.body as IntakeSubmission);
      draft = undefined;
      return { data: receipt } as FetchResponse<IntakeReceipt>;
    }
    throw new Error('Unexpected request in intake test');
  });
  return { saveDraft, registerReceipt };
}

const changeIntakeField = (modal: ReturnType<typeof within>, field: string, value: string) =>
  fireEvent.change(modal.getByLabelText(t(field)), { target: { value } });

describe('inventory selection, seals and disposal UI', () => {
  beforeEach(() => {
    sessionStorage.clear();
    allowedPrivileges.clear();
    allowedPrivileges.add(bloodBankPrivileges.inventoryQualitySeal);
    sessionPerson.display = 'Operador de prueba';
    sessionPerson.preferredName = undefined;
    vi.mocked(openmrsFetch).mockReset();
    vi.clearAllMocks();
    vi.mocked(printDocument).mockReset();
  });
  it.each([
    ['tipo I', [bloodBankPrivileges.inventoryIntake], true, false],
    ['tipo II', [bloodBankPrivileges.inventoryQualitySeal], false, true],
    ['sin privilegio de operación', [], false, false],
    [
      'con ambos privilegios',
      [bloodBankPrivileges.inventoryIntake, bloodBankPrivileges.inventoryQualitySeal],
      true,
      true,
    ],
  ] as const)('muestra solo las acciones autorizadas para %s', async (_profile, privileges, canIntake, canSeal) => {
    allowedPrivileges.clear();
    for (const privilege of privileges) allowedPrivileges.add(privilege);
    render(<InventoryPage api={instance()} />);
    await screen.findByRole('checkbox', {
      name: 'Seleccionar BB-SELLO-DEMO-001',
    });

    const intake = screen.queryByRole('button', {
      name: t('inventoryIntake'),
    });
    const qualitySeal = screen.queryByRole('button', {
      name: t('inventoryQualitySeal'),
    });
    expect(Boolean(intake)).toBe(canIntake);
    expect(Boolean(qualitySeal)).toBe(canSeal);
    expect(
      screen.getByRole('button', {
        name: t(
          canIntake
            ? canSeal
              ? 'inventoryFullHistory'
              : 'inventoryIntakeDisposalHistory'
            : canSeal
              ? 'inventoryHistory'
              : 'inventoryDisposalHistory',
        ),
      }),
    ).toBeEnabled();
  });

  it.each([
    ['tipo I', bloodBankPrivileges.inventoryIntake, false],
    ['tipo II', bloodBankPrivileges.inventoryQualitySeal, true],
  ] as const)('ofrece el filtro de estados de %s sin cambiar los estados de las unidades', async (_profile, privilege, canSeal) => {
    allowedPrivileges.clear();
    allowedPrivileges.add(privilege);
    const api = instance();
    const workspace = await api.inventory.list();
    const unit = workspace.units[0];
    vi.spyOn(api.inventory, 'list').mockResolvedValue({
      ...workspace,
      units: [
        {
          ...unit,
          id: 'UNIDAD-SELLO',
          status: 'Sello pendiente',
          screeningResult: 'nonReactive',
        },
        {
          ...unit,
          id: 'UNIDAD-CUARENTENA',
          status: 'Cuarentena',
          screeningResult: 'pending',
        },
      ],
    });
    const sealShortcut = readDashboardShortcut(
      new URLSearchParams({
        status: 'Sello pendiente',
        category: 'seal',
      }).toString(),
    );
    render(<InventoryPage api={api} shortcut={canSeal ? undefined : sealShortcut} />);

    const sealRow = await screen.findByRole('row', { name: /UNIDAD-SELLO/ });
    const quarantineRow = screen.getByRole('row', {
      name: /UNIDAD-CUARENTENA/,
    });
    const filter = screen.getByRole('combobox', { name: t('status') });
    const allowed = [
      'allStatuses',
      'quarantine',
      'inventorySuitable',
      'inventoryUnsuitable',
      'inventoryCompatibilityTesting',
      'inventoryReservedTransfusion',
      'inventoryReturnInspection',
      'inventoryReturnRejected',
      'inventoryDisposalInProgress',
      ...(canSeal
        ? ['inventorySealPending', 'fractionationInLab', 'inventoryReserved', 'inventoryPendingTransfer']
        : []),
    ];
    expect(
      within(filter)
        .getAllByRole('option')
        .map(({ textContent }) => textContent)
        .sort(),
    ).toEqual(allowed.map(t).sort());
    expect(filter).toHaveValue('');
    expect(within(sealRow).getByText(t('inventorySealPending'))).toBeInTheDocument();
    expect(within(quarantineRow).getByText(t('quarantine'))).toBeInTheDocument();

    fireEvent.change(filter, {
      target: { value: canSeal ? 'Sello pendiente' : 'Cuarentena' },
    });
    expect(canSeal ? sealRow : quarantineRow).toBeInTheDocument();
    expect(canSeal ? quarantineRow : sealRow).not.toBeInTheDocument();
  });

  it('guarda datos de recepción antes de capturar los hemocomponentes y conserva el avance si falla el registro', async () => {
    allowedPrivileges.clear();
    allowedPrivileges.add(bloodBankPrivileges.inventoryIntake);
    const { saveDraft, registerReceipt } = mockIntakeStorage();
    const receipt: IntakeReceipt = {
      id: 'created-intake',
      state: 'EN_REVISION',
      stockOperationId: 'intake-receipt',
      source: intakeSource.label,
      units: [
        {
          code: 'EXT-SYNTHETIC',
          originalCode: 'ORIGEN-1',
          decision: 'OBSERVADA',
        },
      ],
    };
    registerReceipt
      .mockRejectedValueOnce({
        responseBody: {
          error: 'INTERNAL_ERROR',
          details: 'private server details',
        },
      })
      .mockImplementationOnce(async ({ id }) => ({ ...receipt, id }));

    render(<InventoryPage api={instance()} />);
    fireEvent.click(screen.getByRole('button', { name: t('inventoryIntake') }));
    const dialog = screen.getByRole('dialog', { name: t('inventoryIntake') });
    const modal = within(dialog);
    await modal.findByRole('option', { name: intakeSource.label });
    expect(modal.queryByRole('heading', { name: t('intakeReception') })).not.toBeInTheDocument();
    expect(modal.getAllByRole('combobox')[0]).toHaveAccessibleName(t('intakeSourceCenter'));
    expect(modal.queryByRole('button', { name: t('inventoryResume') })).not.toBeInTheDocument();
    expect(modal.queryByLabelText(t('fractionationComponent'))).not.toBeInTheDocument();
    expect(modal.queryByLabelText(/registrador de temperatura|referencia|entrada de almacén/i)).not.toBeInTheDocument();
    expect(modal.getByLabelText(t('intakeTemperature'))).toBeInTheDocument();
    fireEvent.click(modal.getByRole('button', { name: t('intakeSaveReceptionAndContinue') }));
    expect(await modal.findByText(t('intakeChooseSourceError'))).toBeInTheDocument();
    expect(saveDraft).not.toHaveBeenCalled();
    changeIntakeField(modal, 'intakeSourceCenter', intakeSource.id);
    fireEvent.click(modal.getByRole('button', { name: t('intakeSaveReceptionAndContinue') }));

    await modal.findByRole('heading', { name: t('intakeReceivedUnits') });
    expect(modal.queryByRole('button', { name: t('previous') })).not.toBeInTheDocument();
    expect(modal.queryByLabelText(t('intakeSourceCenter'))).not.toBeInTheDocument();
    expect(saveDraft).toHaveBeenCalledOnce();
    const firstDraft = saveDraft.mock.calls[0][0];
    expect(firstDraft).toMatchObject({
      revision: 0,
      step: 1,
      header: { sourceId: intakeSource.id },
    });
    expect(registerReceipt).not.toHaveBeenCalled();
    expect(modal.queryByLabelText(t('intakeOriginCode'))).not.toBeInTheDocument();
    changeIntakeField(modal, 'fractionationComponent', 'redCells');
    expect(dialog.querySelector('[data-intake-component-preview] svg')).toBeInTheDocument();
    changeIntakeField(modal, 'intakeOriginCode', 'ORIGEN-1');
    changeIntakeField(modal, 'aboGroup', 'A');
    const submit = () => fireEvent.click(modal.getByRole('button', { name: t('intakeSave') }));
    submit();
    expect(await modal.findByText(t('intakeUnitRequiredError'))).toBeInTheDocument();
    expect(registerReceipt).not.toHaveBeenCalled();
    changeIntakeField(modal, 'rhFactor', '+');
    changeIntakeField(modal, 'intakeCheck_identificationConforming', 'true');
    changeIntakeField(modal, 'intakeScreeningDocumentNumber', 'INFORME-DE-PRUEBA');
    fireEvent.click(modal.getByRole('checkbox', { name: t('screeningTest_hiv') }));
    const outcome = modal.getByLabelText(t('intakeDecision'));
    expect(outcome).toHaveValue(t('intakeStatus_OBSERVADA'));
    expect(outcome).toHaveAttribute('readonly');
    expect(modal.queryByLabelText(t('intakeNonconformity'))).not.toBeInTheDocument();
    submit();
    await modal.findByText(t('intakeSaveFailed'));
    expect(modal.queryByText('private server details')).not.toBeInTheDocument();
    expect(modal.getByLabelText(t('intakeOriginCode'))).toHaveValue('ORIGEN-1');
    expect(modal.getByLabelText(t('aboGroup'))).toHaveValue('A');
    expect(modal.getByLabelText(t('rhFactor'))).toHaveValue('+');
    expect(showSnackbar).not.toHaveBeenCalledWith(expect.objectContaining({ title: t('intakeSaved') }));
    submit();
    await modal.findByText('ORIGEN-1');
    expect(modal.queryByText(/EXT-SYNTHETIC/)).not.toBeInTheDocument();
    expect(modal.getByText(t('intakeSavedHelp'))).toBeInTheDocument();
    expect(showSnackbar).toHaveBeenCalledWith(expect.objectContaining({ title: t('intakeSaved') }));
    const finalSubmission: IntakeSubmission = {
      id: firstDraft.id,
      draftRevision: 1,
      sourceId: intakeSource.id,
      units: [
        {
          originalCode: 'ORIGEN-1',
          component: 'redCells',
          bloodGroup: 'A+',
          decision: 'OBSERVADA',
          identificationConforming: true,
          screeningDocumentNumber: 'INFORME-DE-PRUEBA',
          screeningTests: ['hiv'],
        },
      ],
    };
    expect(registerReceipt.mock.calls).toEqual([[finalSubmission], [finalSubmission]]);
  });

  it('guarda una recepción al salir y continúa los avances de sus bolsas desde el historial', async () => {
    allowedPrivileges.clear();
    allowedPrivileges.add(bloodBankPrivileges.inventoryIntake);
    const { saveDraft, registerReceipt } = mockIntakeStorage();
    render(<InventoryPage api={instance()} />);
    const dialog = () => within(screen.getByRole('dialog', { name: t('inventoryIntake') }));
    const leave = async () => {
      fireEvent.click(dialog().getByRole('button', { name: t('close') }));
      const exit = within(await screen.findByRole('dialog', { name: t('exitTitle') }));
      expect(exit.getByRole('checkbox', { name: t('saveBeforeExit') })).toBeChecked();
      await act(async () => {
        fireEvent.click(exit.getByRole('button', { name: t('leave') }));
      });
    };
    const continueFromHistory = async () => {
      const title = t('inventoryIntakeDisposalHistory');
      await waitFor(() => expect(screen.getByRole('button', { name: title })).toBeEnabled());
      fireEvent.click(screen.getByRole('button', { name: title }));
      const history = within(screen.getByRole('dialog', { name: title }));
      const row = within(await history.findByRole('row', { name: /CONTENEDOR-PRUEBA/ }));
      expect(row.getByText(t('inventoryOperationInProgress'))).toBeInTheDocument();
      fireEvent.click(row.getByRole('button', { name: t('intakeContinue') }));
      const resumed = dialog();
      await resumed.findByRole('heading', { name: t('intakeReceivedUnits') });
      expect(resumed.queryByLabelText(t('intakeSourceCenter'))).not.toBeInTheDocument();
      return resumed;
    };
    fireEvent.click(screen.getByRole('button', { name: t('inventoryIntake') }));
    const reception = dialog();
    await reception.findByRole('option', { name: intakeSource.label });
    changeIntakeField(reception, 'intakeContainer', 'CONTENEDOR-PRUEBA');
    await leave();
    expect(await reception.findByText(t('intakeChooseSourceError'))).toBeInTheDocument();
    expect(saveDraft).not.toHaveBeenCalled();
    changeIntakeField(reception, 'intakeSourceCenter', intakeSource.id);
    changeIntakeField(reception, 'intakeTemperature', '4');
    await leave();
    expect(await reception.findByText(t('intakeMeasurementError'))).toBeInTheDocument();
    expect(saveDraft).not.toHaveBeenCalled();
    changeIntakeField(reception, 'intakeMeasuredAt', '2026-10-01T10:00');
    await leave();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: t('inventoryIntake') })).not.toBeInTheDocument());
    expect(saveDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({
        step: 1,
        revision: 0,
        header: {
          sourceId: intakeSource.id,
          containerIdentifier: 'CONTENEDOR-PRUEBA',
          receptionTemperatureC: 4,
          measuredAt: '2026-10-01T10:00',
        },
      }),
    );
    const modal = await continueFromHistory();
    changeIntakeField(modal, 'fractionationComponent', 'redCells');
    changeIntakeField(modal, 'intakeOriginCode', 'PARCIAL-1');
    changeIntakeField(modal, 'aboGroup', 'O');
    await leave();
    await waitFor(() => expect(screen.queryByRole('dialog', { name: t('inventoryIntake') })).not.toBeInTheDocument());
    expect(saveDraft).toHaveBeenCalledTimes(2);
    expect(saveDraft).toHaveBeenLastCalledWith(
      expect.objectContaining({
        id: saveDraft.mock.calls[0][0].id,
        step: 1,
        revision: 1,
        header: expect.objectContaining({
          sourceId: intakeSource.id,
          containerIdentifier: 'CONTENEDOR-PRUEBA',
        }),
        units: [
          expect.objectContaining({
            originalCode: 'PARCIAL-1',
            aboGroup: 'O',
            rhFactor: '',
          }),
        ],
      }),
    );
    expect(registerReceipt).not.toHaveBeenCalled();

    const reopened = await continueFromHistory();
    expect(reopened.getByLabelText(t('intakeOriginCode'))).toHaveValue('PARCIAL-1');
    expect(reopened.getByLabelText(t('aboGroup'))).toHaveValue('O');
    expect(reopened.getByLabelText(t('rhFactor'))).toHaveValue('');
    expect(registerReceipt).not.toHaveBeenCalled();
  });

  it('continúa un borrador anterior sin cabecera y exige validar su centro antes de guardar la recepción', async () => {
    allowedPrivileges.clear();
    allowedPrivileges.add(bloodBankPrivileges.inventoryIntake);
    const legacy: IntakeDraft = {
      id: 'borrador-anterior',
      revision: 3,
      step: 0,
      header: {
        sourceId: 'centro-inactivo',
        containerIdentifier: 'CONTENEDOR-ANTERIOR',
      },
      units: [
        {
          key: 'bolsa-anterior',
          originalCode: '',
          component: '',
          aboGroup: '',
          rhFactor: '',
          decision: 'PENDIENTE',
        },
      ],
    };
    const { saveDraft } = mockIntakeStorage(legacy, [
      {
        id: 'recepcion-ajena',
        containerIdentifier: 'CONTENEDOR-AJENO',
        state: 'EN_REVISION',
        units: [],
      },
    ]);
    render(<InventoryPage api={instance()} />);
    const title = t('inventoryIntakeDisposalHistory');
    await waitFor(() => expect(screen.getByRole('button', { name: title })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: title }));
    const history = within(screen.getByRole('dialog', { name: title }));
    const foreign = within(await history.findByRole('row', { name: /CONTENEDOR-AJENO/ }));
    expect(foreign.queryByRole('button', { name: t('intakeContinue') })).not.toBeInTheDocument();
    const row = within(await history.findByRole('row', { name: /CONTENEDOR-ANTERIOR/ }));
    fireEvent.click(row.getByRole('button', { name: t('intakeContinue') }));
    const modal = within(screen.getByRole('dialog', { name: t('inventoryIntake') }));
    await modal.findByRole('option', { name: intakeSource.label });
    expect(modal.getByLabelText(t('intakeContainer'))).toHaveValue('CONTENEDOR-ANTERIOR');
    const continueButton = modal.getByRole('button', { name: t('intakeSaveReceptionAndContinue') });
    fireEvent.click(continueButton);
    await modal.findByText(t('intakeChooseSourceError'));
    expect(saveDraft).not.toHaveBeenCalled();
    changeIntakeField(modal, 'intakeSourceCenter', intakeSource.id);
    fireEvent.click(continueButton);
    await modal.findByRole('heading', { name: t('intakeReceivedUnits') });
    expect(saveDraft).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        id: legacy.id,
        revision: 3,
        step: 1,
        header: { ...legacy.header, sourceId: intakeSource.id },
      }),
    );
  });

  it('explica que falta configurar un centro de procedencia sin pedir un borrador', async () => {
    allowedPrivileges.add(bloodBankPrivileges.inventoryIntake);
    const workspace = { sources: [], intakes: [], drafts: [] };
    vi.mocked(openmrsFetch).mockResolvedValueOnce({
      data: workspace,
    } as FetchResponse<typeof workspace>);

    render(<InventoryPage api={instance()} />);
    fireEvent.click(screen.getByRole('button', { name: t('inventoryIntake') }));
    const modal = within(screen.getByRole('dialog', { name: t('inventoryIntake') }));

    await modal.findByText(t('intakeNoSources'));
    expect(modal.queryByRole('button', { name: t('intakeSave') })).not.toBeInTheDocument();
    expect(openmrsFetch).toHaveBeenCalledTimes(1);
  });

  it('cierra una recepción con la bolsa aceptada solo después de comprobar sus controles', async () => {
    allowedPrivileges.clear();
    allowedPrivileges.add(bloodBankPrivileges.inventoryIntake);
    const { registerReceipt } = mockIntakeStorage();
    registerReceipt.mockImplementation(async ({ id }) => ({
      id,
      state: 'FINALIZADO',
      stockOperationId: 'stock-operation-demo',
      units: [
        {
          code: 'EXT-CONFORME',
          originalCode: 'CÓDIGO-CONFORME',
          decision: 'ACEPTADA',
        },
      ],
    }));
    render(<InventoryPage api={instance()} />);
    fireEvent.click(screen.getByRole('button', { name: t('inventoryIntake') }));
    const modal = within(screen.getByRole('dialog', { name: t('inventoryIntake') }));
    await modal.findByRole('option', { name: intakeSource.label });
    changeIntakeField(modal, 'intakeSourceCenter', intakeSource.id);
    fireEvent.click(modal.getByRole('button', { name: t('intakeSaveReceptionAndContinue') }));
    await modal.findByRole('heading', { name: t('intakeReceivedUnits') });
    changeIntakeField(modal, 'fractionationComponent', 'redCells');
    changeIntakeField(modal, 'intakeOriginCode', 'CÓDIGO-CONFORME');
    changeIntakeField(modal, 'aboGroup', 'O');
    changeIntakeField(modal, 'rhFactor', '+');
    expect(modal.getByLabelText(t('intakeDecision'))).toHaveValue(t('intakeStatus_OBSERVADA'));
    expect(modal.queryByRole('button', { name: t('intakeClose') })).not.toBeInTheDocument();
    for (const check of intakeChecks) changeIntakeField(modal, `intakeCheck_${check}`, 'true');
    expect(modal.getByLabelText(t('intakeDecision'))).toHaveValue(t('intakeStatus_ACEPTADA'));
    changeIntakeField(modal, 'intakeSeal', 'SELLO-CONFORME');
    const close = modal.getByRole('button', { name: t('intakeClose') });
    fireEvent.click(close);
    expect(await modal.findByText(t('intakeAcceptanceExpiryRequired'))).toBeInTheDocument();
    expect(registerReceipt).not.toHaveBeenCalled();

    changeIntakeField(modal, 'inventoryExpiration', '2035-12-31T12:00');
    fireEvent.click(close);
    expect(await modal.findByText(t('intakeAcceptanceStorageRequired'))).toBeInTheDocument();
    expect(registerReceipt).not.toHaveBeenCalled();
    changeIntakeField(modal, 'intakeStorageLocation', intakeStorageLocation.id);
    changeIntakeField(modal, 'intakeStorageTemperature', '4.5');
    changeIntakeField(modal, 'intakeStoredAt', '2026-11-10T10:00');
    fireEvent.click(close);
    await modal.findByText('CÓDIGO-CONFORME');
    expect(modal.queryByText(/EXT-CONFORME/)).not.toBeInTheDocument();
    expect(registerReceipt).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({
        units: [
          expect.objectContaining({
            decision: 'ACEPTADA',
            storageLocationId: intakeStorageLocation.id,
            storageTemperatureC: 4.5,
            storedAt: '2026-11-10T10:00',
            ...Object.fromEntries(intakeChecks.map((check) => [check, true])),
          }),
        ],
      }),
    );
  });

  it.each([
    ['tipo I', bloodBankPrivileges.inventoryIntake, 'inventoryIntakeDisposalHistory', false],
    ['tipo II', bloodBankPrivileges.inventoryQualitySeal, 'inventoryHistory', true],
  ] as const)('limita el historial de %s a sus operaciones', async (_profile, privilege, title, canSeeSeals) => {
    allowedPrivileges.clear();
    allowedPrivileges.add(privilege);
    const api = instance();
    const data = await api.inventory.list();
    const sealDraft = {
      ...sealOperation(data.units.slice(0, 1)),
      id: 'SELLO-BORRADOR',
    };
    const sealCompleted = {
      ...sealOperation(data.units.slice(1, 2)),
      id: 'SELLO-COMPLETADO',
      stage: 'completed' as const,
    };
    const actDraft = {
      ...disposalOperation(data.units.slice(2, 3)),
      id: 'ACTA-BORRADOR',
    };
    vi.spyOn(api.inventory, 'list').mockResolvedValue({
      ...data,
      operations: [sealDraft, sealCompleted, actDraft],
    });
    const intake = {
      id: 'intake-demo-history',
      source: 'Centro HEMO DEMO',
      containerIdentifier: 'INGRESO-DEMO',
      operationDate: '2026-11-10T17:00:00Z',
      state: 'EN_REVISION',
      stockOperationId: 'stock-operation-demo',
      units: [
        {
          code: 'EXT-UNIT-DEMO',
          originalCode: 'ORIGEN-DEMO',
          decision: 'PENDIENTE',
        },
      ],
    } satisfies IntakeReceipt;
    const workspace: IntakeWorkspace = {
      sources: [],
      storageLocations: [],
      intakes: [intake],
      drafts: [],
    };
    vi.mocked(openmrsFetch).mockResolvedValueOnce({
      data: workspace,
    } as FetchResponse<IntakeWorkspace>);
    render(<InventoryPage api={api} />);

    await screen.findByRole('checkbox', {
      name: 'Seleccionar BB-SELLO-DEMO-001',
    });
    fireEvent.click(screen.getByRole('button', { name: t(title) }));
    const history = within(screen.getByRole('dialog', { name: t(title) }));
    const table = within(history.getByRole('table', { name: t(title) }));
    const type = history.getByRole('combobox', {
      name: t('inventoryOperationType'),
    });
    expect(
      Boolean(
        within(type).queryByRole('option', {
          name: t('inventoryQualitySeal'),
        }),
      ),
    ).toBe(canSeeSeals);
    expect(
      Boolean(
        within(type).queryByRole('option', {
          name: t('inventoryIntakeType'),
        }),
      ),
    ).toBe(!canSeeSeals);
    expect(Boolean(table.queryByText(sealDraft.id))).toBe(canSeeSeals);
    expect(Boolean(table.queryByText(sealCompleted.id))).toBe(canSeeSeals);

    if (canSeeSeals) {
      expect(openmrsFetch).not.toHaveBeenCalled();
      expect(table.queryByText('INGRESO-DEMO')).not.toBeInTheDocument();
    } else {
      const receiptRow = within(await table.findByRole('row', { name: /INGRESO-DEMO/ }));
      expect(receiptRow.getByText('ORIGEN-DEMO')).toBeInTheDocument();
      expect(receiptRow.getByText('Centro HEMO DEMO')).toBeInTheDocument();
      expect(receiptRow.getByRole('button', { name: t('intakeContinue') })).toBeEnabled();
      fireEvent.change(type, { target: { value: 'intake' } });
      expect(table.queryByText('ACTA-BORRADOR')).not.toBeInTheDocument();
      fireEvent.click(receiptRow.getByRole('button', { name: t('inventoryView') }));
      expect(history.getByText('ORIGEN-DEMO')).toBeInTheDocument();
      expect(history.queryByText(/EXT-UNIT-DEMO/)).not.toBeInTheDocument();
      fireEvent.click(history.getByRole('button', { name: t('backToHistory') }));
      fireEvent.change(history.getByRole('combobox', { name: t('inventoryOperationType') }), { target: { value: '' } });
    }

    const disposal = within(history.getByRole('row', { name: /ACTA-BORRADOR/ }));
    fireEvent.click(disposal.getByRole('button', { name: t('inventoryResume') }));
    expect(
      screen.getByRole('dialog', {
        name: `${t('inventoryDispose')} - ${actDraft.id}`,
      }),
    ).toBeInTheDocument();
  });
  it('uses the linked person’s given name and surname in the seal form', async () => {
    sessionPerson.display = 'Rosa';
    sessionPerson.preferredName = { givenName: 'Rosa', familyName: 'Calderón' };
    render(<InventoryPage api={instance()} />);
    await screen.findByRole('checkbox', {
      name: 'Seleccionar BB-SELLO-DEMO-001',
    });
    fireEvent.click(screen.getByRole('button', { name: t('inventoryQualitySeal') }));
    const responsible = screen.getByLabelText('Responsable del procedimiento');
    expect(responsible).toHaveValue('Rosa Calderón');
    expect(responsible).toHaveAttribute('readonly');
    expect(openmrsFetch).not.toHaveBeenCalled();
  });
  it('fills the seal responsible from the linked person when the session omits the name', async () => {
    sessionPerson.display = '';
    const profile = { uuid: sessionPerson.uuid, display: 'Rosa Torres García' };
    vi.mocked(openmrsFetch)
      .mockRejectedValueOnce(new Error('temporary profile error'))
      .mockResolvedValueOnce({ data: profile } as FetchResponse<typeof profile>);
    render(<InventoryPage api={instance()} />);
    await screen.findByRole('checkbox', {
      name: 'Seleccionar BB-SELLO-DEMO-001',
    });
    fireEvent.click(screen.getByRole('button', { name: t('inventoryQualitySeal') }));
    const modal = within(screen.getByRole('dialog'));
    const responsible = modal.getByLabelText('Responsable del procedimiento');
    expect(responsible).toHaveAttribute('readonly');
    expect(responsible).toHaveValue('');
    await modal.findByText(t('inventoryOperatorUnavailable'));
    fireEvent.click(modal.getByRole('button', { name: t('retry') }));
    await waitFor(() => expect(responsible).toHaveValue(profile.display));
    expect(openmrsFetch).toHaveBeenCalledTimes(2);
    expect(openmrsFetch).toHaveBeenLastCalledWith('/ws/rest/v1/person/operator-person?v=custom:(uuid,display)', {
      rejectOnAuthFailure: true,
    });
  });
  it('highlights inventory rows due from today through day seven and preserves their tags', async () => {
    vi.setSystemTime(new Date(2026, 10, 13, 12));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const api = instance();
    const workspace = await api.inventory.list();
    const unit = workspace.units[0];
    vi.spyOn(api.inventory, 'list').mockResolvedValue({
      ...workspace,
      units: [
        {
          ...unit,
          id: 'EXPIRY-TODAY',
          expiresAt: '2026-11-13',
          status: 'Cuarentena',
          screeningResult: 'pending',
        },
        {
          ...unit,
          id: 'EXPIRY-IN-7-DAYS',
          expiresAt: '20/11/2026',
          status: 'No apta',
          screeningResult: 'reactive',
        },
        {
          ...unit,
          id: 'EXPIRY-IN-8-DAYS',
          expiresAt: '2026-11-21',
          status: 'Cuarentena',
          screeningResult: 'inconclusive',
        },
        { ...unit, id: 'EXPIRY-PAST', expiresAt: '2026-11-12' },
        { ...unit, id: 'EXPIRY-PAST-HOUR', expiresAt: '2026-11-13T10:00' },
        { ...unit, id: 'EXPIRY-UNKNOWN', expiresAt: '' },
      ],
    });
    render(<InventoryPage api={api} />);

    const today = await screen.findByRole('row', { name: /EXPIRY-TODAY/ });
    const lastDay = screen.getByRole('row', { name: /EXPIRY-IN-7-DAYS/ });
    for (const row of [today, lastDay]) {
      expect(row).toHaveClass('expiringRow');
      expect(within(row).getByText('Próxima a vencer')).toBeInTheDocument();
    }
    expect(within(today).getByText('Cuarentena').closest('.cds--tag')).toHaveClass('cds--tag--purple');
    expect(within(today).getByText('Pendiente').closest('.cds--tag')).toHaveClass('cds--tag--cyan');
    expect(within(lastDay).getByText('No apta').closest('.cds--tag')).toHaveClass('cds--tag--red');
    expect(within(lastDay).getByText('Reactiva').closest('.cds--tag')).toHaveClass('cds--tag--red');
    for (const id of ['EXPIRY-IN-8-DAYS', 'EXPIRY-PAST', 'EXPIRY-PAST-HOUR', 'EXPIRY-UNKNOWN']) {
      const row = screen.getByRole('row', { name: new RegExp(`${id} `) });
      expect(row).not.toHaveClass('expiringRow');
      expect(within(row).queryByText('Próxima a vencer')).not.toBeInTheDocument();
    }
    const outsideWindow = screen.getByRole('row', { name: /EXPIRY-IN-8-DAYS/ });
    expect(within(outsideWindow).getByText('Indeterminada').closest('.cds--tag')).toHaveClass('cds--tag--purple');

    fireEvent.click(screen.getByRole('button', { name: t('inventoryDispose') }));
    const modal = within(screen.getByRole('dialog'));
    const disposalRow = modal.getByRole('row', { name: /EXPIRY-TODAY/ });
    expect(disposalRow).not.toHaveClass('expiringRow');
    expect(within(disposalRow).getByText('Cuarentena').closest('.cds--tag')).toHaveClass('cds--tag--gray');
  });

  it('combines search, component/group/status filters, multi-selection and deselection', async () => {
    render(<InventoryPage api={instance()} />);
    fireEvent.change(screen.getByLabelText(t('search')), {
      target: { value: 'PFC' },
    });
    const first = await screen.findByRole('checkbox', {
      name: 'Seleccionar PFC-2026-002',
    });
    expect(screen.queryByRole('button', { name: t('inventorySelectFiltered') })).not.toBeInTheDocument();
    expect(screen.queryByRole('columnheader', { name: t('fractionationLocation') })).not.toBeInTheDocument();
    expect(screen.queryByRole('option', { name: 'Disponible' })).not.toBeInTheDocument();
    fireEvent.click(first);
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar PFC-2026-003' }));
    expect(screen.getByText('Unidades seleccionadas: 2')).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(t('search')), {
      target: { value: 'PFC' },
    });
    fireEvent.change(screen.getByLabelText(t('bloodGroup')), {
      target: { value: 'A-' },
    });
    fireEvent.change(screen.getByLabelText(t('status')), {
      target: { value: 'Cuarentena' },
    });
    expect(first).toBeInTheDocument();
    expect(screen.queryByText('PFC-2026-003')).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(t('fractionationComponent')), {
      target: { value: 'redCells' },
    });
    expect(screen.queryByText('PFC-2026-002')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('inventoryDeselect') }));
    expect(screen.getByText('Unidades seleccionadas: 0')).toBeInTheDocument();
  });

  it('counts available stock for minimums and uses the same component filter as the table', async () => {
    vi.setSystemTime(new Date(2026, 10, 16, 12));
    onTestFinished(() => {
      vi.useRealTimers();
    });
    const api = instance();
    const { units } = await api.inventory.list();
    const unit = {
      ...units[0],
      component: 'Sangre total (DEMO)',
      status: 'APTO' as const,
      expiresAt: '16/11/2026',
    };
    vi.spyOn(api.inventory, 'list').mockResolvedValue({
      operations: [],
      units: [
        { ...unit, id: 'ST-AVAILABLE' },
        { ...unit, id: 'ST-EXPIRED', expiresAt: '2026-11-16T11:59' },
        { ...unit, id: 'ST-RESERVED', status: 'Reservados para transfusión' },
        { ...unit, id: 'ST-QUARANTINE', status: 'Cuarentena' },
        { ...unit, id: 'ST-UNKNOWN-EXPIRY', expiresAt: '' },
        {
          ...unit,
          id: 'EXT-STOCK-TEST',
          originalCode: 'RED-AVAILABLE',
          component: 'redCells',
        },
      ],
    });
    render(<InventoryPage api={api} stockMinimums={{ wholeBlood: 2, redCells: 1, pediatricFraction: 1 }} />);

    const cards = within(
      await screen.findByRole('region', {
        name: t('inventoryStockByComponent'),
      }),
    );
    const header = screen.getByRole('banner');
    expect(header).toHaveTextContent(/Inventario.*En almacén.*Hospital DEMO/);
    const totals = within(within(header).getByLabelText(t('inventorySummary')));
    expect(totals.getByText(t('inventoryStock')).nextElementSibling).toHaveTextContent('6');
    expect(totals.getByText(t('quarantine')).nextElementSibling).toHaveTextContent('1');
    expect(totals.getByText(t('inventorySuitableUnits')).nextElementSibling).toHaveTextContent('4');
    const toggle = screen.getByText(t('inventoryStockByComponent')).closest('summary');
    if (!toggle) throw new Error('Expected a collapsible stock summary');
    expect(toggle.parentElement).toHaveAttribute('open');
    const wholeBlood = cards.getByRole('button', { name: /^Sangre total/ });
    expect(wholeBlood).toHaveTextContent('5 en almacén');
    expect(wholeBlood).toHaveTextContent('Disponibles 1');
    expect(wholeBlood).toHaveTextContent('Mín. 2');
    expect(wholeBlood).toHaveAttribute('data-low-stock');
    expect(cards.getByRole('button', { name: /^Glóbulos rojos 1/i })).not.toHaveAttribute('data-low-stock');
    expect(cards.getByRole('button', { name: /^Fracción pediátrica/ })).toHaveTextContent('Disponibles 0');
    expect(cards.getByRole('button', { name: /^Fracción pediátrica/ })).toHaveAttribute('data-low-stock');
    expect(cards.getByRole('button', { name: /^Plasma fresco congelado/ })).not.toHaveAttribute('data-low-stock');

    const filter = screen.getByLabelText(t('fractionationComponent'));
    const externalUnit = within(screen.getByRole('row', { name: /RED-AVAILABLE/ }));
    expect(externalUnit.getByRole('cell', { name: 'RED-AVAILABLE' })).toBeInTheDocument();
    expect(externalUnit.getByRole('cell', { name: 'Glóbulos rojos' })).toBeInTheDocument();
    expect(externalUnit.queryByText('EXT-STOCK-TEST')).not.toBeInTheDocument();
    fireEvent.click(wholeBlood);
    expect(wholeBlood).toHaveAttribute('aria-pressed', 'true');
    expect(filter).toHaveValue('wholeBlood');
    expect(screen.getByRole('checkbox', { name: 'Seleccionar ST-QUARANTINE' })).toBeInTheDocument();
    expect(screen.queryByRole('checkbox', { name: 'Seleccionar RED-AVAILABLE' })).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle.parentElement).not.toHaveAttribute('open');
    expect(within(toggle).getByText(`2 ${t('inventoryStockCountLow')}`)).toBeVisible();
    expect(filter).toHaveValue('wholeBlood');
    expect(screen.queryByRole('checkbox', { name: 'Seleccionar RED-AVAILABLE' })).not.toBeInTheDocument();
    fireEvent.click(toggle);
    expect(toggle.parentElement).toHaveAttribute('open');
    expect(wholeBlood).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(wholeBlood);
    expect(filter).toHaveValue('');
    expect(screen.getByRole('checkbox', { name: 'Seleccionar RED-AVAILABLE' })).toBeInTheDocument();
    fireEvent.change(filter, { target: { value: 'wholeBlood' } });
    expect(wholeBlood).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: t('inventoryClearFilters') }));
    expect(wholeBlood).toHaveAttribute('aria-pressed', 'false');
  });

  it.each([
    [6, [6]],
    [7, [4, 3]],
    [11, [6, 5]],
  ])('distributes %i configured component cards across balanced rows', async (count, rowSizes) => {
    render(<InventoryPage api={instance()} inventoryCardComponents={componentTypes.slice(0, count)} />);
    const cards = within(
      await screen.findByRole('region', {
        name: t('inventoryStockByComponent'),
      }),
    );
    expect(cards.getAllByRole('list').map((row) => within(row).getAllByRole('button').length)).toEqual(rowSizes);
    if (count === 6) {
      expect(cards.queryByRole('button', { name: /^Concentrado de plaquetas/ })).not.toBeInTheDocument();
      const filter = screen.getByLabelText(t('fractionationComponent'));
      expect(within(filter).getByRole('option', { name: t('componentPlatelets') })).toBeInTheDocument();
    }
  });

  it('permite cerrar desde el historial un ingreso ya registrado conservando la identidad de la bolsa', async () => {
    allowedPrivileges.clear();
    allowedPrivileges.add(bloodBankPrivileges.inventoryIntake);
    const receipt: IntakeReceipt = {
      id: 'ingreso-registrado',
      source: intakeSource.label,
      state: 'EN_REVISION',
      stockOperationId: 'recepcion-registrada',
      units: [
        {
          code: 'EXT-REGISTRADA',
          originalCode: 'BOLSA-REGISTRADA',
          decision: 'PENDIENTE',
        },
      ],
    };
    const review: IntakeSubmission = {
      id: receipt.id,
      sourceId: intakeSource.id,
      units: [
        {
          originalCode: 'BOLSA-REGISTRADA',
          component: 'redCells',
          bloodGroup: 'O+',
          decision: 'PENDIENTE',
        },
      ],
    };
    const workspace: IntakeWorkspace = {
      sources: [intakeSource],
      storageLocations: [intakeStorageLocation],
      intakes: [receipt],
      drafts: [],
    };
    const close = vi.fn((input: IntakeSubmission) => ({
      ...receipt,
      state: 'FINALIZADO' as const,
      units: [{ ...receipt.units[0], decision: input.units[0].decision }],
    }));
    vi.mocked(openmrsFetch).mockImplementation(async (path, options) => {
      if (options?.method === 'GET' && path === intakeUrl) return { data: workspace } as FetchResponse<IntakeWorkspace>;
      if (options?.method === 'GET' && path === `${intakeUrl}/${receipt.id}/review`) {
        return { data: review } as FetchResponse<IntakeSubmission>;
      }
      if (options?.method === 'POST' && path === `${intakeUrl}/${receipt.id}/close`) {
        return {
          data: close(options.body as IntakeSubmission),
        } as FetchResponse<IntakeReceipt>;
      }
      throw new Error('Unexpected request in receipt review test');
    });
    render(<InventoryPage api={instance()} />);
    const title = t('inventoryIntakeDisposalHistory');
    await waitFor(() => expect(screen.getByRole('button', { name: title })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: title }));
    const history = within(screen.getByRole('dialog', { name: title }));
    fireEvent.click(await history.findByRole('button', { name: t('intakeContinue') }));
    const modal = within(await screen.findByRole('dialog', { name: t('intakeReview') }));
    const originalCode = await modal.findByLabelText(t('intakeOriginCode'));
    expect(originalCode).toHaveValue('BOLSA-REGISTRADA');
    expect(originalCode).toHaveAttribute('readonly');
    const outcome = modal.getByLabelText(t('intakeDecision'));
    expect(outcome).toHaveValue(t('intakeStatus_OBSERVADA'));
    const closeButton = modal.getByRole('button', { name: t('intakeClose') });
    fireEvent.click(closeButton);
    await modal.findByText(t('intakeReviewIncomplete'));
    expect(close).not.toHaveBeenCalled();

    changeIntakeField(modal, 'intakeCheck_identificationConforming', 'false');
    expect(outcome).toHaveValue(t('intakeStatus_RECHAZADA'));
    expect(modal.getByLabelText(t('intakeNonconformity'))).toBeRequired();
    fireEvent.click(closeButton);
    await modal.findByText(t('intakeNonconformityError'));
    expect(close).not.toHaveBeenCalled();
    changeIntakeField(modal, 'intakeNonconformity', 'Motivo temporal');
    changeIntakeField(modal, 'intakeCheck_identificationConforming', '');
    expect(outcome).toHaveValue(t('intakeStatus_OBSERVADA'));
    expect(modal.queryByLabelText(t('intakeNonconformity'))).not.toBeInTheDocument();
    changeIntakeField(modal, 'intakeCheck_identificationConforming', 'false');
    expect(modal.getByLabelText(t('intakeNonconformity'))).toHaveValue('');
    changeIntakeField(modal, 'intakeNonconformity', 'Discrepancia de identificación');
    fireEvent.click(closeButton);
    await modal.findByText(t('intakeStatus_RECHAZADA'));
    expect(close).toHaveBeenCalledExactlyOnceWith({
      ...review,
      units: [
        {
          ...review.units[0],
          decision: 'RECHAZADA',
          identificationConforming: false,
          nonconformityReason: 'Discrepancia de identificación',
        },
      ],
    });
  });

  it('omits the card area when every component is hidden', async () => {
    render(<InventoryPage api={instance()} inventoryCardComponents={[]} />);
    await screen.findByRole('checkbox', {
      name: 'Seleccionar BB-SELLO-DEMO-001',
    });
    expect(screen.queryByRole('region', { name: t('inventoryStockByComponent') })).not.toBeInTheDocument();
  });

  it.each([
    'inventory',
    'qualitySeal',
    'disposal',
  ] as const)('keeps the %s catalogs available without matching stock', async (view) => {
    render(<InventoryPage api={instance()} />);
    await screen.findByRole('checkbox', {
      name: 'Seleccionar BB-SELLO-DEMO-001',
    });
    if (view !== 'inventory') {
      fireEvent.click(
        screen.getByRole('button', {
          name: t(view === 'qualitySeal' ? 'inventoryQualitySeal' : 'inventoryDispose'),
        }),
      );
    }
    const scope = view === 'inventory' ? screen : within(screen.getByRole('dialog'));
    const component = scope.getByLabelText(t('fractionationComponent'));
    const group = scope.getByLabelText(t('bloodGroup'));
    expect(within(group).getAllByRole('option')).toHaveLength(9);
    const pediatric = within(component).getByRole('option', {
      name: t('componentPediatricFraction'),
    });
    fireEvent.change(component, {
      target: { value: (pediatric as HTMLOptionElement).value },
    });
    expect(
      scope.queryByRole('checkbox', {
        name: 'Seleccionar BB-SELLO-DEMO-001',
      }),
    ).not.toBeInTheDocument();
    expect(
      within(component).getByRole('option', {
        name: t('componentWholeBlood'),
      }),
    ).toBeInTheDocument();
    if (view !== 'qualitySeal') {
      const status = scope.getByLabelText(t('status'));
      expect(
        within(status).getByRole('option', {
          name: t('inventoryPendingTransfer'),
        }),
      ).toBeInTheDocument();
    }
  });
  it.each([
    'qualitySeal',
    'disposal',
  ] as const)('opens %s with row selections or an empty searchable selector', async (kind) => {
    seedInventoryReadyUnits();
    const { unmount } = render(<InventoryPage api={instance()} />);
    fireEvent.change(screen.getByLabelText(t('search')), {
      target: { value: 'PFC' },
    });
    fireEvent.click(
      await screen.findByRole('checkbox', {
        name: 'Seleccionar PFC-2026-002',
      }),
    );
    fireEvent.click(
      screen.getByRole('button', {
        name: t(kind === 'qualitySeal' ? 'inventoryQualitySeal' : 'inventoryDispose'),
      }),
    );
    const modal = screen.getByRole('dialog');
    if (kind === 'qualitySeal') expect(within(modal).queryByLabelText(t('status'))).not.toBeInTheDocument();
    fireEvent.change(within(modal).getByLabelText(t('search')), {
      target: { value: 'PFC' },
    });
    expect(
      within(modal).getByRole('button', {
        name: t('inventorySelectFiltered'),
      }),
    ).toBeInTheDocument();
    expect(
      within(modal).queryByRole('columnheader', {
        name: t('inventorySealReadiness'),
      }),
    ).not.toBeInTheDocument();
    expect(
      within(modal).getByRole('checkbox', {
        name: 'Seleccionar PFC-2026-002',
      }),
    ).toBeChecked();
    expect(within(modal).getByLabelText(t('search'))).toBeEnabled();
    unmount();
    render(<InventoryPage api={instance()} />);
    fireEvent.change(screen.getByLabelText(t('search')), {
      target: { value: 'PFC' },
    });
    await screen.findByText('PFC-2026-002');
    fireEvent.click(
      screen.getByRole('button', {
        name: t(kind === 'qualitySeal' ? 'inventoryQualitySeal' : 'inventoryDispose'),
      }),
    );
    expect(within(screen.getByRole('dialog')).getByText('Unidades seleccionadas: 0')).toBeInTheDocument();
  });
  it('shows only non-reactive units when opening a seal without preselection, excluding pending and reactive rows', async () => {
    render(<InventoryPage api={instance()} />);
    await screen.findByRole('checkbox', {
      name: 'Seleccionar BB-SELLO-DEMO-001',
    });
    fireEvent.click(screen.getByRole('button', { name: t('inventoryQualitySeal') }));
    const modal = screen.getByRole('dialog');
    for (const number of ['001', '002', '003'])
      expect(
        within(modal).getByRole('checkbox', {
          name: `Seleccionar BB-SELLO-DEMO-${number}`,
        }),
      ).toBeEnabled();
    for (const id of ['BB-SELLO-DEMO-004', 'BB-SELLO-DEMO-005', 'PFC-2026-002', 'BB-DEMO-001'])
      expect(within(modal).queryByRole('checkbox', { name: `Seleccionar ${id}` })).not.toBeInTheDocument();
    expect(
      within(modal).queryByRole('columnheader', {
        name: t('inventorySealReadiness'),
      }),
    ).not.toBeInTheDocument();
    fireEvent.click(within(modal).getByRole('button', { name: t('inventorySelectFiltered') }));
    expect(within(modal).getByText('Unidades seleccionadas: 3')).toBeInTheDocument();
    fireEvent.click(within(modal).getByRole('button', { name: t('inventoryDeselect') }));
    fireEvent.click(within(modal).getByRole('button', { name: t('next') }));
    expect(screen.getByRole('alert', { name: t('requiredFields') })).toHaveTextContent(t('inventorySelectionRequired'));
  });
  it('retains only non-reactive preselection for seals, while disposal still accepts reactive rows', async () => {
    const { unmount } = render(<InventoryPage api={instance()} />);
    fireEvent.click(
      await screen.findByRole('checkbox', {
        name: 'Seleccionar BB-SELLO-DEMO-001',
      }),
    );
    fireEvent.click(screen.getByRole('checkbox', { name: 'Seleccionar BB-SELLO-DEMO-004' }));
    fireEvent.click(screen.getByRole('button', { name: t('inventoryQualitySeal') }));
    const modal = screen.getByRole('dialog');
    expect(
      within(modal).getByRole('checkbox', {
        name: 'Seleccionar BB-SELLO-DEMO-001',
      }),
    ).toBeChecked();
    expect(within(modal).getByText('Unidades seleccionadas: 1')).toBeInTheDocument();
    expect(within(modal).getByText(t('inventorySealSelectionHelp'))).toBeInTheDocument();
    unmount();
    render(<InventoryPage api={instance()} />);
    fireEvent.click(
      await screen.findByRole('checkbox', {
        name: 'Seleccionar BB-SELLO-DEMO-004',
      }),
    );
    fireEvent.click(screen.getByRole('button', { name: t('inventoryDispose') }));
    expect(
      within(screen.getByRole('dialog')).getByRole('checkbox', {
        name: 'Seleccionar BB-SELLO-DEMO-004',
      }),
    ).toBeChecked();
  });
  it('requests one print for multiple units and never marks APTO before explicit confirmation', async () => {
    seedInventoryReadyUnits();
    const api = createMockInventoryApi();
    const units = (await api.list()).units.filter((unit) => unit.id.startsWith('PFC-'));
    const close = vi.fn();
    render(
      <InventoryWorkflow
        initial={sealOperation(units)}
        units={units}
        api={api}
        onClose={close}
        onSaved={vi.fn()}
        t={t}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: t('next') }));
    const print = await screen.findByRole('button', {
      name: t('inventoryPrintSeals'),
    });
    expect(print).toHaveClass('cds--btn--ghost');
    expect(print.closest('.cds--modal-footer')?.firstElementChild).toContainElement(print);
    expect(screen.getByRole('button', { name: t('previous') })).toBeDisabled();
    expect(screen.getByRole('button', { name: t('inventoryConfirmPrinting') })).toBeDisabled();
    expect(screen.getByLabelText(t('inventoryDate'))).toHaveAttribute('readonly');
    expect(screen.getByLabelText(t('inventoryTime'))).toHaveAttribute('readonly');
    expect(screen.getByLabelText(t('inventoryProcedureResponsible'))).toHaveValue('Operador de prueba');
    fireEvent.click(print);
    let warning = screen.getByRole('dialog', {
      name: t('inventoryConfirmSealPrint'),
    });
    fireEvent.click(within(warning).getByRole('button', { name: t('inventoryCancel') }));
    expect(printDocument).not.toHaveBeenCalled();
    fireEvent.click(print);
    warning = screen.getByRole('dialog', {
      name: t('inventoryConfirmSealPrint'),
    });
    fireEvent.click(within(warning).getByRole('button', { name: t('inventoryContinue') }));
    await waitFor(() => expect(printDocument).toHaveBeenCalledOnce());
    expect(screen.queryByRole('button', { name: t('inventoryPrintSeals') })).not.toBeInTheDocument();
    expect((await api.list()).units.filter((unit) => unit.status === 'APTO')).toHaveLength(20);
    sessionPerson.display = 'Luis Campos';
    fireEvent.click(screen.getByLabelText(t('inventoryPrintConfirmed')));
    fireEvent.click(screen.getByRole('button', { name: t('inventoryConfirmPrinting') }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect((await api.list()).units.filter((unit) => unit.status === 'APTO')).toHaveLength(22);
    expect((await api.list()).operations[0]).toMatchObject({
      serviceResponsible: 'Operador de prueba',
      completedBy: 'Luis Campos',
    });
    expect(showSnackbar).toHaveBeenCalledWith(
      expect.objectContaining({
        title: t('inventorySealsCompleted'),
        timeoutInMs: 5000,
      }),
    );
  });
  it('updates the read-only date and time while a seal is prepared', async () => {
    const api = createMockInventoryApi();
    const { units } = await api.list();
    vi.useFakeTimers();
    vi.setSystemTime(new Date(2026, 10, 12, 23, 59, 59));
    try {
      render(
        <InventoryWorkflow
          initial={newInventoryOperation('qualitySeal')}
          units={units}
          api={api}
          onClose={vi.fn()}
          onSaved={vi.fn()}
          t={t}
        />,
      );
      expect(screen.getByLabelText(t('inventoryDate'))).toHaveValue('12/11/2026');
      expect(screen.getByLabelText(t('inventoryTime'))).toHaveValue('23:59');
      act(() => vi.advanceTimersByTime(1000));
      expect(screen.getByLabelText(t('inventoryDate'))).toHaveValue('13/11/2026');
      expect(screen.getByLabelText(t('inventoryTime'))).toHaveValue('00:00');
    } finally {
      vi.useRealTimers();
    }
  });
  it('reprints only the selected seal and stores the retry after a print failure', async () => {
    seedInventoryReadyUnits();
    const api = createMockInventoryApi();
    const units = (await api.list()).units.filter((unit) => unit.id.startsWith('PFC-'));
    const prepared = await api.prepareSeal(sealOperation(units));
    vi.mocked(printDocument).mockImplementationOnce(() => {
      throw new Error('private printer trace');
    });
    const { unmount } = render(
      <InventoryWorkflow initial={prepared} units={units} api={api} onClose={vi.fn()} onSaved={vi.fn()} t={t} />,
    );
    fireEvent.click(screen.getByRole('button', { name: t('inventoryPrintSeals') }));
    fireEvent.click(
      within(screen.getByRole('dialog', { name: t('inventoryConfirmSealPrint') })).getByRole('button', {
        name: t('inventoryContinue'),
      }),
    );
    await screen.findByText(t('printFailed'));
    expect(screen.queryByText('private printer trace')).not.toBeInTheDocument();
    expect(
      (await api.list()).units
        .filter((unit) => units.some((selected) => selected.id === unit.id))
        .every((unit) => unit.status !== 'APTO'),
    ).toBe(true);
    const refreshed = await api.list();
    const requested = refreshed.operations[0];
    unmount();
    render(
      <InventoryWorkflow
        initial={requested}
        units={refreshed.units}
        api={api}
        onClose={vi.fn()}
        onSaved={vi.fn()}
        t={t}
      />,
    );
    expect(screen.getByRole('button', { name: t('inventoryConfirmPrinting') })).toBeDisabled();
    expect(screen.getByText(t('inventoryPrintConfirmationHelp'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('inventoryReprintTitle') }));
    const popup = within(screen.getByRole('dialog', { name: t('inventoryReprintTitle') }));
    const print = popup.getByRole('button', { name: t('inventoryPrintSeal') });
    expect(print).toBeDisabled();
    fireEvent.click(popup.getByRole('checkbox', { name: /PFC-2026-002/ }));
    expect(print).toBeDisabled();
    fireEvent.change(popup.getByLabelText(t('inventoryReprintReason')), {
      target: { value: 'Atasco de papel' },
    });
    fireEvent.click(print);
    await waitFor(() => expect(printDocument).toHaveBeenCalledTimes(2));
    const markup = renderToStaticMarkup(vi.mocked(printDocument).mock.calls[1][0]);
    expect(markup).toContain(requested.sealLabels?.[units[0].id]?.code);
    expect(markup).not.toContain(units[1].id);
    expect((await api.list()).operations[0].sealReprints).toEqual([
      expect.objectContaining({
        number: 1,
        unitIds: [units[0].id],
        reason: 'Atasco de papel',
        operator: 'Operador de prueba',
      }),
    ]);
  });
  it('saves a partial draft through the two-action X dialog and resumes through history', async () => {
    render(<InventoryPage api={instance()} />);
    fireEvent.change(screen.getByLabelText(t('search')), {
      target: { value: 'PFC' },
    });
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Seleccionar PFC-2026-002' }));
    fireEvent.click(screen.getByRole('button', { name: t('inventoryDispose') }));
    let modal = screen.getByRole('dialog');
    fireEvent.click(within(modal).getByRole('button', { name: t('next') }));
    await screen.findByLabelText(t('inventoryServiceResponsible'));
    fireEvent.change(screen.getByLabelText(`${t('inventoryDisposalCause')} — PFC-2026-002`), {
      target: { value: 'expired' },
    });
    fireEvent.click(within(modal).getByRole('button', { name: t('close') }));
    const exit = screen.getByRole('dialog', { name: t('exitTitle') });
    expect(within(exit.querySelector('.cds--modal-footer') as HTMLElement).getAllByRole('button')).toHaveLength(2);
    fireEvent.click(within(exit).getByRole('button', { name: t('leave') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: t('inventoryHistory') }));
    fireEvent.click(screen.getByRole('button', { name: t('inventoryResume') }));
    modal = screen.getByRole('dialog');
    expect(within(modal).getByLabelText(`${t('inventoryDisposalCause')} — PFC-2026-002`)).toHaveValue('expired');
    await waitFor(() => expect(screen.getByLabelText(t('inventoryServiceResponsible'))).toHaveValue('Rosa Torres'));
  });
  it('keeps units until final disposal confirmation; retains the printable act after stock exit', async () => {
    const api = inventoryApi();
    const unit = (await api.list()).units.find((item) => item.id === 'PFC-2026-002');
    if (!unit) throw new Error('TEST_FIXTURE_MISSING');
    const draft = await api.saveDraft(disposalOperation([unit]));
    render(<InventoryPage api={{ ...mockBloodBankApi, inventory: api }} />);
    fireEvent.change(screen.getByLabelText(t('search')), {
      target: { value: 'PFC' },
    });
    await screen.findByText(unit.id);
    fireEvent.click(screen.getByRole('button', { name: t('inventoryHistory') }));
    fireEvent.click(screen.getByRole('button', { name: t('inventoryResume') }));
    fireEvent.click(screen.getByRole('button', { name: t('next') }));
    await screen.findByLabelText(t('inventoryServiceResponsible'));
    await waitFor(() => expect(screen.getByRole('button', { name: t('next') })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: t('next') }));
    await screen.findByRole('button', { name: t('inventoryRegisterAct') });
    const reviewPrint = screen.getByRole('button', {
      name: t('inventoryPrintAct'),
    });
    expect(reviewPrint).toHaveClass('cds--btn--ghost');
    expect(reviewPrint.closest('.cds--modal-footer')?.firstElementChild).toContainElement(reviewPrint);
    expect(reviewPrint.closest('.cds--modal-content')).toBeNull();
    expect(screen.getByText(t('inventoryDraftAct'))).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('inventoryPrintAct') }));
    expect(printDocument).toHaveBeenCalledOnce();
    expect((await api.list()).operations[0].stage).toBe('draft');
    expect((await api.list()).units.some((item) => item.id === unit.id)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: t('inventoryRegisterAct') }));
    let warning = screen.getByRole('dialog', {
      name: t('inventoryConfirmDisposal'),
    });
    expect(warning).toHaveTextContent(t('inventoryDisposalWarningSingle'));
    fireEvent.click(within(warning).getByRole('button', { name: t('keepEditing') }));
    expect((await api.list()).units.some((item) => item.id === unit.id)).toBe(true);
    fireEvent.click(screen.getByRole('button', { name: t('inventoryRegisterAct') }));
    warning = screen.getByRole('dialog', {
      name: t('inventoryConfirmDisposal'),
    });
    fireEvent.click(within(warning).getByRole('button', { name: t('inventoryRegisterAct') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    await waitFor(() => expect(screen.queryByText(unit.id)).not.toBeInTheDocument());
    fireEvent.click(screen.getByRole('button', { name: t('inventoryHistory') }));
    expect(screen.getByRole('row', { name: new RegExp(draft.id) })).toHaveTextContent('Operador de prueba');
    expect(screen.getByRole('row', { name: new RegExp(draft.id) })).toHaveTextContent(t('inventoryOperationCompleted'));
    fireEvent.change(within(screen.getByRole('dialog')).getByLabelText(t('search')), { target: { value: draft.id } });
    fireEvent.click(screen.getByRole('button', { name: t('inventoryView') }));
    expect(screen.getByText(t('inventoryActIntroduction'))).toBeInTheDocument();
    expect(screen.getAllByText(t('inventoryEliminated')).length).toBeGreaterThan(0);
    expect(screen.queryByText(t('inventoryDraftAct'))).not.toBeInTheDocument();
    const print = screen.getByRole('button', { name: t('inventoryPrintAct') });
    expect(print).toHaveClass('cds--btn--ghost');
    expect(print.closest('.cds--modal-footer')?.firstElementChild).toContainElement(print);
    expect(print.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(print);
    expect(printDocument).toHaveBeenCalledTimes(2);
    expect(
      within(screen.getByRole('dialog')).getAllByRole('button', {
        name: t('close'),
      }),
    ).toHaveLength(1);
  });
  it('saves selected units before details and requires one BPMN dropdown cause per unit before review', async () => {
    const api = inventoryApi();
    const units = (await api.list()).units.slice(0, 2);
    render(
      <InventoryWorkflow
        initial={newInventoryOperation('disposal', units)}
        units={units}
        api={api}
        onClose={vi.fn()}
        onSaved={vi.fn()}
        t={t}
      />,
    );
    expect(screen.queryByLabelText(t('inventoryServiceResponsible'))).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('next') }));
    await screen.findByLabelText(t('inventoryServiceResponsible'));
    const savedSelection = (await api.list()).operations[0];
    expect(savedSelection.units.map((unit) => unit.id)).toEqual(units.map((unit) => unit.id));
    expect(savedSelection.causes).toEqual(Object.fromEntries(units.map((unit) => [unit.id, ''])));
    expect(savedSelection.stage).toBe('draft');
    expect((await api.list()).units.filter(({ id }) => units.some((unit) => unit.id === id))).toEqual(
      units.map((unit) =>
        expect.objectContaining({
          id: unit.id,
          status: 'En proceso de eliminación',
        }),
      ),
    );
    await waitFor(() => expect(screen.getByLabelText(t('inventoryServiceResponsible'))).toHaveValue('Rosa Torres'));
    expect(screen.getByLabelText(t('inventoryEpidemiologyResponsible'))).toHaveValue('Elena Díaz');
    expect(screen.getByLabelText(t('inventoryWitnesses'))).toHaveValue('Operador de prueba');
    for (const key of [
      'inventoryDate',
      'inventoryTime',
      'inventoryServiceResponsible',
      'inventoryEpidemiologyResponsible',
      'inventoryWitnesses',
    ])
      expect(screen.getByLabelText(t(key))).toHaveAttribute('readonly');
    for (const unit of units) {
      const dropdown = screen.getByLabelText(`${t('inventoryDisposalCause')} — ${unit.id}`);
      expect(
        within(dropdown)
          .getAllByRole('option')
          .map((option) => (option as HTMLOptionElement).value),
      ).toEqual(['', ...disposalCauses]);
    }
    fireEvent.change(screen.getByLabelText(`${t('inventoryDisposalCause')} — ${units[0].id}`), {
      target: { value: 'hemolysis' },
    });
    fireEvent.click(screen.getByRole('button', { name: t('next') }));
    expect(screen.getByRole('alert', { name: t('requiredFields') })).toHaveTextContent(t('inventoryCausesRequired'));
    expect(screen.queryByRole('button', { name: t('inventoryPrintAct') })).not.toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(`${t('inventoryDisposalCause')} — ${units[1].id}`), {
      target: { value: 'coldChainBreak' },
    });
    fireEvent.click(screen.getByRole('button', { name: t('next') }));
    await screen.findByRole('button', { name: t('inventoryPrintAct') });
    expect((await api.list()).operations[0].causes).toEqual({
      [units[0].id]: 'hemolysis',
      [units[1].id]: 'coldChainBreak',
    });
    fireEvent.click(screen.getByRole('button', { name: t('previous') }));
    expect(screen.getByLabelText(`${t('inventoryDisposalCause')} — ${units[1].id}`)).toHaveValue('coldChainBreak');
    fireEvent.click(
      screen.getByRole('button', {
        name: `${t('inventoryRemoveDisposalUnit')} ${units[0].id}`,
      }),
    );
    await waitFor(() =>
      expect(screen.queryByLabelText(`${t('inventoryDisposalCause')} — ${units[0].id}`)).not.toBeInTheDocument(),
    );
    expect((await api.list()).units.find(({ id }) => id === units[0].id)?.status).toBe(units[0].status);
    expect((await api.list()).units.find(({ id }) => id === units[1].id)?.status).toBe('En proceso de eliminación');
  });
  it('handles review print failures safely without registering an act or removing units', async () => {
    const api = inventoryApi();
    const units = (await api.list()).units.slice(0, 1);
    render(
      <InventoryWorkflow
        initial={disposalOperation(units)}
        units={units}
        api={api}
        onClose={vi.fn()}
        onSaved={vi.fn()}
        t={t}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: t('next') }));
    await screen.findByLabelText(t('inventoryServiceResponsible'));
    await waitFor(() => expect(screen.getByRole('button', { name: t('next') })).toBeEnabled());
    fireEvent.click(screen.getByRole('button', { name: t('next') }));
    const print = await screen.findByRole('button', {
      name: t('inventoryPrintAct'),
    });
    vi.mocked(printDocument).mockImplementationOnce((_content, _title, onError) => onError?.());
    fireEvent.click(print);
    await screen.findByText(t('printFailed'));
    expect((await api.list()).operations[0].stage).toBe('draft');
    expect((await api.list()).units.some((unit) => unit.id === units[0].id)).toBe(true);
    vi.mocked(printDocument).mockImplementationOnce(() => {
      throw new Error('private printer trace');
    });
    fireEvent.click(print);
    expect(screen.getByText(t('printFailed'))).toBeInTheDocument();
    expect(screen.queryByText('private printer trace')).not.toBeInTheDocument();
  });
  it('preserves a historical free-text cause but requires a catalog choice when resuming a legacy draft', async () => {
    const api = inventoryApi();
    const units = (await api.list()).units.slice(0, 1);
    const operation = {
      ...disposalOperation(units),
      causes: { [units[0].id]: 'Causa anterior DEMO' },
    };
    const { unmount } = render(<DisposalAct operation={{ ...operation, stage: 'completed' }} print t={t} />);
    expect(screen.getByText('Causa anterior DEMO')).toBeInTheDocument();
    expect(document.querySelectorAll('[data-act-blank]')).toHaveLength(19);
    expect(document.querySelectorAll('[data-signature]')).toHaveLength(2);
    unmount();
    render(<InventoryWorkflow initial={operation} units={units} api={api} onClose={vi.fn()} onSaved={vi.fn()} t={t} />);
    fireEvent.click(screen.getByRole('button', { name: t('next') }));
    await screen.findByLabelText(t('inventoryServiceResponsible'));
    await waitFor(() => expect(screen.getByRole('button', { name: t('next') })).toBeEnabled());
    expect(
      screen.getByRole('option', {
        name: `${t('inventoryPreviousCause')}: Causa anterior DEMO`,
      }),
    ).toBeDisabled();
    fireEvent.click(screen.getByRole('button', { name: t('next') }));
    expect(screen.getByRole('alert', { name: t('requiredFields') })).toHaveTextContent(t('inventoryCausesRequired'));
    fireEvent.change(screen.getByLabelText(`${t('inventoryDisposalCause')} — ${units[0].id}`), {
      target: { value: 'expired' },
    });
    fireEvent.click(screen.getByRole('button', { name: t('next') }));
    await screen.findByRole('button', { name: t('inventoryPrintAct') });
    expect(screen.getByText(t('inventoryCause_expired'))).toBeInTheDocument();
  });
  it('disables actions while loading or failed and allows a safe retry', async () => {
    const api = instance();
    const list = vi.spyOn(api.inventory, 'list').mockRejectedValueOnce(new Error('private backend trace'));
    render(<InventoryPage api={api} />);
    expect(screen.getByRole('button', { name: t('inventoryDispose') })).toBeDisabled();
    await screen.findByText(t('loadFailed'));
    expect(screen.queryByText('private backend trace')).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('retry') }));
    fireEvent.change(screen.getByLabelText(t('search')), {
      target: { value: 'PFC' },
    });
    await screen.findByText('PFC-2026-002');
    expect(screen.getByRole('button', { name: t('inventoryDispose') })).toBeEnabled();
    expect(list).toHaveBeenCalledTimes(2);
  });
  it('does not report save success or close on storage failure', async () => {
    const api = createMockInventoryApi();
    const units = (await api.list()).units;
    vi.spyOn(api, 'saveDraft').mockRejectedValue(new Error('secret stack'));
    const close = vi.fn();
    render(
      <InventoryWorkflow
        initial={newInventoryOperation('disposal', [units[0]])}
        units={units}
        api={api}
        onClose={close}
        onSaved={vi.fn()}
        t={t}
      />,
    );
    fireEvent.click(screen.getByRole('button', { name: t('close') }));
    fireEvent.click(screen.getByRole('button', { name: t('leave') }));
    await screen.findByText(t('inventorySaveFailed'));
    expect(close).not.toHaveBeenCalled();
    expect(showSnackbar).not.toHaveBeenCalled();
    expect(screen.queryByText('secret stack')).not.toBeInTheDocument();
  });
  it('renders exactly one seal per unit and escapes user text in the retained act', async () => {
    const api = createMockInventoryApi();
    const units = (await api.list()).units.filter((unit) => unit.status === 'Sello pendiente');
    const prepared = await api.prepareSeal(sealOperation(units.slice(0, 2)));
    const { container, unmount } = render(<QualitySeals operation={prepared} t={t} />);
    expect(container.querySelectorAll('[data-quality-seal]')).toHaveLength(2);
    expect(container.querySelectorAll('[data-demo]')).toHaveLength(0);
    expect(container.querySelectorAll('img')).toHaveLength(2);
    expect(container.querySelectorAll('[data-blood-group]')).toHaveLength(2);
    expect(container).toHaveTextContent(prepared.sealLabels?.[units[0].id]?.code ?? '');
    expect(container).not.toHaveTextContent(t('inventoryServiceResponsible'));
    expect(container).not.toHaveTextContent(t('inventoryProcedureResponsible'));
    unmount();
    render(
      <DisposalAct
        operation={{
          ...disposalOperation([units[0]]),
          witnesses: '<script>synthetic</script>',
        }}
        print
        t={t}
      />,
    );
    expect(screen.getByText('<script>synthetic</script>')).toBeInTheDocument();
    expect(document.querySelector('[data-disposal-act] script')).not.toBeInTheDocument();
  });
  it('provides both English and Spanish for every new inventory string', () => {
    for (const key of Object.keys(spanish.processing).filter((key) => key.startsWith('inventory'))) {
      expect((english.processing as Record<string, string>)[key], key).toBeTruthy();
      expect(t(key)).not.toBe(key);
    }
  });
  it('resolves the designated signatories from OpenMRS people and skips missing configuration', async () => {
    const respond = (uuid: string, display: string) =>
      ({
        data: { uuid, preferredName: { display } },
      }) as FetchResponse<unknown>;
    vi.mocked(openmrsFetch)
      .mockResolvedValueOnce(respond('service-person', 'Rosa Torres'))
      .mockResolvedValueOnce(respond('epidemiology-person', 'Elena Díaz'));
    await expect(
      createDisposalSignatoriesLoader({
        servicePersonUuid: 'service-person',
        epidemiologyPersonUuid: 'epidemiology-person',
      })(),
    ).resolves.toEqual(signatories);
    await expect(createDisposalSignatoriesLoader(undefined)()).resolves.toEqual({
      serviceResponsible: '',
      epidemiologyResponsible: '',
    });
    expect(openmrsFetch).toHaveBeenCalledTimes(2);
    expect(openmrsFetch).toHaveBeenCalledWith(
      '/ws/rest/v1/person/service-person?v=custom:(uuid,preferredName:(display))',
      { rejectOnAuthFailure: true },
    );
  });
  it('prints the hospital logo and full Rh without demo, draft, page counters or browser URL', async () => {
    const units = (await createMockInventoryApi().list()).units.slice(0, 1);
    const operation = {
      ...disposalOperation(units),
      witnesses: '<script>synthetic</script>',
    };
    const { container, rerender } = render(<DisposalAct operation={operation} print t={t} />);
    expect(container.querySelector('style')?.textContent).toContain('@bottom-left { content: ""; }');
    expect(container.querySelector('style')?.textContent).not.toContain('counter(page)');
    expect(container.querySelector('img')).toBeInTheDocument();
    expect(container.querySelector('[data-demo], [data-act-draft]')).toBeNull();
    expect(container).toHaveTextContent(/POSITIVO \(\+\)|NEGATIVO \(-\)/);
    expect(container.innerHTML).toContain('&lt;script&gt;synthetic&lt;/script&gt;');
    expect(container.querySelector('script')).toBeNull();
    rerender(<DisposalAct operation={operation} t={t} />);
    expect(container.querySelector('style')).toBeNull();
  });
});
