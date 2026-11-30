import { render, screen, waitFor } from '@testing-library/react';
import type { ReactNode } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

import { bloodBankPrivileges } from './access/blood-bank-privileges';
import type { BloodBankApi } from './api/blood-bank.api';
import { mockBloodBankApi } from '../test/doubles/api/mock-blood-bank.api';
import { BloodBankApp } from './blood-bank-app.component';

const allowedPrivileges = vi.hoisted(() => new Set<string>());

vi.mock('@sihsalus/esm-rbac', () => ({
  RequirePrivilege: ({
    privilege,
    children,
    hideUnauthorized,
    fallback,
  }: {
    privilege: string;
    children: ReactNode;
    hideUnauthorized?: boolean;
    fallback?: ReactNode;
  }) => (allowedPrivileges.has(privilege) ? children : hideUnauthorized ? null : (fallback ?? <div>Sin acceso</div>)),
}));

describe('BloodBankApp', () => {
  beforeEach(() => allowedPrivileges.clear());

  it('muestra el inicio integrado con datos sintéticos', async () => {
    allowedPrivileges.add(bloodBankPrivileges.homeInventory);
    allowedPrivileges.add(bloodBankPrivileges.inventory);
    render(<BloodBankApp api={mockBloodBankApi} />);

    expect(await screen.findByRole('heading', { name: 'Inicio' })).toBeInTheDocument();
    expect(screen.getByRole('region', { name: 'Resumen operativo' })).toBeInTheDocument();
  });

  it('permite abrir una sección mediante ruta interna', async () => {
    allowedPrivileges.add(bloodBankPrivileges.compatibility);
    render(<BloodBankApp api={mockBloodBankApi} initialPath="/laboratory/compatibility" />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Compatibilidad' })).toBeInTheDocument();
  });

  it('muestra un error seguro cuando la API falla', async () => {
    allowedPrivileges.add(bloodBankPrivileges.homeInventory);
    allowedPrivileges.add(bloodBankPrivileges.inventory);
    const failingApi: BloodBankApi = {
      ...mockBloodBankApi,
      inventory: { ...mockBloodBankApi.inventory, list: () => Promise.reject(new Error('technical backend detail')) },
      selection: mockBloodBankApi.selection,
      collection: mockBloodBankApi.collection,
      screening: mockBloodBankApi.screening,
      getDashboard: () => Promise.reject(new Error('technical backend detail')),
      getDonors: () => Promise.resolve([]),
      getInventory: () => Promise.resolve([]),
    };

    render(<BloodBankApp api={failingApi} />);

    expect(await screen.findByText('No se pudieron consultar estos pendientes.')).toBeInTheDocument();
    expect(screen.queryByText('technical backend detail')).not.toBeInTheDocument();
  });

  it('bloquea la URL directa cuando falta el privilegio de la sección', () => {
    allowedPrivileges.add(bloodBankPrivileges.module);
    render(<BloodBankApp api={mockBloodBankApi} initialPath="/inventory" />);

    expect(screen.getByText('Sin acceso')).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Inventario' })).not.toBeInTheDocument();
  });

  it('does not read inventory operations when its section privilege is denied', () => {
    allowedPrivileges.add(bloodBankPrivileges.module);
    const list = vi.fn(mockBloodBankApi.inventory.list);
    render(
      <BloodBankApp
        api={{
          ...mockBloodBankApi,
          inventory: { ...mockBloodBankApi.inventory, list },
        }}
        initialPath="/inventory"
      />,
    );
    expect(list).not.toHaveBeenCalled();
    expect(screen.queryByRole('button', { name: 'Sello de calidad' })).not.toBeInTheDocument();
  });

  it('protects transfer reads by the existing section privilege', async () => {
    const list = vi.fn(mockBloodBankApi.transfers.list);
    const api = { ...mockBloodBankApi, transfers: { ...mockBloodBankApi.transfers, list } };
    const denied = render(<BloodBankApp api={api} initialPath="/transfers" />);
    expect(list).not.toHaveBeenCalled();
    expect(screen.getByText('Sin acceso')).toBeInTheDocument();
    denied.unmount();
    allowedPrivileges.add(bloodBankPrivileges.transfers);
    render(<BloodBankApp api={api} initialPath="/transfers" />);
    expect(await screen.findByRole('button', { name: 'Registrar solicitud' })).toBeEnabled();
    expect(list).toHaveBeenCalledOnce();
  });

  it('permite solo la subsección autorizada de laboratorio', async () => {
    allowedPrivileges.add(bloodBankPrivileges.module);
    allowedPrivileges.add(bloodBankPrivileges.compatibility);
    render(<BloodBankApp api={mockBloodBankApi} initialPath="/laboratory/compatibility" />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Compatibilidad' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { level: 1, name: 'Tamizaje de donantes' })).not.toBeInTheDocument();
  });
  it.each([
    ['/transfusions', bloodBankPrivileges.transfusions, 'Historial de solicitudes'],
    ['/laboratory/compatibility', bloodBankPrivileges.compatibility, 'Historial de compatibilidad'],
  ])('protects %s reads and allows its existing section privilege', async (path, privilege, action) => {
    const list = vi.fn(mockBloodBankApi.transfusions.list);
    const api = { ...mockBloodBankApi, transfusions: { ...mockBloodBankApi.transfusions, list } };
    const denied = render(<BloodBankApp api={api} initialPath={path} />);
    expect(list).not.toHaveBeenCalled();
    expect(screen.getByText('Sin acceso')).toBeInTheDocument();
    denied.unmount();
    allowedPrivileges.add(privilege);
    render(<BloodBankApp api={api} initialPath={path} />);
    expect(await screen.findByRole('button', { name: action })).toBeEnabled();
    expect(list).toHaveBeenCalledOnce();
  });

  it('separa el seguimiento del donante y el del receptor', async () => {
    allowedPrivileges.add(bloodBankPrivileges.module);
    allowedPrivileges.add(bloodBankPrivileges.recipientFollowUp);
    render(<BloodBankApp api={mockBloodBankApi} initialPath="/follow-up/recipient" />);

    expect(await screen.findByRole('heading', { level: 1, name: 'Seguimiento al receptor' })).toBeInTheDocument();
  });

  it('bloquea selección del postulante por URL si falta su privilegio', () => {
    allowedPrivileges.add(bloodBankPrivileges.module);
    render(<BloodBankApp api={mockBloodBankApi} initialPath="/applicant-selection" />);
    expect(screen.getByText('Sin acceso')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Nueva Postulación' })).not.toBeInTheDocument();
  });

  it.each(['/donors', '/donors/DON-0001'])('blocks donor data reads at %s without the donor privilege', (path) => {
    const api: BloodBankApi = {
      ...mockBloodBankApi,
      getDonors: vi.fn(),
      getDonorDetail: vi.fn(),
      getDonorRegistry: vi.fn(),
    };
    render(<BloodBankApp api={api} initialPath={path} />);
    expect(screen.getByText('Sin acceso')).toBeInTheDocument();
    expect(api.getDonors).not.toHaveBeenCalled();
    expect(api.getDonorDetail).not.toHaveBeenCalled();
    expect(api.getDonorRegistry).not.toHaveBeenCalled();
  });

  it('permite selección con el privilegio específico', async () => {
    allowedPrivileges.add(bloodBankPrivileges.applicantSelection);
    render(<BloodBankApp api={mockBloodBankApi} initialPath="/applicant-selection" />);
    await waitFor(() => expect(screen.getByRole('button', { name: 'Nueva Postulación' })).toBeEnabled());
  });

  it.each([
    ['/collection', bloodBankPrivileges.collection, 'Extraer sangre'],
    ['/laboratory/screening', bloodBankPrivileges.screening, 'Registrar tamizaje'],
    ['/laboratory/fractionation', bloodBankPrivileges.fractionation, 'Fraccionar'],
  ])('permite la nueva pantalla %s solo con su privilegio', async (path, privilege, action) => {
    allowedPrivileges.add(privilege);
    render(<BloodBankApp api={mockBloodBankApi} initialPath={path} />);
    expect(await screen.findByRole('button', { name: action })).toBeInTheDocument();
  });

  it.each([
    '/collection',
    '/laboratory/screening',
    '/laboratory/fractionation',
  ])('bloquea la URL %s sin consultar sus datos', (path) => {
    const api: BloodBankApi = {
      ...mockBloodBankApi,
      collection: { ...mockBloodBankApi.collection, listCollections: vi.fn() },
      fractionation: { ...mockBloodBankApi.fractionation, list: vi.fn() },
      screening: {
        ...mockBloodBankApi.screening,
        listScreenings: vi.fn(),
        listApheresisCandidates: vi.fn(),
        getApheresisDraft: vi.fn(),
      },
    };
    render(<BloodBankApp api={api} initialPath={path} />);
    expect(screen.getByText('Sin acceso')).toBeInTheDocument();
    expect(api.collection.listCollections).not.toHaveBeenCalled();
    expect(api.fractionation.list).not.toHaveBeenCalled();
    expect(api.screening.listScreenings).not.toHaveBeenCalled();
    expect(api.screening.listApheresisCandidates).not.toHaveBeenCalled();
    expect(api.screening.getApheresisDraft).not.toHaveBeenCalled();
  });
});


describe('follow-up section access', () => {
  beforeEach(() => allowedPrivileges.clear());
  it.each([
    ['/follow-up/donor', bloodBankPrivileges.donorFollowUp, 'Seguimiento al donante'],
    ['/follow-up/recipient', bloodBankPrivileges.recipientFollowUp, 'Seguimiento al receptor'],
  ])('keeps %s inaccessible without its specific privilege', async (path, privilege, title) => {
    const list = vi.fn(mockBloodBankApi.followUp.list);
    const api = { ...mockBloodBankApi, followUp: { ...mockBloodBankApi.followUp, list } };
    const view = render(<BloodBankApp api={api} initialPath={path} />);
    expect(screen.getByText('Sin acceso')).toBeInTheDocument();
    expect(list).not.toHaveBeenCalled();
    view.unmount();
    allowedPrivileges.add(privilege);
    render(<BloodBankApp api={api} initialPath={path} />);
    expect(await screen.findByRole('heading', { name: title, level: 1 })).toBeInTheDocument();
    await waitFor(() => expect(list).toHaveBeenCalled());
  });
});
