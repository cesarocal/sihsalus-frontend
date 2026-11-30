import { fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { showSnackbar } from '@openmrs/esm-framework';
import spanish from '../../../../translations/es.json';
import english from '../../../../translations/en.json';
import { createMockFractionationApi } from '../../../../test/doubles/api/mock-fractionation.api';
import { openmrsFractionationApi } from '../../../api/fractionation.api';
import { FractionationPage } from './fractionation-page.component';
import { FractionationWorkflow } from './fractionation-workflow.component';
import { FractionationLabels } from './fractionation-documents.component';
import { finalNodes, splitNode } from './fractionation-rules';
import {
  labeledBatch,
  plannedBatch,
  reviewBatch,
} from '../../../../test/doubles/sections/laboratory/fractionation/fractionation-test-fixtures';
import { printDocument } from '../../../shared/print-document';

vi.mock('@openmrs/esm-framework', () => ({
  useSession: () => ({
    authenticated: true,
    user: { person: { display: 'Profesional DEMO' } },
    sessionLocation: { display: 'Hospital DEMO' },
  }),
  formatDatetime: () => '05 oct 2026, 13:47',
  showSnackbar: vi.fn(),
  PageHeader: ({ children }: { children: ReactNode }) => <header>{children}</header>,
  PageHeaderContent: ({ title }: { title: string }) => <div>{title}</div>,
}));
vi.mock('react-i18next', () => ({ useTranslation: () => ({ t: (_key: string, fallback: string) => fallback }) }));
vi.mock('../../../shared/print-document', () => ({ printDocument: vi.fn() }));
const t = (key: string) => (spanish.processing as Record<string, string>)[key] ?? key;

describe('fractionation UI', () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.clearAllMocks();
  });
  it('supports homogeneous row selection, disables other types, and exposes accessible history/action icons', async () => {
    render(<FractionationPage api={createMockFractionationApi()} />);
    const first = await screen.findByRole('checkbox', { name: 'Seleccionar PFC-2026-002' });
    expect(screen.getByRole('button', { name: t('fractionate') })).toBeDisabled();
    fireEvent.click(first);
    const second = screen.getByRole('checkbox', { name: 'Seleccionar PFC-2026-003' });
    expect(second).toBeEnabled();
    fireEvent.click(second);
    const whole = screen.getAllByRole('checkbox').find((checkbox) => !checkbox.getAttribute('id')?.includes('PFC'));
    expect(whole).toBeDisabled();
    expect(screen.getByRole('button', { name: t('fractionate') })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: t('fractionationDeselect') }));
    expect(first).not.toBeChecked();
    expect(second).not.toBeChecked();
    expect(whole).toBeEnabled();
    expect(screen.getByRole('button', { name: t('fractionate') })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Fraccionar — PFC-2026-002' })).toBeEnabled();
    expect(screen.queryByRole('button', { name: /Limpiar filtros/ })).not.toBeInTheDocument();
    for (const key of ['fractionate', 'fractionationHistory'])
      expect(screen.getByRole('button', { name: t(key) }).querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.change(screen.getByLabelText(t('fractionationComponent')), { target: { value: 'wholeBlood' } });
    expect(screen.queryByRole('checkbox', { name: 'Seleccionar PFC-2026-002' })).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('fractionate') })).toBeDisabled();
  });
  it('starts only the row source even when a different component is selected for the batch', async () => {
    const api = createMockFractionationApi();
    const start = vi.spyOn(api, 'start');
    const source = (await api.list()).units.find((unit) => unit.component === 'wholeBlood');
    render(<FractionationPage api={api} />);
    fireEvent.click(await screen.findByRole('checkbox', { name: `Seleccionar ${source?.code}` }));
    expect(screen.getByRole('checkbox', { name: 'Seleccionar PFC-2026-002' })).toBeDisabled();
    const rowAction = screen.getByRole('button', { name: 'Fraccionar — PFC-2026-002' });
    expect(rowAction).toBeEnabled();
    expect(rowAction.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(rowAction);
    await screen.findByRole('dialog');
    expect(start).toHaveBeenCalledExactlyOnceWith(['PFC-2026-002']);
    const data = await api.list();
    expect(data.batches[0].sources).toHaveLength(1);
    expect(data.units.find((unit) => unit.id === source?.id)?.state).not.toBe('inLaboratory');
    expect(data.units.find((unit) => unit.id === 'PFC-2026-002')?.state).toBe('inLaboratory');
    expect(screen.queryByRole('button', { name: t('saveDraft') })).not.toBeInTheDocument();
  });
  it('continues through the plasma branches and keeps the pediatric split available after undo', async () => {
    const api = createMockFractionationApi();
    const source = (await api.list()).units.find((unit) => unit.component === 'wholeBlood');
    if (!source) throw new Error('Missing synthetic whole-blood fixture');
    const initial = await api.start([source.id]);
    render(<FractionationWorkflow initial={initial} api={api} onClose={vi.fn()} onSaved={vi.fn()} t={t} />);
    const plasma = screen.getByRole('button', { name: `${t('fractionationSeparatePlasma')} - ${source.code}` });
    const pediatric = screen.getByRole('button', { name: `${t('fractionationSeparatePediatric')} - ${source.code}` });
    fireEvent.click(plasma);
    expect(plasma).toBeDisabled();
    expect(pediatric).toBeDisabled();
    const prpCode = `${source.code}-PRP`;
    expect(screen.getByText(prpCode)).toBeInTheDocument();
    expect(screen.getByRole('button', { name: `${t('fractionationUsePlasma24')} - ${prpCode}` })).toBeEnabled();
    fireEvent.click(screen.getByRole('button', { name: `${t('fractionationUsePFC')} - ${prpCode}` }));
    fireEvent.click(screen.getByRole('button', { name: `${t('fractionationSplit')} - ${prpCode}-PFC` }));
    expect(screen.getByText(`${prpCode}-PFC-CRIO`)).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole('button', { name: t('fractionationClearBranch') })[0]);
    expect(screen.queryByText(prpCode)).not.toBeInTheDocument();
    expect(plasma).toBeEnabled();
    fireEvent.click(pediatric);
    expect(screen.getByText(`${source.code}-PED`)).toBeInTheDocument();
    expect(screen.getAllByText(source.code)).toHaveLength(2);
  });
  it('starts a process, saves a partial tree and resumes after the two-action exit confirmation', async () => {
    const api = createMockFractionationApi();
    render(<FractionationPage api={api} />);
    fireEvent.click(await screen.findByRole('checkbox', { name: 'Seleccionar PFC-2026-002' }));
    fireEvent.click(screen.getByRole('button', { name: t('fractionate') }));
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).queryByRole('button', { name: t('saveDraft') })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: t('next') })).toBeEnabled();
    fireEvent.click(within(dialog).getByRole('button', { name: 'Dividir - PFC-2026-002' }));
    fireEvent.click(within(dialog).getByRole('button', { name: t('close') }));
    const exit = screen.getByRole('dialog', { name: t('exitTitle') });
    expect(exit).toBeDefined();
    const buttons = within(exit.querySelector('.cds--modal-footer') as HTMLElement).getAllByRole('button');
    expect(buttons).toHaveLength(2);
    fireEvent.click(within(exit as HTMLElement).getByRole('button', { name: t('leave') }));
    await waitFor(() => expect(screen.queryByRole('dialog')).not.toBeInTheDocument());
    const saved = (await api.list()).batches[0];
    expect(saved.operator).toBe('Profesional DEMO');
    expect(saved.nodes).toHaveLength(3);
    fireEvent.click(await screen.findByRole('button', { name: t('fractionationResume') }));
    expect(screen.getByLabelText(t('fractionationOperator'))).toHaveValue('Profesional DEMO');
    expect(screen.getByText(t('componentCryo'))).toBeInTheDocument();
  });
  it('autofills the operator and service and advances to the plasma and red cell labels', async () => {
    const api = createMockFractionationApi();
    const source = (await api.list()).units.find((unit) => unit.component === 'wholeBlood');
    if (!source) throw new Error('Missing synthetic whole-blood fixture');
    const initial = await api.start([source.id]);
    render(<FractionationWorkflow initial={initial} api={api} onClose={vi.fn()} onSaved={vi.fn()} t={t} />);
    expect(screen.getByLabelText(t('fractionationOperator'))).toHaveValue('Profesional DEMO');
    expect(screen.getByLabelText(t('fractionationOperator'))).toHaveAttribute('readonly');
    await waitFor(() =>
      expect(screen.getByLabelText(t('fractionationService'))).toHaveValue('UPSS Banco de Sangre - Hospital DEMO'),
    );
    expect(screen.queryByLabelText(t('fractionationSystem'))).not.toBeInTheDocument();
    expect(screen.queryByLabelText(t('observations'))).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: `${t('fractionationSeparatePlasma')} - ${source.code}` }));
    fireEvent.click(screen.getByRole('button', { name: t('next') }));
    expect(await screen.findByRole('region', { name: `${source.code}-PRP` })).toHaveTextContent(t('componentPRP'));
    expect(screen.queryByLabelText(t('fractionationVolumeEstimated'))).not.toBeInTheDocument();
    expect(screen.queryByText(t('fractionationFinishBranches'))).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('previous') })).toBeEnabled();
    const saved = (await api.list()).batches[0];
    expect(saved.completedSteps).toEqual(['fractionationPlan']);
    expect(finalNodes(saved).map((node) => node.component)).toEqual(['redCells', 'plateletRichPlasma']);
  });
  it('keeps the two-action X confirmation and can discard only unsaved edits', async () => {
    const api = createMockFractionationApi();
    const initial = await api.start(['PFC-2026-002']);
    const save = vi.spyOn(api, 'save');
    const close = vi.fn();
    render(<FractionationWorkflow initial={initial} api={api} onClose={close} onSaved={vi.fn()} t={t} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dividir - PFC-2026-002' }));
    fireEvent.click(screen.getByRole('button', { name: t('close') }));
    let exit = screen.getByRole('dialog', { name: t('exitTitle') });
    fireEvent.click(within(exit).getByRole('button', { name: t('keepEditing') }));
    expect(close).not.toHaveBeenCalled();
    expect(screen.getByText('PFC-2026-002-CRIO')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('close') }));
    exit = screen.getByRole('dialog', { name: t('exitTitle') });
    fireEvent.click(within(exit).getByRole('checkbox', { name: t('saveBeforeExit') }));
    fireEvent.click(within(exit).getByRole('button', { name: new RegExp(`${t('leave')}$`) }));
    expect(close).toHaveBeenCalledOnce();
    expect(save).not.toHaveBeenCalled();
    expect((await api.list()).batches[0]).toEqual(initial);
  });
  it('does not finalize before confirmation; cancellation keeps origins in laboratory and acceptance quarantines results', async () => {
    const api = createMockFractionationApi();
    const ready = await reviewBatch(api, await api.start(['PFC-2026-002']));
    ready.finalChecks = false;
    const finalize = vi.spyOn(api, 'finalize');
    const close = vi.fn();
    render(<FractionationWorkflow initial={ready} api={api} onClose={close} onSaved={vi.fn()} t={t} />);
    fireEvent.click(screen.getByRole('button', { name: t('fractionationFinish') }));
    expect(finalize).not.toHaveBeenCalled();
    expect(screen.getByRole('alert')).toHaveTextContent(t('fractionationFinalChecksRequired'));
    fireEvent.click(screen.getByLabelText(t('fractionationFinalChecked')));
    fireEvent.click(screen.getByRole('button', { name: t('fractionationFinish') }));
    const warning = screen.getByRole('dialog', { name: t('fractionationFinalWarning') });
    expect(within(warning).getByText(t('fractionationConfirmNoRelease'))).toBeInTheDocument();
    expect(within(warning).getByText(t('fractionationConfirmSourceExit'))).toBeInTheDocument();
    expect(within(warning).getByText(t('fractionationConfirmQuarantine'))).toBeInTheDocument();
    expect(warning.querySelector('svg[data-warning-icon]')).toBeInTheDocument();
    fireEvent.keyDown(document, { key: 'Escape' });
    expect(screen.queryByRole('dialog', { name: t('fractionationFinalWarning') })).not.toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: t('exitTitle') })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('fractionationFinish') }));
    const secondWarning = screen.getByRole('dialog', { name: t('fractionationFinalWarning') });
    fireEvent.click(within(secondWarning).getByRole('button', { name: t('fractionationKeepReviewing') }));
    expect(finalize).not.toHaveBeenCalled();
    expect((await api.list()).units.find((unit) => unit.id === 'PFC-2026-002')?.state).toBe('inLaboratory');
    fireEvent.click(screen.getByRole('button', { name: t('fractionationFinish') }));
    fireEvent.click(screen.getByRole('button', { name: t('fractionationConfirm') }));
    await waitFor(() => expect(close).toHaveBeenCalledOnce());
    expect((await api.list()).units.filter((unit) => unit.parentId).every((unit) => unit.state === 'quarantine')).toBe(
      true,
    );
    expect(showSnackbar).toHaveBeenCalledWith(
      expect.objectContaining({ title: t('fractionationFinalized'), timeoutInMs: 5000 }),
    );
  });
  it('requires bag verification and offers only low-volume red cells', async () => {
    const api = createMockFractionationApi();
    const source = (await api.list()).units.find((unit) => unit.component === 'wholeBlood');
    if (!source) throw new Error('Missing synthetic whole-blood fixture');
    const initial = await api.start([source.id]);
    initial.sources[0].volume = '350';
    initial.nodes[0].volume = '350';
    render(<FractionationWorkflow initial={initial} api={api} onClose={vi.fn()} onSaved={vi.fn()} t={t} />);
    const divide = screen.getByRole('button', { name: `${t('fractionationSeparateLowVolume')} - ${source.code}` });
    expect(divide).toBeDisabled();
    expect(screen.queryByText(t('fractionationSeparatePlasma'))).not.toBeInTheDocument();
    expect(screen.queryByText(t('fractionationSeparatePediatric'))).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('checkbox', { name: t('fractionationVerifyLowVolumeBag') }));
    fireEvent.click(divide);
    expect(screen.getByText(`${source.code}-GRBV`)).toBeInTheDocument();
    expect(divide).toBeDisabled();
  });
  it('shows a manual item 17 line even when the final volume is recorded', async () => {
    const api = createMockFractionationApi();
    const source = (await api.list()).units.find((unit) => unit.component === 'wholeBlood');
    if (!source) throw new Error('Missing synthetic whole-blood fixture');
    const initial = await api.start([source.id]);
    initial.sources[0].volume = '350';
    initial.lowVolumeConfirmedSourceIds = [source.id];
    const batch = splitNode(initial, initial.nodes[0].id, 0);
    finalNodes(batch)[0].volume = '187';
    const { container } = render(<FractionationLabels batch={batch} print t={t} />);
    const item17 = container.querySelector('[data-low-volume-label]');
    expect(item17).toHaveTextContent('Unidad de bajo volumen mL de Glóbulos Rojos');
    expect(item17?.querySelector('[data-manual-volume]')).toBeEmptyDOMElement();
    expect(item17).not.toHaveTextContent('187');
    expect(container.querySelectorAll('[data-manual-volume]')).toHaveLength(1);
  });
  it('hides label printing only during final volume entry', async () => {
    const api = createMockFractionationApi();
    let batch = await api.save(plannedBatch(await api.start(['PFC-2026-002'])), 'fractionationPlan');
    batch = await api.save(labeledBatch(batch), 'fractionationLabels');
    render(<FractionationWorkflow initial={batch} api={api} onClose={vi.fn()} onSaved={vi.fn()} t={t} />);
    expect(screen.queryByRole('button', { name: t('fractionationPrint') })).not.toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: t('previous') }));
    await screen.findAllByRole('option', { name: '1–6 °C' });
    expect(screen.getByRole('button', { name: t('fractionationPrint') })).toBeInTheDocument();
  });
  it('keeps searchable history read-only, closes only with header X and prints final labels with an icon', async () => {
    const api = createMockFractionationApi();
    await api.finalize(await reviewBatch(api, await api.start(['PFC-2026-002'])));
    render(<FractionationPage api={api} />);
    await screen.findByText('PFC-2026-003');
    fireEvent.click(screen.getByRole('button', { name: t('fractionationHistory') }));
    const history = screen.getByRole('dialog');
    expect(history.querySelector('.cds--modal-footer')).not.toBeInTheDocument();
    fireEvent.change(within(history).getByLabelText(t('search')), { target: { value: 'missing' } });
    expect(within(history).queryByRole('button', { name: t('fractionationView') })).not.toBeInTheDocument();
    fireEvent.change(within(history).getByLabelText(t('search')), { target: { value: 'PFC-2026-002-CRIO' } });
    fireEvent.click(within(history).getByRole('button', { name: t('fractionationView') }));
    expect(within(history).queryByRole('button', { name: t('fractionate') })).not.toBeInTheDocument();
    expect(within(history).getAllByRole('button', { name: t('close') })).toHaveLength(1);
    const back = within(history).getByRole('button', { name: t('backToHistory') });
    expect(back.firstElementChild?.tagName.toLowerCase()).toBe('svg');
    expect(back.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    const print = within(history).getByRole('button', { name: t('fractionationPrint') });
    expect(print.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    fireEvent.click(print);
    expect(printDocument).toHaveBeenCalledOnce();
    fireEvent.click(back);
    expect(within(history).getByLabelText(t('search'))).toHaveValue('PFC-2026-002-CRIO');
    expect(within(history).getByRole('button', { name: t('fractionationView') })).toBeInTheDocument();
  });
  it('renders a safe missing-backend error and permits retry, without showing internal details', async () => {
    render(<FractionationPage api={openmrsFractionationApi} />);
    expect(await screen.findByText(t('loadFailed'))).toBeInTheDocument();
    expect(screen.queryByText('BACKEND_NOT_IMPLEMENTED')).not.toBeInTheDocument();
    expect(screen.getByRole('button', { name: t('retry') })).toBeEnabled();
    expect(screen.getByRole('button', { name: t('fractionate') })).toBeDisabled();
  });
  it('keeps internal pointer focus stable without swallowing keyboard blur events', async () => {
    const api = createMockFractionationApi();
    const initial = await api.start(['PFC-2026-002']);
    const blur = vi.fn();
    render(
      <div role="group" onBlur={blur}>
        <FractionationWorkflow initial={initial} api={api} onClose={vi.fn()} onSaved={vi.fn()} t={t} />
      </div>,
    );
    const field = screen.getByLabelText(t('fractionationOperator'));
    const button = screen.getByRole('button', { name: 'Dividir - PFC-2026-002' });
    fireEvent.pointerDown(button);
    fireEvent.blur(field, { relatedTarget: button });
    expect(blur).not.toHaveBeenCalled();
    fireEvent.pointerUp(button);
    fireEvent.blur(field, { relatedTarget: button });
    expect(blur).toHaveBeenCalledOnce();
    fireEvent.click(button);
    expect(screen.getByText('PFC-2026-002-CRIO')).toBeInTheDocument();
  });
  it('keeps edits after failed draft persistence and never announces success or displays technical details', async () => {
    const api = createMockFractionationApi();
    const initial = await api.start(['PFC-2026-002']);
    const failing = { ...api, save: vi.fn().mockRejectedValue(new Error('PRIVATE_BACKEND_TRACE')) };
    render(<FractionationWorkflow initial={initial} api={failing} onClose={vi.fn()} onSaved={vi.fn()} t={t} />);
    fireEvent.click(screen.getByRole('button', { name: 'Dividir - PFC-2026-002' }));
    fireEvent.click(screen.getByRole('button', { name: t('close') }));
    const exit = screen.getByRole('dialog', { name: t('exitTitle') });
    fireEvent.click(within(exit).getByRole('button', { name: t('leave') }));
    expect(await screen.findByText(t('fractionationSaveFailed'))).toBeInTheDocument();
    expect(screen.getByText('PFC-2026-002-CRIO')).toBeInTheDocument();
    expect(screen.queryByText('PRIVATE_BACKEND_TRACE')).not.toBeInTheDocument();
    expect(showSnackbar).not.toHaveBeenCalled();
  });
  it('keeps source traceability and conditional final-label content, while escaping untrusted text', async () => {
    const api = createMockFractionationApi();
    const batch = await reviewBatch(api, await api.start(['PFC-2026-002']));
    for (const node of finalNodes(batch)) {
      node.label.autologous = true;
      node.label.recipientName = '<script>private</script>';
      node.label.recipientDocument = '90000099';
    }
    const { container } = render(<FractionationLabels batch={batch} actual t={t} />);
    expect(container.querySelector('script')).toBeNull();
    expect(screen.getAllByText(t('fractionationAutologousOnly'))).toHaveLength(2);
    expect(screen.getAllByText('ST-DEMO-002')).toHaveLength(2);
    expect(screen.queryByText(/datos sintéticos/i)).not.toBeInTheDocument();
    expect(screen.getAllByText(t('fractionationInfectionWarning'))).toHaveLength(2);
  });
  it('keeps EN/ES keys in parity for all new fractionation content', () => {
    expect(Object.keys(spanish.processing).sort()).toEqual(Object.keys(english.processing).sort());
  });
  it('prints ABO and Rh prominently, includes a blank volume and prints only recorded CMV outcomes', async () => {
    const api = createMockFractionationApi();
    const batch = await reviewBatch(api, await api.start(['PFC-2026-002']));
    const [cryo, plasma] = finalNodes(batch);
    cryo.label.cmvIgGResult = 'reactive';
    plasma.label.cmvIgGResult = 'nonReactive';
    const { container, rerender } = render(<FractionationLabels batch={batch} print t={t} />);
    expect(container.querySelectorAll('[data-manual-volume]')).toHaveLength(2);
    expect(screen.getAllByText('NEGATIVO')).toHaveLength(2);
    expect(screen.getAllByText('A-')).toHaveLength(2);
    expect(screen.getByText('No')).toBeInTheDocument();
    expect(screen.getByText('Sí')).toBeInTheDocument();
    delete cryo.label.cmvIgGResult;
    delete plasma.label.cmvIgGResult;
    rerender(<FractionationLabels batch={batch} print t={t} />);
    expect(screen.queryByText(t('fractionationCmvSeronegative'))).not.toBeInTheDocument();
  });
});
