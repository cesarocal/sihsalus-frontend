import {
  Button,
  Checkbox,
  Select,
  SelectItem,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TextArea,
  TextInput,
} from '@carbon/react';
import { TrashCan } from '@carbon/react/icons';
import type { ProcessingTranslate } from '../../../shared/processing-page.component';
import shared from '../../applicant-selection/selection.scss';
import { componentDefinitions, componentTypes } from '../../laboratory/fractionation/fractionation-rules';
import { ComponentBag } from '../../laboratory/fractionation/fractionation-tree.component';
import {
  screeningBloodGroups,
  screeningRhFactors,
  screeningTableTests,
} from '../../laboratory/screening/screening.types';
import styles from './unit-intake.scss';
import {
  intakeChecks,
  intakeRequiresReason,
  type IntakeReceptionHeader,
  type IntakeWorkspace,
  type UnitDraft,
} from './unit-intake.types';

export const newIntakeUnit = (): UnitDraft => ({
  key: crypto.randomUUID(),
  originalCode: '',
  component: '',
  aboGroup: '',
  rhFactor: '',
  decision: 'OBSERVADA',
});

const receptionTextFields = [
  ['containerIdentifier', 'intakeContainer', 100],
  ['deliveredByName', 'intakeDeliveredBy', 255],
  ['deliveredByDocument', 'intakeDelivererDocument', 50],
] as const;

const bloodGroupOptions = {
  aboGroup: screeningBloodGroups,
  rhFactor: screeningRhFactors,
} as const;

function OptionalCheck({
  id,
  label,
  value,
  onChange,
  t,
}: {
  id: string;
  label: string;
  value?: boolean;
  onChange: (value: boolean | undefined) => void;
  t: ProcessingTranslate;
}) {
  return (
    <Select
      id={id}
      labelText={label}
      value={value === undefined ? '' : String(value)}
      onChange={({ target }) => onChange(target.value === '' ? undefined : target.value === 'true')}
    >
      <SelectItem value="" text={t('intakeNotVerified')} />
      <SelectItem value="true" text={t('yes')} />
      <SelectItem value="false" text={t('no')} />
    </Select>
  );
}

export function ReceptionFields({
  header,
  sources,
  onChange,
  t,
}: {
  header: IntakeReceptionHeader;
  sources: IntakeWorkspace['sources'];
  onChange: (patch: Partial<IntakeReceptionHeader>) => void;
  t: ProcessingTranslate;
}) {
  return (
    <div className={shared.fields}>
      <Select
        id="intake-source"
        labelText={t('intakeSourceCenter')}
        value={header.sourceId}
        required
        onChange={({ target }) => onChange({ sourceId: target.value })}
      >
        <SelectItem value="" text={t('intakeChoose')} />
        {sources.map(({ id, label }) => (
          <SelectItem value={id} text={label} key={id} />
        ))}
      </Select>
      {receptionTextFields.map(([name, label, maxLength]) => (
        <TextInput
          id={`intake-${name}`}
          labelText={t(label)}
          value={header[name] ?? ''}
          maxLength={maxLength}
          onChange={({ target }) => onChange({ [name]: target.value })}
          key={name}
        />
      ))}
      <TextInput
        id="intake-temperature"
        type="number"
        labelText={t('intakeTemperature')}
        value={header.receptionTemperatureC ?? ''}
        min={-999.99}
        max={999.99}
        step={0.01}
        required={!!header.measuredAt}
        onChange={({ target }) =>
          onChange({
            receptionTemperatureC: target.value === '' ? undefined : target.valueAsNumber,
          })
        }
      />
      <TextInput
        id="intake-measured-at"
        type="datetime-local"
        labelText={t('intakeMeasuredAt')}
        value={header.measuredAt ?? ''}
        required={header.receptionTemperatureC !== undefined}
        onChange={({ target }) => onChange({ measuredAt: target.value })}
      />
      <OptionalCheck
        id="intake-cold-chain-verified"
        label={t('intakeColdChainVerified')}
        value={header.coldChainDocumentationVerified}
        onChange={(value) => onChange({ coldChainDocumentationVerified: value })}
        t={t}
      />
      <div className={shared.fullWidth}>
        <TextArea
          id="intake-reception-notes"
          labelText={t('observations')}
          value={header.notes ?? ''}
          rows={2}
          maxLength={1000}
          onChange={({ target }) => onChange({ notes: target.value })}
        />
      </div>
    </div>
  );
}

const unitTextFields = [
  ['sealCode', 'intakeSeal', 'text', 50],
  ['extractionDate', 'intakeExtractionDate', 'date', undefined],
  ['expiresAt', 'inventoryExpiration', 'datetime-local', undefined],
] as const;

export function IntakeUnitFields({
  unit,
  index,
  storageLocations,
  identityLocked = false,
  onChange,
  onRemove,
  t,
}: {
  unit: UnitDraft;
  index: number;
  storageLocations: IntakeWorkspace['storageLocations'];
  identityLocked?: boolean;
  onChange: (patch: Partial<UnitDraft>) => void;
  onRemove?: () => void;
  t: ProcessingTranslate;
}) {
  return (
    <section className={shared.trip} aria-labelledby={`${unit.key}-heading`}>
      <div className={shared.tripHeading}>
        <h4 id={`${unit.key}-heading`}>{t('intakeUnitNumber', { number: String(index + 1) })}</h4>
        {onRemove && (
          <Button kind="danger--ghost" size="sm" renderIcon={TrashCan} onClick={onRemove}>
            {t('intakeRemoveUnit')}
          </Button>
        )}
      </div>
      <div className={styles.componentSelect}>
        <Select
          id={`${unit.key}-component`}
          labelText={t('fractionationComponent')}
          required
          disabled={identityLocked}
          value={unit.component}
          onChange={({ target }) =>
            onChange({
              component: componentTypes.find((component) => component === target.value) ?? '',
            })
          }
        >
          <SelectItem value="" text={t('intakeChoose')} />
          {componentTypes.map((component) => (
            <SelectItem key={component} value={component} text={t(componentDefinitions[component].key)} />
          ))}
        </Select>
      </div>
      {unit.component && (
        <>
          <div className={styles.componentPreview} data-intake-component-preview>
            <ComponentBag component={unit.component} />
            <strong>{t(componentDefinitions[unit.component].key)}</strong>
          </div>
          <SelectedIntakeUnitFields
            unit={unit}
            storageLocations={storageLocations}
            identityLocked={identityLocked}
            onChange={onChange}
            t={t}
          />
        </>
      )}
    </section>
  );
}

function SelectedIntakeUnitFields({
  unit,
  storageLocations,
  identityLocked,
  onChange,
  t,
}: {
  unit: UnitDraft;
  storageLocations: IntakeWorkspace['storageLocations'];
  identityLocked: boolean;
  onChange: (patch: Partial<UnitDraft>) => void;
  t: ProcessingTranslate;
}) {
  const accepted = unit.decision === 'ACEPTADA';
  return (
    <div className={shared.fields}>
      {(['aboGroup', 'rhFactor'] as const).map((field) => (
        <Select
          key={field}
          id={`${unit.key}-${field}`}
          labelText={t(field)}
          required
          disabled={identityLocked}
          value={unit[field]}
          onChange={({ target }) => onChange({ [field]: target.value })}
        >
          <SelectItem value="" text={t('intakeChoose')} />
          {bloodGroupOptions[field].map((value) => (
            <SelectItem key={value} value={value} text={value} />
          ))}
        </Select>
      ))}
      <TextInput
        id={`${unit.key}-original-code`}
        labelText={t('intakeOriginCode')}
        maxLength={50}
        required
        readOnly={identityLocked}
        value={unit.originalCode}
        onChange={({ target }) => onChange({ originalCode: target.value })}
      />
      {unitTextFields.map(([name, label, type, maxLength]) => (
        <TextInput
          id={`${unit.key}-${name}`}
          labelText={t(label)}
          type={type}
          value={unit[name] ?? ''}
          maxLength={maxLength}
          required={
            (name === 'sealCode' && (unit.sealVerified === true || accepted)) || (name === 'expiresAt' && accepted)
          }
          onChange={({ target }) => onChange({ [name]: target.value })}
          key={name}
        />
      ))}
      <TextInput
        id={`${unit.key}-volume`}
        labelText={t('intakeVolume')}
        type="number"
        min={0.01}
        max={999999.99}
        step={0.01}
        value={unit.volumeMl ?? ''}
        onChange={({ target }) =>
          onChange({
            volumeMl: target.value === '' ? undefined : target.valueAsNumber,
          })
        }
      />
      {intakeChecks.map((check) => (
        <OptionalCheck
          id={`${unit.key}-${check}`}
          key={check}
          label={t(`intakeCheck_${check}`)}
          value={unit[check]}
          onChange={(value) => onChange({ [check]: value })}
          t={t}
        />
      ))}
      <div className={`${shared.fullWidth} ${styles.screeningEvidence}`}>
        <TextInput
          id={`${unit.key}-screening-document`}
          labelText={t('intakeScreeningDocumentNumber')}
          maxLength={100}
          value={unit.screeningDocumentNumber ?? ''}
          onChange={({ target }) => onChange({ screeningDocumentNumber: target.value || undefined })}
        />
        <Table size="sm" aria-label={t('intakeScreeningChecks')}>
          <TableHead>
            <TableRow>
              <TableHeader scope="col">{t('intakeScreeningTest')}</TableHeader>
              <TableHeader scope="col">{t('intakeScreeningVerified')}</TableHeader>
            </TableRow>
          </TableHead>
          <TableBody>
            {screeningTableTests.map((test) => {
              const label = t(`screeningTest_${test}`);
              return (
                <TableRow key={test}>
                  <th scope="row">{label}</th>
                  <TableCell>
                    <Checkbox
                      id={`${unit.key}-screening-${test}`}
                      labelText={label}
                      hideLabel
                      checked={unit.screeningTests?.includes(test) ?? false}
                      onChange={(_event, { checked }) =>
                        onChange({
                          screeningTests: screeningTableTests.filter((candidate) =>
                            candidate === test ? checked : unit.screeningTests?.includes(candidate),
                          ),
                        })
                      }
                    />
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>
      </div>
      {accepted && (
        <>
          <Select
            id={`${unit.key}-storage-location`}
            labelText={t('intakeStorageLocation')}
            value={unit.storageLocationId ?? storageLocations[0]?.id ?? ''}
            onChange={({ target }) => onChange({ storageLocationId: target.value })}
            required
          >
            <SelectItem value="" text={t('intakeChoose')} />
            {storageLocations.map(({ id, label }) => (
              <SelectItem key={id} value={id} text={label} />
            ))}
          </Select>
          <TextInput
            id={`${unit.key}-storage-temperature`}
            labelText={t('intakeStorageTemperature')}
            type="number"
            min={-999.99}
            max={999.99}
            step={0.01}
            required
            value={unit.storageTemperatureC ?? ''}
            onChange={({ target }) =>
              onChange({
                storageTemperatureC: target.value === '' ? undefined : target.valueAsNumber,
              })
            }
          />
          <TextInput
            id={`${unit.key}-stored-at`}
            labelText={t('intakeStoredAt')}
            type="datetime-local"
            required
            value={unit.storedAt ?? ''}
            onChange={({ target }) => onChange({ storedAt: target.value })}
          />
        </>
      )}
      <div className={shared.fullWidth}>
        <TextArea
          id={`${unit.key}-notes`}
          labelText={t('observations')}
          value={unit.notes ?? ''}
          rows={2}
          maxLength={1000}
          onChange={({ target }) => onChange({ notes: target.value })}
        />
      </div>
      <TextInput
        id={`${unit.key}-decision`}
        labelText={t('intakeDecision')}
        value={t(`intakeStatus_${unit.decision}`)}
        readOnly
      />
      {intakeRequiresReason(unit.decision) && (
        <div className={shared.fullWidth}>
          <TextArea
            id={`${unit.key}-nonconformity`}
            labelText={t('intakeNonconformity')}
            required
            value={unit.nonconformityReason ?? ''}
            rows={2}
            maxLength={1000}
            onChange={({ target }) => onChange({ nonconformityReason: target.value })}
          />
        </div>
      )}
    </div>
  );
}
