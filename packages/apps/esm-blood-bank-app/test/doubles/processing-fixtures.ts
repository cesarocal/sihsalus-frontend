import { calculateReturnDate, today } from '../../src/sections/applicant-selection/selection-rules';
import type { SelectionApplication } from '../../src/sections/applicant-selection/selection.types';
import { fullName } from '../../src/sections/collection/collection-rules';
import type { CollectionRecord } from '../../src/sections/collection/collection.types';
import { localDateTime } from '../../src/sections/laboratory/screening/screening-rules';
import {
  screeningTests,
  type ApheresisCandidate,
  type ScreeningRecord,
} from '../../src/sections/laboratory/screening/screening.types';

import type { TransfusionOrder, TransfusionRequest } from '../../src/sections/transfusions/transfusions.types';

const collectionSampleDefaults = {
  sampleType: 'Sangre',
  sampleContainer: 'Tubo',
};

export function newCollection(application: SelectionApplication): CollectionRecord {
  const date = today();
  return {
    id: `mock-collection-${application.id}`,
    revision: 0,
    application: structuredClone(application),
    unitCode: `BB-${application.number}`,
    sampleCode: `M-${application.number}`,
    completedSteps: [],
    status: 'pending',
    unitStatus: 'prepared',
    label: {
      component: '',
      anticoagulant: '',
      preservative: '',
      sedimentingAgent: '',
      service: '',
      collectedBy: '',
      leukocytesReduced: false,
      recipientName: application.admission.beneficiaryName,
      recipientDocument: application.admission.beneficiaryDocument,
      recipientService: '',
      recipientHistory: '',
      ...collectionSampleDefaults,
    },
    extractedVolume: '',
    registry: {
      date,
      bagLot: '',
      complications: '',
      extractionStatus: '',
      attendedBy: '',
    },
    certificate: {
      resultsAvailableOn: calculateReturnDate(date, '10', 'days') ?? '',
      emailConsent: '',
      email: application.personal.email,
    },
    updatedAt: '',
  };
}

export function newScreening(collection: CollectionRecord): ScreeningRecord {
  return newScreeningSample({
    id: `mock-screening-${collection.id}`,
    collectionId: collection.id,
    origin: { type: 'postExtraction', collectionId: collection.id },
    unitCode: collection.unitCode,
    sampleCode: collection.sampleCode,
    applicationNumber: collection.application.number,
    applicantName: fullName(collection.application),
    documentNumber: collection.application.admission.documentNumber,
    sampleType: collection.label.sampleType.trim() || collectionSampleDefaults.sampleType,
    sampleContainer: collection.label.sampleContainer.trim() || collectionSampleDefaults.sampleContainer,
  });
}
/** Common empty panel; provenance and identity must be supplied by the source adapter. */
export function newScreeningSample(
  identity: Pick<
    ScreeningRecord,
    | 'id'
    | 'origin'
    | 'collectionId'
    | 'unitCode'
    | 'sampleCode'
    | 'applicationNumber'
    | 'applicantName'
    | 'documentNumber'
    | 'sampleType'
    | 'sampleContainer'
  >,
): ScreeningRecord {
  return {
    ...identity,
    revision: 0,
    collectedOn: localDateTime(),
    receivedOn: '',
    receivedBy: '',
    identityVerified: false,
    performedOn: '',
    performedBy: '',
    tests: Object.fromEntries(screeningTests.map((test) => [test, { result: '' }])) as ScreeningRecord['tests'],
    validatedBy: '',
    validatedAt: null,
    result: '',
    completedSteps: [],
    status: 'pending',
  };
}

export function newApheresisScreening(candidate: ApheresisCandidate): ScreeningRecord {
  return newScreeningSample({
    id: `mock-apheresis-${candidate.applicationId}`,
    origin: { type: 'apheresis', applicationId: candidate.applicationId },
    collectionId: '',
    unitCode: '',
    sampleCode: `M-AF-${candidate.applicationNumber}`,
    applicationNumber: candidate.applicationNumber,
    applicantName: candidate.applicantName,
    documentNumber: candidate.documentNumber,
    sampleType: 'Sangre (DEMO)',
    sampleContainer: 'Tubo (DEMO)',
  });
}

export function initialTransfusionRequest(order: TransfusionOrder, id = order.id): TransfusionRequest {
  return {
    id,
    order,
    revision: 1,
    status: 'pending',
    requesterStatus: 'PENDIENTE',
    receivedAt: null,
    sample: null,
    assignments: [],
    rounds: [],
    events: [],
    deliveredAt: null,
    draft: {
      reviewer: '',
      reviewVerified: false,
      consentVerified: false,
      selectedUnitIds: [],
      selectionVerified: false,
      sample: {
        code: `M-REC-${order.number}`,
        historyNumber: order.historyNumber,
        collectedAt: '',
        collectedBy: '',
      },
      collectorName: '',
      collectorDocument: '',
      deliveredBy: '',
      releaseVerified: false,
    },
  };
}
