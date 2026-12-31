import React, { useState } from 'react';
import { AlertTriangle, Eye, EyeOff, Lock, RotateCcw, X } from 'lucide-react';
import { authFetch } from '../lib/auth.ts';

export type ResetScope = 'planning' | 'production' | 'arrivals' | 'all_operations';

export const RESET_SCOPE_META: Record<
  ResetScope,
  { label: string; description: string; deletedLabel: string; preservedLabel: string }
> = {
  planning: {
    label: 'Planification (Objectifs)',
    description: 'Supprime tous les objectifs journaliers et mensuels saisis dans le module Planning.',
    deletedLabel: 'Objectifs journaliers et mensuels.',
    preservedLabel: 'Production réelle, imports MES, arrivages, stock Kits, modèles, comptes et audit.',
  },
  production: {
    label: 'Production & Imports MES',
    description:
      'Supprime tous les enregistrements de production, imports MES et sorties de stock liées, puis recalcule automatiquement les soldes Kits.',
    deletedLabel: 'Productions réelles, historiques d’imports MES et mouvements de sortie Kit.',
    preservedLabel: 'Arrivages, objectifs Planning, modèles, Kits, comptes utilisateurs et audit.',
  },
  arrivals: {
    label: 'Arrivages & Réceptions Kits',
    description:
      'Supprime tous les arrivages et entrées de stock associées, puis recalcule automatiquement les soldes Kits.',
    deletedLabel: 'Arrivages, lignes de réception et mouvements d’entrée Kit.',
    preservedLabel: 'Production réelle, imports MES, objectifs Planning, modèles, comptes et audit.',
  },
  all_operations: {
    label: 'Toutes les données opérationnelles',
    description:
      'Remet à zéro intégralement la planification, la production, les imports MES, les arrivages et le grand livre de stock Kits.',
    deletedLabel: 'Planning, production, imports MES, arrivages et mouvements de stock Kits.',
    preservedLabel: 'Comptes utilisateurs, rôles, modèles, Kits, lignes de production, paramètres et audit.',
  },
};

const DELETED_KEY_LABELS: Record<string, string> = {
  dailyTargets: 'Objectifs journaliers',
  monthlyTargets: 'Objectifs mensuels',
  productionRecords: 'Enregistrements production',
  mesImportRows: 'Lignes MES brutes',
  mesImports: 'Imports MES',
  shipmentDetails: 'Détails arrivages',
  shipments: 'Arrivages',
  inventoryTransactions: 'Mouvements stock Kits',
};

export function formatResetSummary(deleted: Record<string, number>): string {
  const parts = Object.entries(deleted)
    .filter(([, count]) => count > 0)
    .map(([key, count]) => `${count} ${DELETED_KEY_LABELS[key] ?? key}`);
  return parts.length > 0 ? parts.join(' · ') : '0 enregistrement supprimé (base déjà vide)';
}

interface ResetConfirmModalProps {
  scope: ResetScope;
  onClose: () => void;
  onSuccess: (deleted: Record<string, number>, scope: ResetScope) => void;
}

export const ResetConfirmModal: React.FC<ResetConfirmModalProps> = ({
  scope,
  onClose,
  onSuccess,
}) => {
  const meta = RESET_SCOPE_META[scope];
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    if (!password) {
      setError('Veuillez saisir votre mot de passe pour autoriser cette remise à zéro.');
      return;
    }

    setBusy(true);
    try {
      const res = await authFetch('/api/admin/reset', {
        method: 'POST',
        body: JSON.stringify({ scope, password }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) {
        throw new Error(body.error || 'Échec de la remise à zéro.');
      }
      setPassword('');
      onSuccess(body.deleted ?? {}, scope);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Erreur lors de la remise à zéro.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-slate-950/60 flex items-center justify-center p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="reset-modal-title"
    >
      <form
        onSubmit={handleSubmit}
        className="bg-white rounded-lg border border-red-200 max-w-lg w-full p-6 space-y-4 text-xs shadow-xl"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <div className="p-2 rounded-md bg-red-50 border border-red-200 text-red-700 shrink-0">
              <AlertTriangle className="w-4 h-4" />
            </div>
            <div>
              <h3 id="reset-modal-title" className="text-sm font-semibold text-slate-900">
                Confirmation de Remise à Zéro — {meta.label}
              </h3>
              <p className="text-slate-600 mt-0.5 leading-relaxed">
                Cette action est définitive et sera tracée dans le journal d’audit.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="text-slate-400 hover:text-slate-700"
            aria-label="Fermer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="rounded-md bg-slate-50 border border-slate-200 p-3 space-y-1.5">
          <div>
            <span className="font-semibold text-red-700">Supprimé : </span>
            <span className="text-slate-700">{meta.deletedLabel}</span>
          </div>
          <div>
            <span className="font-semibold text-emerald-700">Préservé : </span>
            <span className="text-slate-700">{meta.preservedLabel}</span>
          </div>
        </div>

        <div>
          <label
            htmlFor="reset-account-password"
            className="flex items-center gap-1.5 font-semibold text-slate-800 mb-1.5"
          >
            <Lock className="w-3.5 h-3.5 text-slate-500" />
            <span>Mot de passe de votre compte connecté (obligatoire) *</span>
          </label>
          <div className="relative">
            <input
              id="reset-account-password"
              type={showPassword ? 'text' : 'password'}
              required
              autoFocus
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Saisissez votre mot de passe pour confirmer"
              className="w-full pl-3 pr-9 py-2 border border-slate-300 rounded-md focus:outline-none focus:ring-2 focus:ring-red-500/30 focus:border-red-500"
            />
            <button
              type="button"
              onClick={() => setShowPassword((v) => !v)}
              className="absolute right-2.5 top-2 text-slate-400 hover:text-slate-700"
              aria-label={showPassword ? 'Masquer le mot de passe' : 'Afficher le mot de passe'}
            >
              {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
            </button>
          </div>
        </div>

        {error && (
          <div role="alert" className="p-2.5 rounded bg-red-50 border border-red-200 text-red-800">
            {error}
          </div>
        )}

        <div className="flex justify-end gap-2 pt-2">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="px-3.5 py-2 border border-slate-200 rounded-md hover:bg-slate-50"
          >
            Annuler
          </button>
          <button
            type="submit"
            disabled={busy || !password}
            className="inline-flex items-center gap-1.5 px-4 py-2 text-white bg-red-600 hover:bg-red-700 rounded-md font-medium disabled:opacity-50"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>{busy ? 'Vérification…' : 'Confirmer la Remise à Zéro'}</span>
          </button>
        </div>
      </form>
    </div>
  );
};
