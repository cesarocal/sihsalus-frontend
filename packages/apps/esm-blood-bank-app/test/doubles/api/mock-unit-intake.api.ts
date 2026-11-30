import {
  intakeIsResolved,
  intakeRequiresReason,
  type IntakeDraft,
  type IntakeReceipt,
  type IntakeSubmission,
  type IntakeWorkspace,
  withIntakeOutcomes,
} from '../../../src/sections/inventory/unit-intake/unit-intake.types';

interface MockIntakeStore {
  intakes: IntakeReceipt[];
  drafts: { owner: string; draft: IntakeDraft }[];
  reviews?: IntakeSubmission[];
}

function intakeError(code: string) {
  return Object.assign(new Error(code), { responseBody: { error: code } });
}

export function createMockUnitIntakeApi(
  scope: string,
  label: (number: number) => string,
  owner = 'demo',
  storageLabel = 'Demo Warehouse',
) {
  const key = `sihsalus.blood-bank.unit-intake.v1:${scope}`;
  const read = (): MockIntakeStore => {
    const stored: MockIntakeStore | IntakeReceipt[] = JSON.parse(sessionStorage.getItem(key) ?? '[]');
    return Array.isArray(stored) ? { intakes: stored, drafts: [] } : stored;
  };
  const write = (store: MockIntakeStore) => sessionStorage.setItem(key, JSON.stringify(store));
  const sources = Array.from({ length: 3 }, (_, index) => ({
    id: `demo-stock-source-${index + 1}`,
    label: label(index + 1),
  }));
  const storageLocations = [{ id: scope, label: storageLabel }];

  function validateSubmission({ units }: IntakeSubmission) {
    for (const unit of units) {
      if (intakeRequiresReason(unit.decision) && !unit.nonconformityReason?.trim()) {
        throw intakeError('INTAKE_NONCONFORMITY_REQUIRED');
      }
      if (unit.decision !== 'ACEPTADA') continue;
      if (!units.every(intakeIsResolved)) throw intakeError('INTAKE_REVIEW_INCOMPLETE');
      if (!unit.sealCode?.trim()) {
        throw intakeError('INTAKE_ACCEPTANCE_CHECKS_REQUIRED');
      }
      if (!unit.expiresAt || !(Date.parse(unit.expiresAt) > Date.now())) {
        throw intakeError('INTAKE_ACCEPTANCE_EXPIRY_REQUIRED');
      }
      if (!unit.storedAt || !Number.isFinite(unit.storageTemperatureC)) {
        throw intakeError('INTAKE_ACCEPTANCE_STORAGE_REQUIRED');
      }
      if (unit.storageLocationId !== undefined && unit.storageLocationId !== scope) {
        throw intakeError('INTAKE_STORAGE_LOCATION_UNAVAILABLE');
      }
    }
  }

  return {
    async list(): Promise<IntakeWorkspace> {
      const { intakes, drafts } = read();
      return {
        sources,
        storageLocations,
        intakes,
        drafts: drafts.filter((entry) => entry.owner === owner).map(({ draft }) => withIntakeOutcomes(draft)),
      };
    },
    async saveDraft(draft: IntakeDraft): Promise<IntakeDraft> {
      const store = read();
      const existing = store.drafts.find((entry) => entry.draft.id === draft.id);
      const receipt = store.intakes.find(({ id }) => id === draft.id);
      if (
        (receipt && (receipt.state !== 'EN_REVISION' || receipt.units.length > 0 || !existing || draft.step !== 1)) ||
        (existing && existing.owner !== owner) ||
        draft.revision !== (existing?.draft.revision ?? 0)
      ) {
        throw intakeError('INTAKE_DRAFT_CONFLICT');
      }
      const saved = {
        ...withIntakeOutcomes(draft),
        revision: draft.revision + 1,
        updatedAt: new Date().toISOString(),
      };
      let intakes = store.intakes;
      if (saved.step === 1) {
        const source = sources.find(({ id }) => id === saved.header.sourceId);
        if (!source) throw intakeError('INTAKE_SOURCE_UNAVAILABLE');
        const headerReceipt: IntakeReceipt = {
          id: saved.id,
          state: 'EN_REVISION',
          stockOperationId: null,
          source: source.label,
          operationDate: receipt?.operationDate ?? saved.updatedAt,
          containerIdentifier: saved.header.containerIdentifier,
          units: [],
        };
        intakes = receipt
          ? store.intakes.map((item) => (item.id === receipt.id ? headerReceipt : item))
          : [headerReceipt, ...store.intakes];
      }
      write({
        ...store,
        intakes,
        drafts: [{ owner, draft: saved }, ...store.drafts.filter((entry) => entry.draft.id !== saved.id)],
      });
      return saved;
    },
    async save(submission: IntakeSubmission): Promise<IntakeReceipt> {
      const intake = withIntakeOutcomes(submission);
      const { intakes, drafts, reviews = [] } = read();
      const existing = intakes.find(({ id }) => id === intake.id);
      if (existing && (existing.state === 'FINALIZADO' || existing.units.length > 0)) return existing;
      const draft = drafts.find((entry) => entry.draft.id === intake.id);
      if (
        (existing && !draft) ||
        (draft && draft.owner !== owner) ||
        (intake.draftRevision ?? 0) !== (draft?.draft.revision ?? 0)
      ) {
        throw intakeError('INTAKE_DRAFT_CONFLICT');
      }
      const source = sources.find(({ id }) => id === intake.sourceId);
      if (!source) throw intakeError('INTAKE_SOURCE_UNAVAILABLE');
      validateSubmission(intake);
      const sequence = existing ? intakes.length - intakes.indexOf(existing) : intakes.length + 1;
      const receipt: IntakeReceipt = {
        id: intake.id,
        state: intake.units.every(intakeIsResolved) ? 'FINALIZADO' : 'EN_REVISION',
        stockOperationId: null,
        source: source.label,
        operationDate: existing?.operationDate ?? new Date().toISOString(),
        containerIdentifier: intake.containerIdentifier,
        units: intake.units.map(
          ({ originalCode, decision, component, bloodGroup, screeningDocumentNumber, screeningTests }, index) => ({
            code: `DEMO-${sequence}-${index + 1}`,
            originalCode,
            decision,
            component,
            bloodGroup,
            screeningDocumentNumber,
            screeningTests,
          }),
        ),
      };
      write({
        intakes: existing ? intakes.map((item) => (item.id === existing.id ? receipt : item)) : [receipt, ...intakes],
        drafts: drafts.filter((entry) => entry.draft.id !== intake.id),
        reviews: receipt.state === 'EN_REVISION' ? [intake, ...reviews] : reviews,
      });
      return receipt;
    },
    async getReview(id: string): Promise<IntakeSubmission> {
      const review = read().reviews?.find((item) => item.id === id);
      if (!review) throw intakeError('INTAKE_REVIEW_UNAVAILABLE');
      return withIntakeOutcomes(review);
    },
    async close(submission: IntakeSubmission): Promise<IntakeReceipt> {
      const intake = withIntakeOutcomes(submission);
      const store = read();
      const existing = store.intakes.find(({ id }) => id === intake.id);
      if (!existing?.units.length) throw intakeError('INTAKE_REVIEW_UNAVAILABLE');
      if (existing.state === 'FINALIZADO') return existing;
      if (!intake.units.every(intakeIsResolved)) throw intakeError('INTAKE_REVIEW_INCOMPLETE');
      validateSubmission(intake);
      const receipt: IntakeReceipt = {
        ...existing,
        state: 'FINALIZADO',
        units: existing.units.map((unit) => {
          const revised = intake.units.find(({ originalCode }) => originalCode === unit.originalCode);
          return revised
            ? {
                ...unit,
                decision: revised.decision,
                screeningDocumentNumber: revised.screeningDocumentNumber,
                screeningTests: revised.screeningTests,
              }
            : unit;
        }),
      };
      write({
        ...store,
        intakes: store.intakes.map((item) => (item.id === receipt.id ? receipt : item)),
        reviews: store.reviews?.filter(({ id }) => id !== receipt.id),
      });
      return receipt;
    },
  };
}
