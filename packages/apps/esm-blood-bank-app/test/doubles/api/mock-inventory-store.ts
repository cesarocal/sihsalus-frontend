import type { InventoryStore } from '../../../src/sections/inventory/inventory.types';
import { consolidatedScreening } from '../../../src/sections/laboratory/screening/screening-repeat-rules';
import { globalScreeningResult } from '../../../src/sections/laboratory/screening/screening-rules';
import type { ProcessingState } from './mock-processing-store';
import { transferUnitState } from './mock-transfers-store';
import { transfusionUnitState } from './mock-transfusions-store';

/** Same atomic session-storage document as extraction, screening and fractionation. */
export function inventoryStore(state: ProcessingState): InventoryStore {
  const store = structuredClone(state.inventory ?? { operations: [] });
  if (
    !Array.isArray(store.operations) ||
    new Set(store.operations.map((op) => op.id)).size !== store.operations.length ||
    store.operations.some(
      (op) =>
        !op.id ||
        !['qualitySeal', 'disposal'].includes(op.kind) ||
        !['draft', 'ready', 'printRequested', 'completed'].includes(op.stage) ||
        !Number.isInteger(op.revision) ||
        op.revision < 1 ||
        !Array.isArray(op.units) ||
        (!op.units.length && (op.kind !== 'disposal' || op.stage !== 'draft' || op.disposalStep !== undefined)) ||
        new Set(op.units.map((unit) => unit.id)).size !== op.units.length ||
        (op.kind === 'disposal' && !['draft', 'completed'].includes(op.stage)) ||
        (op.disposalStep !== undefined &&
          (op.kind !== 'disposal' || !['causes', 'review'].includes(op.disposalStep))) ||
        (op.stage === 'completed' &&
          (!op.completedAt || op.outcome !== (op.kind === 'qualitySeal' ? 'APTO' : 'ELIMINADAS'))) ||
        (op.stage === 'printRequested' && !op.requestedAt),
    )
  )
    throw new Error('INVALID_INVENTORY_STORAGE');
  const sealed = store.operations
    .filter((op) => op.kind === 'qualitySeal' && op.stage !== 'draft')
    .flatMap((op) => op.units.map((unit) => unit.id));
  const disposed = store.operations
    .filter((op) => op.kind === 'disposal' && op.stage === 'completed')
    .flatMap((op) => op.units.map((unit) => unit.id));
  const disposalUnits = [...disposed, ...activeDisposalUnits(store).keys()];
  if (
    new Set(sealed).size !== sealed.length ||
    new Set(disposed).size !== disposed.length ||
    new Set(disposalUnits).size !== disposalUnits.length
  )
    throw new Error('INVALID_INVENTORY_STORAGE');
  return store;
}

export function activeDisposalUnits(store: InventoryStore) {
  const units = new Map<string, string>();
  for (const op of store.operations) {
    if (op.kind !== 'disposal' || op.stage !== 'draft' || !op.disposalStep) continue;
    for (const { id } of op.units) {
      if (units.has(id)) throw new Error('INVALID_INVENTORY_STORAGE');
      units.set(id, op.id);
    }
  }
  return units;
}

export function inventoryBlocksFractionationCompletion(state: ProcessingState, code: string): boolean {
  return inventoryStore(state).operations.some(
    (op) =>
      op.kind === 'disposal' &&
      (op.stage === 'completed' || !!op.disposalStep) &&
      op.units.some((unit) => unit.id === code),
  );
}
export function inventoryBlocksFractionation(state: ProcessingState, code: string): boolean {
  return (
    !!transferUnitState(state, code) ||
    !!transfusionUnitState(state, code) ||
    inventoryStore(state).operations.some(
      (op) =>
        op.units.some((unit) => unit.id === code) &&
        (op.kind === 'qualitySeal'
          ? ['ready', 'printRequested'].includes(op.stage)
          : op.stage === 'completed' || !!op.disposalStep),
    )
  );
}

export function screeningBlocksFractionation(state: ProcessingState, originalCode: string) {
  const collection = state.collections.find((item) => item.unitCode === originalCode);
  if (!collection) return false;
  return state.screenings.some((panel) => {
    if (
      panel.status !== 'validated' ||
      panel.collectionId !== collection.id ||
      panel.unitCode !== originalCode ||
      (panel.origin && (panel.origin.type !== 'postExtraction' || panel.origin.collectionId !== collection.id))
    )
      return false;
    const current = consolidatedScreening(panel);
    return (
      globalScreeningResult(current) === 'reactive' ||
      (current.additionalTest?.result === 'reactive' && !current.additionalTest.cmvIgGConceptUuid)
    );
  });
}
