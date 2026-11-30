import { Button, InlineLoading, InlineNotification } from '@carbon/react';
import { Add } from '@carbon/react/icons';
import { useCallback, useRef, useState } from 'react';
import type { ExitSaveResult } from '../../../shared/exit-confirmation.component';
import { notifySuccess } from '../../../shared/notify-success';
import { ProcessingModal } from '../../../shared/processing-modal.component';
import {
  useProcessingData,
  useProcessingTranslation,
  type ProcessingTranslate,
} from '../../../shared/processing-page.component';
import shared from '../../applicant-selection/selection.scss';
import { FractionationContent } from '../../laboratory/fractionation/fractionation-content.component';
import { IntakeUnitFields, newIntakeUnit, ReceptionFields } from './unit-intake-form.component';
import { ReceiptDetails } from './unit-intake-receipt.component';
import {
  intakeIsResolved,
  intakeRequiresReason,
  maxIntakeUnits,
  type IntakeDraft,
  type IntakeReceipt,
  type IntakeUnit,
  type UnitDraft,
  withIntakeOutcome,
} from './unit-intake.types';
import { useUnitIntakeApi } from './use-unit-intake-api';

type ModalProps = {
  onClose: () => void;
  onSaved: () => void;
  intakeId?: string;
};

const reviewSteps = ['intakeReceivedUnits'] as const;
const steps = ['intakeReception', ...reviewSteps] as const;
const newDraft = (): IntakeDraft => ({
  id: crypto.randomUUID(),
  revision: 0,
  step: 0,
  header: { sourceId: '' },
  units: [newIntakeUnit()],
});

const saveFeedback = {
  ACCESS_DENIED: 'intakeAccessDenied',
  FR08_PROVIDER_REQUIRED: 'intakeProviderRequired',
  INTAKE_DUPLICATE_UNIT: 'intakeDuplicateUnit',
  INTAKE_DRAFT_CONFLICT: 'intakeDraftConflict',
  INTAKE_DRAFT_LIMIT: 'intakeDraftLimit',
  INTAKE_SOURCE_UNAVAILABLE: 'intakeSourceUnavailable',
  INTAKE_REVIEW_INCOMPLETE: 'intakeReviewIncomplete',
  INTAKE_NONCONFORMITY_REQUIRED: 'intakeNonconformityError',
  INTAKE_REVIEW_NOT_FOUND: 'intakeReviewUnavailable',
  INTAKE_REVIEW_UNAVAILABLE: 'intakeReviewUnavailable',
  INTAKE_ACCEPTANCE_CHECKS_REQUIRED: 'intakeAcceptanceChecksRequired',
  INTAKE_ACCEPTANCE_STORAGE_REQUIRED: 'intakeAcceptanceStorageRequired',
  INTAKE_ACCEPTANCE_EXPIRY_REQUIRED: 'intakeAcceptanceExpiryRequired',
  INTAKE_STORAGE_LOCATION_UNAVAILABLE: 'intakeStorageLocationUnavailable',
} as const;

function submissionFeedback(cause: unknown, fallback: string) {
  const body = cause && typeof cause === 'object' && 'responseBody' in cause ? cause.responseBody : undefined;
  const code = body && typeof body === 'object' && 'error' in body ? body.error : undefined;
  return Object.entries(saveFeedback).find(([key]) => key === code)?.[1] ?? fallback;
}

export function UnitIntakeModal(props: ModalProps) {
  const t = useProcessingTranslation();
  const { api, site, owner, availableSession } = useUnitIntakeApi(t);
  return (
    <IntakeDialog
      key={`${site ?? ''}:${owner ?? ''}:${props.intakeId ?? ''}`}
      api={api}
      availableSession={availableSession}
      t={t}
      {...props}
    />
  );
}

function IntakeDialog({
  api,
  availableSession,
  t,
  intakeId,
  onClose,
  onSaved,
}: ModalProps & {
  api: ReturnType<typeof useUnitIntakeApi>['api'];
  availableSession: boolean;
  t: ProcessingTranslate;
}) {
  const load = useCallback(async () => {
    const workspace = await api.list();
    const draft = workspace.drafts.find(({ id }) => id === intakeId);
    if (!intakeId || draft) return { workspace, initial: draft, reviewing: false };
    if (!workspace.intakes.some(({ id, state, units }) => id === intakeId && state === 'EN_REVISION' && units.length)) {
      throw new Error('INTAKE_REVIEW_UNAVAILABLE');
    }
    const review = await api.getReview(intakeId);
    const { id, draftRevision, units, ...header } = review;
    const initial: IntakeDraft = {
      id,
      revision: draftRevision ?? 0,
      step: 1,
      header,
      units: units.map(({ bloodGroup, ...unit }) => ({
        ...unit,
        aboGroup: bloodGroup.slice(0, -1),
        rhFactor: bloodGroup.slice(-1),
        key: crypto.randomUUID(),
      })),
    };
    return { workspace, initial, reviewing: true };
  }, [api, intakeId]);
  const { data: loaded, failed, loading, reload } = useProcessingData(load, availableSession);
  const data = loaded?.workspace;
  const [empty] = useState(newDraft);
  const [edited, setDraft] = useState<IntakeDraft>();
  const initial = loaded?.initial ?? empty;
  const draft = edited ?? initial;
  const [dirty, setDirty] = useState(false);
  const [saving, setSaving] = useState(false);
  const [errors, setErrors] = useState<string[]>([]);
  const [feedbackKey, setFeedbackKey] = useState('');
  const [saved, setSaved] = useState<IntakeReceipt>();
  const fields = useRef<HTMLDivElement>(null);
  const pending = useRef(false);
  const { header, step, units } = draft;
  const reviewing = loaded?.reviewing ?? false;
  const ready = availableSession && !!data && !loading && !failed && !saved && (!intakeId || !!loaded?.initial);
  const resolved = units.every(intakeIsResolved);
  const closesIntake = reviewing || resolved;

  function change(patch: Partial<IntakeDraft>) {
    setDraft((current) => ({ ...(current ?? initial), ...patch }));
    setDirty(true);
  }

  function changeUnit(unit: UnitDraft, patch: Partial<UnitDraft>) {
    const updated = withIntakeOutcome({ ...unit, ...patch });
    if (updated.decision !== unit.decision) updated.nonconformityReason = undefined;
    change({ units: units.map((item) => (item.key === unit.key ? updated : item)) });
  }

  async function persistDraft(): Promise<ExitSaveResult> {
    if (pending.current || !ready) return 'failed';
    if (!dirty && step === 1) return 'unchanged';
    setErrors([]);
    setFeedbackKey('');
    if (step === 0 && !validateReception()) return 'failed';
    pending.current = true;
    setSaving(true);
    try {
      const updated = await api.saveDraft({ ...draft, step: 1 });
      setDraft(updated);
      setDirty(false);
      notifySuccess(t('intakeDraftSaved'));
      onSaved();
      return 'saved';
    } catch (cause) {
      setFeedbackKey(submissionFeedback(cause, 'intakeDraftSaveFailed'));
      return 'failed';
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  function validationFailure(key: string) {
    setErrors([key]);
    return null;
  }

  function validControls() {
    return !fields.current?.querySelector('input:invalid, select:invalid, textarea:invalid');
  }

  function validateReception() {
    if (!data?.sources.some(({ id }) => id === header.sourceId)) {
      return validationFailure('intakeChooseSourceError');
    }
    if ((header.receptionTemperatureC !== undefined) !== Boolean(header.measuredAt)) {
      return validationFailure('intakeMeasurementError');
    }
    if (header.measuredAt) {
      const measuredAt = Date.parse(header.measuredAt);
      if (!Number.isFinite(measuredAt) || measuredAt > Date.now() || !Number.isFinite(header.receptionTemperatureC)) {
        return validationFailure('intakeInvalidFields');
      }
    }
    return validControls() || validationFailure('intakeInvalidFields');
  }

  function prepareUnits() {
    if (!resolved && (reviewing || units.some(({ decision }) => decision === 'ACEPTADA'))) {
      return validationFailure('intakeReviewIncomplete');
    }
    const prepared: IntakeUnit[] = [];
    for (const {
      key: _key,
      component,
      aboGroup,
      rhFactor,
      storageLocationId,
      storageTemperatureC,
      storedAt,
      ...unit
    } of units) {
      const originalCode = unit.originalCode.trim();
      if (!originalCode || !component || !aboGroup || !rhFactor) {
        return validationFailure('intakeUnitRequiredError');
      }
      if (unit.extractionDate && unit.expiresAt && unit.extractionDate > unit.expiresAt.slice(0, 10)) {
        return validationFailure('intakeDateOrderError');
      }
      if (intakeRequiresReason(unit.decision) && !unit.nonconformityReason?.trim()) {
        return validationFailure('intakeNonconformityError');
      }
      const accepted = unit.decision === 'ACEPTADA';
      if (unit.sealVerified && !unit.sealCode?.trim()) {
        return validationFailure('intakeSealRequiredError');
      }
      if (accepted && !unit.expiresAt) {
        return validationFailure('intakeAcceptanceExpiryRequired');
      }
      const storageId = storageLocationId ?? data?.storageLocations[0]?.id;
      if (accepted && (!Number.isFinite(storageTemperatureC) || !storedAt || !storageId)) {
        return validationFailure('intakeAcceptanceStorageRequired');
      }
      if (accepted && !data?.storageLocations.some(({ id }) => id === storageId)) {
        return validationFailure('intakeStorageLocationUnavailable');
      }
      prepared.push({
        ...unit,
        originalCode,
        component,
        bloodGroup: `${aboGroup}${rhFactor}`,
        ...(accepted && {
          storageLocationId: storageId,
          storageTemperatureC,
          storedAt,
        }),
      });
    }
    if (new Set(prepared.map(({ originalCode }) => originalCode.toUpperCase())).size !== prepared.length) {
      return validationFailure('intakeDuplicateCodeError');
    }
    return validControls() ? prepared : validationFailure('intakeInvalidFields');
  }

  async function advance() {
    if (pending.current || !ready) return;
    if (step === 0) {
      await persistDraft();
      return;
    }
    setErrors([]);
    setFeedbackKey('');
    const prepared = prepareUnits();
    if (!prepared) return;
    pending.current = true;
    setSaving(true);
    try {
      const submission = {
        ...header,
        id: draft.id,
        units: prepared,
      };
      const receipt = reviewing
        ? await api.close(submission)
        : await api.save({ ...submission, draftRevision: draft.revision });
      setSaved(receipt);
      setDirty(false);
      notifySuccess(t(receipt.state === 'FINALIZADO' ? 'intakeClosed' : 'intakeSaved'));
      onSaved();
    } catch (cause) {
      setFeedbackKey(submissionFeedback(cause, closesIntake ? 'intakeCloseFailed' : 'intakeSaveFailed'));
    } finally {
      pending.current = false;
      setSaving(false);
    }
  }

  return (
    <ProcessingModal
      title={t(reviewing ? 'intakeReview' : 'inventoryIntake')}
      steps={reviewing ? reviewSteps : steps}
      step={reviewing ? 0 : step}
      completed={saved ? [...(reviewing ? reviewSteps : steps)] : !reviewing && step === 1 ? [steps[0]] : []}
      finalized={!!saved}
      saving={saving}
      errors={errors}
      failed={feedbackKey}
      saveErrorText={t('intakeDraftSaveFailed')}
      onClose={onClose}
      onDraft={ready && !reviewing && step === 1 ? async () => (await persistDraft()) !== 'failed' : undefined}
      onSaveBeforeExit={reviewing ? undefined : () => (dirty ? persistDraft() : Promise.resolve('unchanged'))}
      onAdvance={() => void advance()}
      advanceLabel={t(step === 0 ? 'intakeSaveReceptionAndContinue' : closesIntake ? 'intakeClose' : 'intakeSave')}
      advanceDisabled={!ready}
      hideStepHeading={step === 0 || !!saved}
      t={t}
    >
      <FractionationContent>
        {!availableSession && <InlineNotification hideCloseButton kind="warning" title={t('intakeLocationRequired')} />}
        {availableSession && loading && <InlineLoading description={t('intakeLoading')} />}
        {failed && (
          <>
            <InlineNotification
              hideCloseButton
              kind="error"
              title={t(intakeId ? 'intakeReviewLoadFailed' : 'intakeLoadFailed')}
            />
            <Button kind="tertiary" onClick={reload}>
              {t('retry')}
            </Button>
          </>
        )}
        {saved && (
          <>
            <InlineNotification
              hideCloseButton
              kind="info"
              title={t(saved.state === 'FINALIZADO' ? 'intakeClosed' : 'intakeSaved')}
              subtitle={saved.state === 'EN_REVISION' ? t('intakeSavedHelp') : undefined}
            />
            <ReceiptDetails receipt={saved} t={t} />
          </>
        )}
        {ready && (
          <div ref={fields}>
            {step === 0 && (
              <>
                <fieldset disabled={saving}>
                  <ReceptionFields
                    header={header}
                    sources={data.sources}
                    onChange={(patch) => change({ header: { ...header, ...patch } })}
                    t={t}
                  />
                </fieldset>
                {!data.sources.length && (
                  <InlineNotification hideCloseButton kind="info" title={t('intakeNoSources')} />
                )}
              </>
            )}
            {step === 1 && (
              <fieldset disabled={saving}>
                <div className={shared.trips}>
                  {units.map((unit, index) => (
                    <IntakeUnitFields
                      key={unit.key}
                      unit={unit}
                      index={index}
                      storageLocations={data.storageLocations}
                      identityLocked={reviewing}
                      onChange={(patch) => changeUnit(unit, patch)}
                      onRemove={
                        reviewing || units.length === 1
                          ? undefined
                          : () =>
                              change({
                                units: units.filter(({ key }) => key !== unit.key),
                              })
                      }
                      t={t}
                    />
                  ))}
                </div>
                {!reviewing && (
                  <Button
                    type="button"
                    kind="tertiary"
                    renderIcon={Add}
                    disabled={units.length >= maxIntakeUnits}
                    onClick={() => change({ units: [...units, newIntakeUnit()] })}
                  >
                    {t('intakeAddUnit')}
                  </Button>
                )}
              </fieldset>
            )}
          </div>
        )}
      </FractionationContent>
    </ProcessingModal>
  );
}
