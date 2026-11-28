import { Tag } from '@carbon/react';
import { Delivery } from '@carbon/react/icons';
import { useId } from 'react';
import { formatListDate } from '../../shared/format-list-date';
import type { ProcessingTranslate } from '../../shared/processing-page.component';
import { componentDefinitions } from '../laboratory/fractionation/fractionation-rules';
import styles from './transfusions.scss';
import type { TransfusionBookEntry, TransfusionReturnView } from './transfusions.types';

const useLabels = { unused: 'txReturnUnused', started: 'txReturnStarted', unknown: 'txReturnUnknown' } as const;

const returnStatus = (record: TransfusionReturnView) =>
  record.disposal
    ? 'txReturnDisposed'
    : record.inspection?.decision === 'approved'
      ? 'txReturnApproved'
      : record.inspection?.decision === 'rejected'
        ? 'txReturnRejected'
        : 'txReturnInspection';

const returnTag = (record: TransfusionReturnView) =>
  record.disposal
    ? 'warm-gray'
    : record.inspection?.decision === 'approved'
      ? 'green'
      : record.inspection?.decision === 'rejected'
        ? 'red'
        : 'warm-gray';

export function TransfusionReturns({
  dispatches,
  records,
  t,
}: {
  dispatches: TransfusionBookEntry[];
  records: TransfusionReturnView[];
  t: ProcessingTranslate;
}) {
  const heading = useId();
  const returned = dispatches.flatMap((dispatch) => {
    const record = records.find((value) => value.dispatchId === dispatch.id);
    return record ? [{ dispatch, record }] : [];
  });
  if (!returned.length) return null;

  return (
    <section className={styles.returnSection} aria-labelledby={heading}>
      <h3 id={heading}>
        <Delivery size={20} aria-hidden="true" /> {t('txReturnHistory')}
      </h3>
      {returned.map(({ dispatch, record }) => {
        const title = componentDefinitions[dispatch.component]?.key ?? 'fractionationComponent';
        return (
          <article key={dispatch.id} className={styles.returnCard}>
            <div className={styles.returnCardHeader}>
              <div>
                <p>{t(title)}</p>
                <h4>{dispatch.unitCode}</h4>
              </div>
              <Tag type={returnTag(record)} size="sm">
                {t(returnStatus(record))}
              </Tag>
            </div>
            <dl className={styles.returnFacts}>
              <div>
                <dt>{t('txNumber')}</dt>
                <dd>{dispatch.orderNumber}</dd>
              </div>
              <div>
                <dt>{t('txSeal')}</dt>
                <dd>{dispatch.seal}</dd>
              </div>
              <div>
                <dt>{t('txDeliveredAt')}</dt>
                <dd>{formatListDate(dispatch.at)}</dd>
              </div>
              <div>
                <dt>{t('txReturnReceivedAt')}</dt>
                <dd>{formatListDate(record.receipt.at)}</dd>
              </div>
              <div>
                <dt>{t('txReturnReturnedBy')}</dt>
                <dd>{record.receipt.returnedBy}</dd>
              </div>
              <div>
                <dt>{t('txReturnReceivedBy')}</dt>
                <dd>{record.receipt.receivedBy}</dd>
              </div>
              <div>
                <dt>{t('txReturnReason')}</dt>
                <dd>{record.receipt.reason}</dd>
              </div>
              <div>
                <dt>{t('txReturnAdministration')}</dt>
                <dd>{t(useLabels[record.receipt.administration])}</dd>
              </div>
              {record.disposal && (
                <>
                  <div>
                    <dt>{t('txReturnDisposalAct')}</dt>
                    <dd>{record.disposal.operationId}</dd>
                  </div>
                  <div>
                    <dt>{t('txReturnDisposedAt')}</dt>
                    <dd>{formatListDate(record.disposal.at)}</dd>
                  </div>
                </>
              )}
              {record.inspection && (
                <>
                  <div>
                    <dt>{t('txReturnInspectedAt')}</dt>
                    <dd>{formatListDate(record.inspection.at)}</dd>
                  </div>
                  <div>
                    <dt>{t('txReturnInspectedBy')}</dt>
                    <dd>{record.inspection.inspectedBy}</dd>
                  </div>
                  {record.inspection.evidence && (
                    <div>
                      <dt>{t('txReturnEvidence')}</dt>
                      <dd>{record.inspection.evidence}</dd>
                    </div>
                  )}
                  {record.inspection.minimumTemperature && record.inspection.maximumTemperature && (
                    <div>
                      <dt>{t('txReturnTemperature')}</dt>
                      <dd>
                        {record.inspection.minimumTemperature}–{record.inspection.maximumTemperature} °C
                      </dd>
                    </div>
                  )}
                  {record.inspection.rejectionReason && (
                    <div>
                      <dt>{t('txReturnRejectionReason')}</dt>
                      <dd>{record.inspection.rejectionReason}</dd>
                    </div>
                  )}
                </>
              )}
            </dl>
          </article>
        );
      })}
    </section>
  );
}
