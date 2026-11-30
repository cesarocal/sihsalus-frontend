import type { InventorySummary } from '../../types/blood-bank.types';
import { isDate } from '../applicant-selection/selection-rules';
import { localDateTime } from '../laboratory/screening/screening-rules';
import { isDisposalCause } from './disposal-causes';
import type { InventoryOperation, InventoryUnit } from './inventory.types';

export const inventoryStatusKey: Record<InventorySummary['status'], string> = {
  Reservada: 'inventoryReserved',
  Cuarentena: 'quarantine',
  'En fraccionamiento': 'fractionationInLab',
  'Sello pendiente': 'inventorySealPending',
  'No apta': 'inventoryUnsuitable',
  'Devuelta · En evaluación': 'inventoryReturnInspection',
  'No apta para reemisión': 'inventoryReturnRejected',
  APTO: 'inventorySuitable',
  'Por transferir': 'inventoryPendingTransfer',
  'En proceso de eliminación': 'inventoryDisposalInProgress',
  'En pruebas de compatibilidad': 'inventoryCompatibilityTesting',
  'Reservados para transfusión': 'inventoryReservedTransfusion',
};

export const intakeOnlyInventoryStatuses: readonly InventorySummary['status'][] = [
  'Cuarentena',
  'APTO',
  'No apta',
  'En pruebas de compatibilidad',
  'Reservados para transfusión',
  'Devuelta · En evaluación',
  'No apta para reemisión',
  'En proceso de eliminación',
];

// Mock states used until the configured stock-state concepts are available.
export const disposalEligibleStatuses: ReadonlySet<InventorySummary['status']> = new Set([
  'Cuarentena',
  'En fraccionamiento',
  'Sello pendiente',
  'APTO',
  'No apta',
  'No apta para reemisión',
  'Por transferir',
  'En pruebas de compatibilidad',
  'Reservados para transfusión',
]);
export function newInventoryOperation(
  kind: InventoryOperation['kind'],
  units: InventorySummary[] = [],
): InventoryOperation {
  const now = localDateTime();
  return {
    id: '',
    revision: 0,
    kind,
    stage: 'draft',
    units: structuredClone(units),
    causes: {},
    date: now.slice(0, 10),
    time: now.slice(11, 16),
    witnesses: '',
    serviceResponsible: '',
    epidemiologyResponsible: '',
    labelsVerified: false,
    integrityVerified: false,
    recordsVerified: false,
    requestedAt: null,
    completedAt: null,
    updatedAt: '',
  };
}
/** Native controls remain native; only the display is formatted. Unknown dates never qualify for a seal. */
export function inventoryExpiry(value: string): string {
  const dayFirst = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(value);
  if (
    !dayFirst &&
    (!/^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d{3})?)?(Z|[+-]\d{2}:\d{2})?)?$/.test(value) ||
      !Number.isFinite(new Date(value).getTime()))
  )
    return '';
  const date = dayFirst ? `${dayFirst[3]}-${dayFirst[2]}-${dayFirst[1]}` : value.slice(0, 10);
  return isDate(date) ? date : '';
}
export function inventoryDisplayDate(value: string): string {
  const date = inventoryExpiry(value);
  return date ? `${date.slice(8, 10)}/${date.slice(5, 7)}/${date.slice(0, 4)}` : '—';
}
export function canSeal(unit: InventoryUnit) {
  return (
    unit.screeningResult === 'nonReactive' &&
    unit.status === 'Sello pendiente' &&
    !unit.sealId &&
    unit.qualityIssues.length === 0
  );
}
export function qualitySealCode(operation: InventoryOperation, unitId: string) {
  return operation.sealLabels?.[unitId]?.code ?? `${operation.id}/${unitId}`;
}
export function inventoryUnitSealCode(unit: InventoryUnit) {
  return unit.sealCode ?? (unit.sealId ? `${unit.sealId}/${unit.id}` : '');
}
export function canReprintSeal(operation: InventoryOperation, unit: InventoryUnit) {
  return (
    operation.kind === 'qualitySeal' &&
    (operation.stage === 'printRequested' || operation.stage === 'completed') &&
    unit.sealId === operation.id &&
    unit.status === (operation.stage === 'completed' ? 'APTO' : 'Sello pendiente') &&
    !unit.qualityIssues.length
  );
}
export function validateInventoryOperation(operation: InventoryOperation, selectionOnly = false): string[] {
  const errors: string[] = [];
  if (!operation.units.length || new Set(operation.units.map((unit) => unit.id)).size !== operation.units.length)
    errors.push('inventorySelectionRequired');
  if (selectionOnly) return errors;
  if (
    !isDate(operation.date) ||
    operation.date > localDateTime().slice(0, 10) ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(operation.time) ||
    `${operation.date}T${operation.time}` > localDateTime()
  )
    errors.push('inventoryDateRequired');
  if (operation.kind === 'qualitySeal') {
    if (!operation.serviceResponsible.trim()) errors.push('inventoryResponsibleRequired');
    if (!operation.labelsVerified || !operation.integrityVerified || !operation.recordsVerified)
      errors.push('inventoryChecksRequired');
  } else {
    if (!operation.serviceResponsible.trim() || !operation.epidemiologyResponsible.trim())
      errors.push('inventoryDisposalSignatoriesUnavailable');
    if (!operation.witnesses.trim()) errors.push('inventoryOperatorUnavailable');
    if (operation.units.some((unit) => !isDisposalCause(operation.causes[unit.id])))
      errors.push('inventoryCausesRequired');
  }
  return errors;
}
