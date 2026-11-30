/** These names must match privileges created and assigned to roles in OpenMRS. */
export const bloodBankPrivileges = {
  module: 'app:home.bancoSangre',
  homeSelection: 'app:home.bancoSangre.inicio.seleccionExtraccion',
  homeLaboratory: 'app:home.bancoSangre.inicio.laboratorio',
  homeInventory: 'app:home.bancoSangre.inicio.inventario',
  homeSupervisor: 'app:home.bancoSangre.inicio.responsable',
  donors: 'app:home.bancoSangre.donantes',
  applicantSelection: 'app:home.bancoSangre.seleccionPostulante',
  collection: 'app:home.bancoSangre.extraccionAferesis',
  donorReactionAssessment: 'app:home.bancoSangre.donantes.reacciones.evaluar',
  screening: 'app:home.bancoSangre.laboratorio.tamizaje',
  donorFollowUp: 'app:home.bancoSangre.seguimientoDonante',
  recipientFollowUp: 'app:home.bancoSangre.seguimientoReceptor',
  compatibility: 'app:home.bancoSangre.laboratorio.compatibilidad',
  fractionation: 'app:home.bancoSangre.laboratorio.fraccionamiento',
  transfers: 'app:home.bancoSangre.transferencias',
  inventory: 'app:home.bancoSangre.inventario',
  inventoryIntake: 'app:home.bancoSangre.inventario.ingresoUnidades',
  inventoryQualitySeal: 'app:home.bancoSangre.inventario.selloCalidad',
  transfusions: 'app:home.bancoSangre.transfusiones',
  settings: 'app:home.bancoSangre.parametrizacion',
} as const;

export type BloodBankPrivilege = (typeof bloodBankPrivileges)[keyof typeof bloodBankPrivileges];
