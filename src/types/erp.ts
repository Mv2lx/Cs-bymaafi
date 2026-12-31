export type ModuleId =
  | 'dashboard'
  | 'arrivals'
  | 'mes-import'
  | 'production'
  | 'by-line'
  | 'kits'
  | 'planning'
  | 'masterdata'
  | 'reports'
  | 'users'
  | 'audit'
  | 'settings';

export interface AuthUser {
  id: number;
  uid: string;
  matricule: string;
  email: string | null;
  username: string;
  fullName: string;
  roleId: number;
  roleCode: string;
  roleName: string;
  isActive: boolean;
  mustChangePassword?: boolean;
  permissions: string[];
}

export interface Brand {
  id: number;
  code: string;
  name: string;
  description: string;
  isActive: boolean;
}

export interface ProductionLine {
  id: number;
  code: string;
  name: string;
  description: string;
  isActive: boolean;
}

export interface LineAlias {
  id: number;
  rawCode: string;
  productionLineId: number;
}

export interface KitItem {
  id: number;
  kitName: string;
  modelId: number | null;
  brandId: number | null;
  capacity: string;
  modelType: string;
  variant: 'INDOOR' | 'OUTDOOR' | string;
  minStockThreshold: number;
  status: string;
}

export interface MesMapping {
  id: number;
  rawMesCode: string;
  modelId: number | null;
  kitId: number | null;
  brandId: number | null;
  capacity: string;
  modelType: string;
  variant: string;
  isMapped: boolean;
  notes: string;
}

export interface KitSummary {
  kitId: number;
  kitName: string;
  brandId: number | null;
  brandName: string;
  capacity: string;
  modelType: string;
  variant: string;
  minStockThreshold: number;
  status: string;
  totalArrivage: number;
  totalProduction: number;
  restKit: number;
  stockState: 'NORMAL' | 'BAS' | 'NEGATIF';
  mappedMesCodes: string[];
}
