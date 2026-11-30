import type { ComponentType } from '../../laboratory/fractionation/fractionation.types';
import type { ScreeningTest } from '../../laboratory/screening/screening.types';

type IntakeDecision = 'PENDIENTE' | 'ACEPTADA' | 'OBSERVADA' | 'RECHAZADA';

export const intakeRequiresReason = (decision: IntakeDecision) => decision === 'RECHAZADA';
export const intakeIsResolved = ({ decision }: { decision: IntakeDecision }) =>
  decision === 'ACEPTADA' || decision === 'RECHAZADA';

export const intakeChecks = [
  'identificationConforming',
  'sealVerified',
  'integrityConforming',
  'appearanceConforming',
  'transportTemperatureConforming',
  'testDocumentationVerified',
] as const;

export const maxIntakeUnits = 30;

type IntakeChecks = Partial<Record<(typeof intakeChecks)[number], boolean>>;

export interface IntakeUnit extends IntakeChecks {
  originalCode: string;
  component: ComponentType;
  bloodGroup: string;
  extractionDate?: string;
  expiresAt?: string;
  sealCode?: string;
  volumeMl?: number;
  storageLocationId?: string;
  storageTemperatureC?: number;
  storedAt?: string;
  decision: IntakeDecision;
  screeningDocumentNumber?: string;
  screeningTests?: ScreeningTest[];
  nonconformityReason?: string;
  notes?: string;
}

export function withIntakeOutcome<T extends IntakeChecks & Pick<IntakeUnit, 'nonconformityReason'>>(unit: T) {
  let decision: Exclude<IntakeDecision, 'PENDIENTE'> = 'OBSERVADA';
  if (intakeChecks.some((check) => unit[check] === false)) {
    decision = 'RECHAZADA';
  } else if (intakeChecks.every((check) => unit[check] === true)) {
    decision = 'ACEPTADA';
  }
  return {
    ...unit,
    decision,
    nonconformityReason: intakeRequiresReason(decision) ? unit.nonconformityReason : undefined,
  };
}

export interface IntakeSubmission {
  id: string;
  draftRevision?: number;
  sourceId: string;
  containerIdentifier?: string;
  receptionTemperatureC?: number;
  measuredAt?: string;
  coldChainDocumentationVerified?: boolean;
  deliveredByName?: string;
  deliveredByDocument?: string;
  notes?: string;
  units: IntakeUnit[];
}

export type IntakeReceptionHeader = Omit<IntakeSubmission, 'id' | 'units' | 'draftRevision'>;

export type UnitDraft = Omit<IntakeUnit, 'component' | 'bloodGroup'> & {
  key: string;
  component: IntakeUnit['component'] | '';
  aboGroup: string;
  rhFactor: string;
};

export interface IntakeDraft {
  id: string;
  revision: number;
  step: 0 | 1;
  header: IntakeReceptionHeader;
  units: UnitDraft[];
  updatedAt?: string;
}

export function withIntakeOutcomes<T extends IntakeDraft | IntakeSubmission>(intake: T): T {
  return { ...intake, units: intake.units.map(withIntakeOutcome) };
}

export interface IntakeReceipt {
  id: string;
  state: 'BORRADOR' | 'EN_REVISION' | 'FINALIZADO';
  stockOperationId?: string | null;
  containerIdentifier?: string;
  source?: string;
  operationDate?: string;
  units: Array<{
    code: string;
    originalCode: string;
    decision: IntakeDecision;
    component?: ComponentType | null;
    bloodGroup?: string | null;
    screeningDocumentNumber?: string | null;
    screeningTests?: ScreeningTest[] | null;
  }>;
}

export interface IntakeWorkspace {
  sources: Array<{ id: string; label: string }>;
  storageLocations: Array<{ id: string; label: string }>;
  intakes: IntakeReceipt[];
  drafts: IntakeDraft[];
}
