import type { ModuleId } from '../types/erp.ts';

export const FR_LABELS = {
  appName: 'Condor Production Manager',
  companySubtitle: 'Condor Electronics · Division Climatisation',
  nav: {
    dashboard: 'Tableau de bord',
    arrivals: 'Arrivage',
    'mes-import': 'Import MES',
    production: 'Réa par jour',
    'by-line': 'Prod Par Ligne',
    kits: 'État de Rest Kit CLIM',
    planning: 'Plan de Production',
    masterdata: 'Modèles & Kits',
    reports: 'Rapports',
    users: 'Utilisateurs',
    audit: 'Historique',
    settings: 'Paramètres',
  } as Record<ModuleId, string>,
  common: {
    loading: 'Chargement des données…',
    save: 'Enregistrer',
    cancel: 'Annuler',
    exportExcel: 'Exporter Excel',
    exportCsv: 'Exporter CSV',
    exportPdf: 'Exporter PDF',
    print: 'Imprimer',
    search: 'Rechercher…',
    noData: 'Aucune donnée enregistrée pour ces critères.',
    unauthorized: 'Vous ne disposez pas de la permission requise pour cette action.',
  },
};
