import { render, screen, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import spanish from '../../../../translations/es.json';
import { ReceiptDetails } from './unit-intake-receipt.component';

const t = (key: string) => spanish.processing[key as keyof typeof spanish.processing] ?? key;

describe('intake receipt detail', () => {
  it('keeps the receipt state next to the container and details the documented blood component', () => {
    render(
      <ReceiptDetails
        receipt={{
          id: 'synthetic-receipt',
          containerIdentifier: 'CONTENEDOR-42',
          state: 'FINALIZADO',
          source: 'Centro de prueba',
          units: [
            {
              code: 'EXT-TEST-42',
              originalCode: 'ORIGEN-42',
              decision: 'ACEPTADA',
              component: 'redCells',
              bloodGroup: 'AB-',
              screeningDocumentNumber: 'DOC-42',
              screeningTests: ['chagas', 'hiv'],
            },
          ],
        }}
        t={t}
      />,
    );

    const identity = screen.getByText('CONTENEDOR-42').parentElement?.parentElement;
    expect(identity).toContainElement(screen.getByText(t('intakeStatus_FINALIZADO')));
    expect(screen.getByText('Centro de prueba')).toBeInTheDocument();
    const unit = within(screen.getByRole('list', { name: t('intakeReceivedUnits') })).getAllByRole('listitem')[0];
    expect(unit.querySelector('svg')).not.toBeNull();
    expect(within(unit).getByText('Glóbulos rojos')).toBeInTheDocument();
    expect(within(unit).getByText('ORIGEN-42')).toBeInTheDocument();
    expect(unit).not.toHaveTextContent('EXT-TEST-42');
    expect(within(unit).getByText(t('intakeStatus_ACEPTADA'))).toBeInTheDocument();
    expect(within(unit).getByText(t('aboGroup')).nextElementSibling).toHaveTextContent('AB');
    expect(within(unit).getByText(t('rhFactor')).nextElementSibling).toHaveTextContent('−');
    expect(within(unit).getByText('DOC-42')).toBeInTheDocument();
    expect(within(unit).getByText(t('screeningTest_hiv'))).toBeInTheDocument();
    expect(within(unit).getByText(t('screeningTest_chagas'))).toBeInTheDocument();
    expect(within(unit).queryByText(t('screeningTest_hbsag'))).not.toBeInTheDocument();
  });

  it('identifies an intake without a container or units as in progress', () => {
    render(<ReceiptDetails receipt={{ id: 'synthetic-receipt', state: 'EN_REVISION', units: [] }} t={t} />);

    const identity = screen.getByText('synthetic-receipt').parentElement?.parentElement;
    expect(identity).toContainElement(screen.getByText('En proceso'));
    expect(screen.getByText('Aún no hay hemocomponentes registrados.')).toBeInTheDocument();
    expect(screen.queryByRole('list', { name: t('intakeReceivedUnits') })).not.toBeInTheDocument();
  });
});
