import {
  Button,
  ComposedModal,
  InlineLoading,
  InlineNotification,
  ModalBody,
  ModalFooter,
  ModalHeader,
  Search,
  Select,
  SelectItem,
} from '@carbon/react';
import { ArrowLeft, Printer } from '@carbon/react/icons';
import { useState } from 'react';
import { formatListDate } from '../../shared/format-list-date';
import { printDocument } from '../../shared/print-document';
import {
  normalizeSearch,
  ProcessingTable,
  type ProcessingTranslate,
  useProcessingData,
} from '../../shared/processing-page.component';
import shared from '../applicant-selection/selection.scss';
import { FractionationContent } from '../laboratory/fractionation/fractionation-content.component';
import styles from './inventory.scss';
import type { InventoryOperation } from './inventory.types';
import { DisposalAct, QualitySealReprintHistory, QualitySeals } from './inventory-documents.component';
import { inventoryDisplayDate } from './inventory-rules';
import { ReceiptDetails } from './unit-intake/unit-intake-receipt.component';
import type { IntakeReceipt } from './unit-intake/unit-intake.types';
import { useUnitIntakeApi } from './unit-intake/use-unit-intake-api';

const responsibleFor = (operation: InventoryOperation) =>
  operation.kind === 'disposal' ? operation.witnesses : (operation.completedBy ?? operation.serviceResponsible);

type HistoryDetail = InventoryOperation | { kind: 'intake'; receipt: IntakeReceipt };

export function InventoryHistory({
  operations,
  title,
  canIntake,
  canManageQualitySeal,
  onClose,
  onResume,
  onContinueIntake,
  t,
}: {
  operations: InventoryOperation[];
  title: string;
  canIntake: boolean;
  canManageQualitySeal: boolean;
  onClose: () => void;
  onResume: (operation: InventoryOperation, reprint?: boolean) => void;
  onContinueIntake: (id: string) => void;
  t: ProcessingTranslate;
}) {
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState('');
  const [selectedDetail, setDetail] = useState<HistoryDetail | null>(null);
  const [printFailed, setPrintFailed] = useState(false);
  const { api, availableSession } = useUnitIntakeApi(t);
  const intake = useProcessingData(api.list, canIntake && availableSession);
  const showType = canIntake || canManageQualitySeal;
  const detail =
    (selectedDetail?.kind === 'qualitySeal' && !canManageQualitySeal) ||
    (selectedDetail?.kind === 'intake' && !canIntake)
      ? null
      : selectedDetail;
  const searchTerm = normalizeSearch(search);
  const filtered = operations
    .filter(
      (op) =>
        (op.kind === 'disposal' || canManageQualitySeal) &&
        (!kind || op.kind === kind) &&
        normalizeSearch(`${op.id} ${responsibleFor(op)} ${op.units.map((unit) => unit.id).join(' ')}`).includes(
          searchTerm,
        ),
    )
    .map((op) => ({
      id: op.id,
      updatedAt: op.updatedAt,
      cells: [
        op.id,
        ...(showType ? [t(op.kind === 'qualitySeal' ? 'inventoryQualitySeal' : 'inventoryDispose')] : []),
        op.units.map((unit) => unit.id).join(', '),
        `${inventoryDisplayDate(op.date)} ${op.time}`,
        ...(canIntake ? [''] : []),
        responsibleFor(op) || '—',
        t(op.stage === 'completed' ? 'inventoryOperationCompleted' : 'inventoryOperationInProgress'),
        <div key="actions">
          <Button kind="ghost" size="sm" onClick={() => setDetail(op)}>
            {t('inventoryView')}
          </Button>
          {op.stage !== 'completed' && (
            <Button kind="ghost" size="sm" onClick={() => onResume(op)}>
              {t('inventoryResume')}
            </Button>
          )}
        </div>,
      ],
    }));
  const receipts = canIntake && availableSession && (!kind || kind === 'intake') ? (intake.data?.intakes ?? []) : [];
  const drafts = canIntake && availableSession && (!kind || kind === 'intake') ? (intake.data?.drafts ?? []) : [];
  const draftIds = new Set(drafts.map(({ id }) => id));
  const historicalDrafts = drafts
    .filter(({ id }) => !receipts.some((receipt) => receipt.id === id))
    .map(
      ({ id, header, updatedAt }): IntakeReceipt => ({
        id,
        state: 'BORRADOR',
        containerIdentifier: header.containerIdentifier?.trim() || t('intakeUnnamedDraft'),
        source: intake.data?.sources.find(({ id }) => id === header.sourceId)?.label,
        operationDate: updatedAt,
        units: [],
      }),
    );
  const rows = filtered
    .concat(
      [...receipts, ...historicalDrafts]
        .filter((receipt) =>
          normalizeSearch(
            [
              receipt.id,
              receipt.containerIdentifier,
              receipt.source,
              ...receipt.units.flatMap((unit) => [unit.originalCode, unit.code]),
            ].join(' '),
          ).includes(searchTerm),
        )
        .map((receipt) => ({
          id: `intake:${receipt.id}`,
          updatedAt: receipt.operationDate ?? '',
          cells: [
            receipt.containerIdentifier || receipt.id,
            t('inventoryIntakeType'),
            receipt.units.map((unit) => unit.originalCode).join(', '),
            formatListDate(receipt.operationDate),
            receipt.source ?? '',
            '',
            t(
              receipt.state === 'EN_REVISION' && !receipt.units.length
                ? 'inventoryOperationInProgress'
                : `intakeStatus_${receipt.state}`,
            ),
            <div key="actions">
              <Button kind="ghost" size="sm" onClick={() => setDetail({ kind: 'intake', receipt })}>
                {t('inventoryView')}
              </Button>
              {receipt.state !== 'FINALIZADO' &&
                (draftIds.has(receipt.id) || (receipt.state === 'EN_REVISION' && receipt.units.length > 0)) && (
                <Button kind="ghost" size="sm" onClick={() => onContinueIntake(receipt.id)}>
                  {t('intakeContinue')}
                </Button>
              )}
            </div>,
          ],
        })),
    )
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
  return (
    <ComposedModal
      open
      size="lg"
      className={shared.workflow}
      preventCloseOnClickOutside
      aria-label={title}
      onClose={onClose}
    >
      <ModalHeader title={title} iconDescription={t('close')} closeModal={onClose} />
      <ModalBody>
        <FractionationContent>
          {detail ? (
            <>
              <Button
                kind="ghost"
                size="sm"
                className={styles.back}
                onClick={() => {
                  setDetail(null);
                  setPrintFailed(false);
                }}
              >
                <ArrowLeft size={16} aria-hidden="true" />
                {t('backToHistory')}
              </Button>
              {printFailed && <InlineNotification hideCloseButton kind="error" title={t('printFailed')} />}
              {detail.kind === 'qualitySeal' ? (
                <>
                  <QualitySeals operation={detail} t={t} />
                  <QualitySealReprintHistory operation={detail} t={t} />
                </>
              ) : detail.kind === 'intake' ? (
                <ReceiptDetails receipt={detail.receipt} t={t} />
              ) : (
                <DisposalAct operation={detail} t={t} />
              )}
            </>
          ) : (
            <>
              <div className={styles.toolbar}>
                <Search
                  id="inventory-history-search"
                  labelText={t('search')}
                  placeholder={t(canIntake ? 'inventoryIntakeHistorySearch' : 'inventoryHistorySearch')}
                  value={search}
                  closeButtonLabelText={t('clearSearch')}
                  onChange={(event) => setSearch(event.target.value)}
                />
                {showType && (
                  <Select
                    id="inventory-history-kind"
                    labelText={t('inventoryOperationType')}
                    value={kind}
                    onChange={(event) => setKind(event.target.value)}
                  >
                    <SelectItem value="" text={t('inventoryAllOperations')} />
                    {canIntake && <SelectItem value="intake" text={t('inventoryIntakeType')} />}
                    {canManageQualitySeal && <SelectItem value="qualitySeal" text={t('inventoryQualitySeal')} />}
                    <SelectItem value="disposal" text={t('inventoryDispose')} />
                  </Select>
                )}
              </div>
              {canIntake && !availableSession && (
                <InlineNotification hideCloseButton kind="warning" title={t('intakeLocationRequired')} />
              )}
              {canIntake && availableSession && intake.loading && <InlineLoading description={t('intakeLoading')} />}
              {canIntake && availableSession && intake.failed && (
                <>
                  <InlineNotification hideCloseButton kind="error" title={t('intakeLoadFailed')} />
                  <Button kind="tertiary" size="sm" onClick={intake.reload}>
                    {t('retry')}
                  </Button>
                </>
              )}
              <ProcessingTable
                title={title}
                columns={[
                  'inventoryOperation',
                  ...(showType ? ['inventoryOperationType'] : []),
                  'fractionationCode',
                  'inventoryDate',
                  ...(canIntake ? ['intakeSourceCenter'] : []),
                  'inventoryHistoryResponsible',
                  'status',
                  'actions',
                ]}
                rows={rows}
                loading={canIntake && availableSession && intake.loading && rows.length === 0}
                failed={false}
                reload={() => {}}
                emptyHelp={t(showType ? 'inventoryHistoryEmpty' : 'inventoryDisposalHistoryEmpty')}
                filterKey={`${search}:${kind}`}
                t={t}
              />
            </>
          )}
        </FractionationContent>
      </ModalBody>
      {detail?.kind === 'qualitySeal' && detail.stage === 'completed' && (
        <ModalFooter className={`${shared.footer} ${styles.printFooter}`}>
          <div>
            <Button kind="ghost" renderIcon={Printer} onClick={() => onResume(detail, true)}>
              {t('inventoryReprintTitle')}
            </Button>
          </div>
        </ModalFooter>
      )}
      {detail?.kind === 'disposal' && detail.stage === 'completed' && (
        <ModalFooter className={`${shared.footer} ${styles.printFooter}`}>
          <div>
            <Button
              kind="ghost"
              size="sm"
              renderIcon={Printer}
              onClick={() => {
                setPrintFailed(false);
                try {
                  printDocument(<DisposalAct operation={detail} print t={t} />, t('inventoryActTitle'), () =>
                    setPrintFailed(true),
                  );
                } catch {
                  setPrintFailed(true);
                }
              }}
            >
              {t('inventoryPrintAct')}
            </Button>
          </div>
        </ModalFooter>
      )}
    </ComposedModal>
  );
}
