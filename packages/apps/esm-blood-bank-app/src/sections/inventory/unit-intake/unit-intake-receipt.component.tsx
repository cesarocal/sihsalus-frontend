import { Tag } from '@carbon/react';
import { formatListDate } from '../../../shared/format-list-date';
import type { ProcessingTranslate } from '../../../shared/processing-page.component';
import shared from '../../applicant-selection/selection.scss';
import { componentDefinitions, componentTypes } from '../../laboratory/fractionation/fractionation-rules';
import { ComponentBag } from '../../laboratory/fractionation/fractionation-tree.component';
import { screeningTableTests } from '../../laboratory/screening/screening.types';
import styles from './unit-intake.scss';
import type { IntakeReceipt } from './unit-intake.types';

export function ReceiptDetails({ receipt, t }: { receipt: IntakeReceipt; t: ProcessingTranslate }) {
  const overview = [receipt.source, receipt.operationDate && formatListDate(receipt.operationDate)]
    .filter(Boolean)
    .join(' · ');
  const container = receipt.containerIdentifier?.trim();
  const empty = receipt.units.length === 0;
  const stateKey =
    empty && receipt.state === 'EN_REVISION' ? 'inventoryOperationInProgress' : `intakeStatus_${receipt.state}`;

  return (
    <div className={shared.trip}>
      <div className={styles.receiptIdentity}>
        <p>
          {container && `${t('intakeContainer')}: `}
          <strong>{container || receipt.id}</strong>
        </p>
        <Tag type="blue">{t(stateKey)}</Tag>
      </div>
      {overview && <p>{overview}</p>}
      {empty ? (
        <p className={styles.receiptUnits}>{t('intakeNoRegisteredUnits')}</p>
      ) : (
        <ul className={styles.receiptUnits} aria-label={t('intakeReceivedUnits')}>
          {receipt.units.map((unit) => {
            const component = componentTypes.find((item) => item === unit.component);
            const bloodType = /^(AB|A|B|O)\s*([+−-])$/i.exec(unit.bloodGroup?.trim() ?? '');
            const screeningDocument = unit.screeningDocumentNumber?.trim();
            const tests = screeningTableTests.filter((test) => unit.screeningTests?.includes(test));
            return (
              <li className={styles.receiptUnit} key={unit.code}>
                {component && <ComponentBag component={component} />}
                <div className={styles.receiptUnitDetails}>
                  <div className={styles.receiptIdentity}>
                    <strong>{t(component ? componentDefinitions[component].key : 'fractionationComponent')}</strong>
                    <Tag>{t(`intakeStatus_${unit.decision}`)}</Tag>
                  </div>
                  <p>{unit.originalCode}</p>
                  {bloodType && (
                    <dl className={styles.receiptBloodType}>
                      <div>
                        <dt>{t('aboGroup')}</dt>
                        <dd>{bloodType[1].toUpperCase()}</dd>
                      </div>
                      <div>
                        <dt>{t('rhFactor')}</dt>
                        <dd>{bloodType[2] === '+' ? '+' : '−'}</dd>
                      </div>
                    </dl>
                  )}
                  {(screeningDocument || tests.length > 0) && (
                    <dl className={styles.receiptScreening}>
                      {screeningDocument && (
                        <div>
                          <dt>{t('intakeScreeningDocumentNumber')}</dt>
                          <dd>{screeningDocument}</dd>
                        </div>
                      )}
                      {tests.length > 0 && (
                        <div>
                          <dt>{t('intakeScreeningChecks')}</dt>
                          <dd>
                            <ul>
                              {tests.map((test) => (
                                <li key={test}>{t(`screeningTest_${test}`)}</li>
                              ))}
                            </ul>
                          </dd>
                        </div>
                      )}
                    </dl>
                  )}
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
