import React, { useCallback, useEffect, useState } from 'react';
import { KeyRound, Pencil, Plus, Shield, Trash2, X } from 'lucide-react';
import { authFetch } from '../lib/auth.ts';
import type { AuthUser } from '../types/erp.ts';

interface UserRow {
  id: number;
  matricule: string | null;
  email: string | null;
  username: string;
  fullName: string;
  roleId: number;
  roleCode: string;
  roleName: string;
  isActive: boolean;
  hasPassword: boolean;
  lastLoginAt: string | null;
  createdAt: string;
}

interface RoleRow {
  id: number;
  code: string;
  name: string;
  description: string;
  isSystem: boolean;
  permissionIds: number[];
}

interface PermissionRow {
  id: number;
  code: string;
  module: string;
  label: string;
}

interface UsersPageProps {
  currentUser: AuthUser;
}

export const UsersPage: React.FC<UsersPageProps> = ({ currentUser }) => {
  const [tab, setTab] = useState<'users' | 'roles'>('users');
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [permissions, setPermissions] = useState<PermissionRow[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');
  const [busy, setBusy] = useState(false);

  // Create user form
  const [newMatricule, setNewMatricule] = useState('');
  const [newFullName, setNewFullName] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [newRoleId, setNewRoleId] = useState('');

  // Edit user modal
  const [editingUser, setEditingUser] = useState<UserRow | null>(null);
  const [editMatricule, setEditMatricule] = useState('');
  const [editFullName, setEditFullName] = useState('');
  const [editRoleId, setEditRoleId] = useState('');
  const [editIsActive, setEditIsActive] = useState(true);

  // Reset password modal
  const [resetTarget, setResetTarget] = useState<UserRow | null>(null);
  const [resetPassword, setResetPassword] = useState('');

  // Delete confirmation modal
  const [deleteTarget, setDeleteTarget] = useState<UserRow | null>(null);

  // Editable permission selections for non-Admin roles (roleId -> Set of permissionIds)
  const [rolePermDrafts, setRolePermDrafts] = useState<Record<number, number[]>>({});
  const [savingRoleId, setSavingRoleId] = useState<number | null>(null);

  const loadData = useCallback(async () => {
    setError('');
    try {
      const [uRes, rRes] = await Promise.all([authFetch('/api/users'), authFetch('/api/roles')]);
      if (!uRes.ok || !rRes.ok) throw new Error('Accès administrateur requis.');
      const uJson = await uRes.json();
      const rJson = await rRes.json();
      setUsers(uJson.users ?? []);
      const fetchedRoles: RoleRow[] = rJson.roles ?? [];
      setRoles(fetchedRoles);
      setPermissions(rJson.permissions ?? []);
      const drafts: Record<number, number[]> = {};
      for (const r of fetchedRoles) {
        drafts[r.id] = [...r.permissionIds];
      }
      setRolePermDrafts(drafts);
      if (!newRoleId && fetchedRoles.length > 0) {
        const defaultUserRole = fetchedRoles.find((r) => r.code === 'USER') ?? fetchedRoles[0];
        setNewRoleId(String(defaultUserRole.id));
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement utilisateurs.');
    }
  }, [newRoleId]);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await authFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({
          matricule: newMatricule,
          fullName: newFullName,
          password: newPassword,
          roleId: Number(newRoleId),
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec création utilisateur.');
      setNotice(`Compte créé pour le matricule ${body.matricule} (${body.fullName}).`);
      setNewMatricule('');
      setNewFullName('');
      setNewPassword('');
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur création utilisateur.');
    } finally {
      setBusy(false);
    }
  };

  const openEditModal = (u: UserRow) => {
    setError('');
    setNotice('');
    setEditingUser(u);
    setEditMatricule(u.matricule ?? '');
    setEditFullName(u.fullName);
    const matchingRole = roles.find((r) => r.id === u.roleId) ?? roles.find((r) => r.code === 'USER');
    setEditRoleId(matchingRole ? String(matchingRole.id) : String(u.roleId));
    setEditIsActive(u.isActive);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editingUser) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await authFetch(`/api/users/${editingUser.id}`, {
        method: 'PATCH',
        body: JSON.stringify({
          matricule: editMatricule,
          fullName: editFullName,
          roleId: Number(editRoleId),
          isActive: editIsActive,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec modification utilisateur.');
      setNotice(`Compte ${body.matricule ?? editingUser.username} mis à jour.`);
      setEditingUser(null);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur modification.');
    } finally {
      setBusy(false);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await authFetch(`/api/users/${resetTarget.id}/reset-password`, {
        method: 'POST',
        body: JSON.stringify({ password: resetPassword }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec réinitialisation du mot de passe.');
      setNotice(
        `Mot de passe réinitialisé pour le matricule ${resetTarget.matricule ?? resetTarget.username}.`,
      );
      setResetTarget(null);
      setResetPassword('');
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur réinitialisation.');
    } finally {
      setBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deleteTarget) return;
    setError('');
    setNotice('');
    setBusy(true);
    try {
      const res = await authFetch(`/api/users/${deleteTarget.id}`, {
        method: 'DELETE',
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec suppression utilisateur.');
      setNotice(
        `Compte ${deleteTarget.matricule ?? deleteTarget.email ?? deleteTarget.username} supprimé (historique préservé).`,
      );
      setDeleteTarget(null);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur suppression.');
    } finally {
      setBusy(false);
    }
  };

  const toggleRolePermission = (roleId: number, permId: number) => {
    setRolePermDrafts((prev) => {
      const current = new Set(prev[roleId] ?? []);
      if (current.has(permId)) current.delete(permId);
      else current.add(permId);
      return { ...prev, [roleId]: Array.from(current) };
    });
  };

  const handleSaveRolePermissions = async (role: RoleRow) => {
    setError('');
    setNotice('');
    setSavingRoleId(role.id);
    try {
      const permissionIds = rolePermDrafts[role.id] ?? role.permissionIds;
      const res = await authFetch(`/api/roles/${role.id}/permissions`, {
        method: 'PUT',
        body: JSON.stringify({ permissionIds }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec mise à jour des permissions.');
      setNotice(`Permissions du rôle ${role.name} mises à jour (${permissionIds.length} active(s)).`);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur sauvegarde permissions.');
    } finally {
      setSavingRoleId(null);
    }
  };

  return (
    <div className="space-y-5">
      <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg w-fit">
        <button
          type="button"
          onClick={() => setTab('users')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'users' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
        >
          Comptes Utilisateurs ({users.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('roles')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'roles' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
        >
          Rôles & Droits d’Accès ({roles.length})
        </button>
      </div>

      {error && (
        <div role="alert" className="p-3 rounded bg-red-50 border border-red-200 text-xs text-red-800">
          {error}
        </div>
      )}
      {notice && (
        <div className="p-3 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">
          {notice}
        </div>
      )}

      {tab === 'users' ? (
        <div className="space-y-5">
          {/* Create new employee account */}
          <form
            onSubmit={handleCreateUser}
            className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs"
          >
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Plus className="w-4 h-4 text-[#0056B3]" />
              <span>Créer un Nouveau Compte Employé</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-5 gap-3">
              <input
                type="text"
                required
                placeholder="Matricule unique *"
                value={newMatricule}
                onChange={(e) => setNewMatricule(e.target.value)}
                className="px-3 py-2 border border-slate-200 rounded-md font-mono-tabular"
              />
              <input
                type="text"
                required
                placeholder="Nom complet *"
                value={newFullName}
                onChange={(e) => setNewFullName(e.target.value)}
                className="px-3 py-2 border border-slate-200 rounded-md"
              />
              <input
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                placeholder="Mot de passe (min. 6 car.) *"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="px-3 py-2 border border-slate-200 rounded-md"
              />
              <select
                required
                value={newRoleId}
                onChange={(e) => setNewRoleId(e.target.value)}
                className="px-3 py-2 border border-slate-200 rounded-md bg-white"
              >
                <option value="">Choisir un rôle…</option>
                {roles.map((r) => (
                  <option key={r.id} value={r.id}>
                    {r.name}
                  </option>
                ))}
              </select>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-xs font-medium text-white bg-[#0056B3] hover:bg-[#004494] rounded-md disabled:opacity-50"
              >
                Créer le Compte
              </button>
            </div>
          </form>

          {/* Users list */}
          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                    <th className="py-2.5 px-4">Matricule</th>
                    <th className="py-2.5 px-4">Nom Complet</th>
                    <th className="py-2.5 px-4">Rôle</th>
                    <th className="py-2.5 px-4">Statut</th>
                    <th className="py-2.5 px-4">Dernière Connexion</th>
                    <th className="py-2.5 px-4 text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100">
                  {users.map((u) => {
                    const isSelf = u.id === currentUser.id;
                    const displayId = u.matricule ?? u.email ?? u.username;
                    return (
                      <tr key={u.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono-tabular font-semibold text-[#0B1E3D]">
                          {displayId}
                          {isSelf && (
                            <span className="ml-2 text-[10px] font-sans font-semibold px-1.5 py-0.5 rounded bg-sky-50 text-sky-700 border border-sky-200">
                              Vous
                            </span>
                          )}
                        </td>
                        <td className="py-2.5 px-4 font-medium text-slate-900">{u.fullName}</td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                              u.roleCode === 'ADMINISTRATEUR'
                                ? 'bg-[#0B1E3D]/10 text-[#0B1E3D] border-[#0B1E3D]/20'
                                : 'bg-slate-100 text-slate-700 border-slate-200'
                            }`}
                          >
                            {u.roleName}
                          </span>
                        </td>
                        <td className="py-2.5 px-4">
                          <span
                            className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${
                              u.isActive
                                ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                : 'bg-slate-100 text-slate-600 border-slate-200'
                            }`}
                          >
                            {u.isActive ? 'ACTIF' : 'DÉSACTIVÉ'}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 font-mono-tabular text-slate-500">
                          {u.lastLoginAt
                            ? new Date(u.lastLoginAt).toLocaleString('fr-FR')
                            : 'Jamais'}
                        </td>
                        <td className="py-2.5 px-4">
                          <div className="flex items-center justify-end gap-1.5">
                            <button
                              type="button"
                              onClick={() => openEditModal(u)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                              title="Modifier le compte"
                            >
                              <Pencil className="w-3 h-3" />
                              <span>Modifier</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setError('');
                                setNotice('');
                                setResetTarget(u);
                                setResetPassword('');
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 border border-slate-200 rounded hover:bg-slate-100 text-slate-700"
                              title="Réinitialiser le mot de passe"
                            >
                              <KeyRound className="w-3 h-3" />
                              <span>Mot de passe</span>
                            </button>
                            <button
                              type="button"
                              disabled={isSelf}
                              onClick={() => {
                                setError('');
                                setNotice('');
                                setDeleteTarget(u);
                              }}
                              className="inline-flex items-center gap-1 px-2.5 py-1 border border-red-200 rounded hover:bg-red-50 text-red-700 disabled:opacity-40 disabled:cursor-not-allowed"
                              title="Supprimer le compte"
                            >
                              <Trash2 className="w-3 h-3" />
                              <span>Supprimer</span>
                            </button>
                          </div>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {roles.map((r) => {
              const isAdminRole = r.code === 'ADMINISTRATEUR';
              const draftIds = rolePermDrafts[r.id] ?? r.permissionIds;
              const isDirty =
                !isAdminRole &&
                JSON.stringify([...draftIds].sort((a, b) => a - b)) !==
                  JSON.stringify([...r.permissionIds].sort((a, b) => a - b));

              return (
                <div
                  key={r.id}
                  className="bg-white border border-slate-200 rounded-lg p-5 space-y-3"
                >
                  <div className="flex items-center gap-2">
                    <Shield className="w-4 h-4 text-[#0056B3]" />
                    <h3 className="text-sm font-semibold text-slate-900">{r.name}</h3>
                    <span className="ml-auto text-[11px] font-mono-tabular text-slate-500">
                      {isAdminRole
                        ? `Toutes (${permissions.length})`
                        : `${draftIds.length} / ${permissions.length} active(s)`}
                    </span>
                  </div>
                  <p className="text-xs text-slate-600">{r.description}</p>

                  {isAdminRole ? (
                    <div className="space-y-2 pt-1">
                      <div className="text-[11px] font-medium text-emerald-700 bg-emerald-50 border border-emerald-200 rounded px-2.5 py-1.5">
                        Accès complet permanent : toutes les pages, création/modification/suppression, gestion des comptes, permissions et remise à zéro par mot de passe.
                      </div>
                      <div className="flex flex-wrap gap-1.5">
                        {permissions.map((p) => (
                          <span
                            key={p.id}
                            className="px-2 py-0.5 text-[11px] rounded bg-[#0B1E3D]/5 border border-[#0B1E3D]/15 text-[#0B1E3D]"
                          >
                            {p.label || p.module}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : (
                    <div className="space-y-3 pt-1">
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 max-h-72 overflow-y-auto pr-1">
                        {permissions.map((p) => {
                          const checked = draftIds.includes(p.id);
                          return (
                            <label
                              key={p.id}
                              className={`flex items-start gap-2 p-2 rounded border text-[11px] cursor-pointer transition-colors ${
                                checked
                                  ? 'bg-sky-50/70 border-sky-200 text-slate-900'
                                  : 'bg-slate-50 border-slate-200 text-slate-500 hover:bg-slate-100'
                              }`}
                            >
                              <input
                                type="checkbox"
                                checked={checked}
                                onChange={() => toggleRolePermission(r.id, p.id)}
                                className="mt-0.5"
                              />
                              <span className="leading-tight">
                                <span className="font-semibold block">{p.label || p.code}</span>
                                <span className="text-[10px] text-slate-500">{p.module}</span>
                              </span>
                            </label>
                          );
                        })}
                      </div>
                      <div className="flex items-center justify-between pt-1 border-t border-slate-100">
                        <span className="text-[11px] text-slate-500">
                          {isDirty ? 'Modifications non enregistrées.' : 'Droits synchronisés.'}
                        </span>
                        <button
                          type="button"
                          disabled={savingRoleId === r.id || !isDirty}
                          onClick={() => void handleSaveRolePermissions(r)}
                          className="px-3.5 py-1.5 text-xs font-medium text-white bg-[#0056B3] hover:bg-[#004494] rounded-md disabled:opacity-40"
                        >
                          {savingRoleId === r.id ? 'Enregistrement…' : 'Enregistrer les Permissions'}
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* EDIT USER MODAL */}
      {editingUser && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleSaveEdit}
            className="bg-white rounded-lg border border-slate-200 max-w-md w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Modifier le Compte — {editingUser.matricule ?? editingUser.username}
              </h3>
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="text-slate-400 hover:text-slate-700"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Matricule</label>
                <input
                  type="text"
                  required
                  value={editMatricule}
                  onChange={(e) => setEditMatricule(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-md font-mono-tabular"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Nom complet</label>
                <input
                  type="text"
                  required
                  value={editFullName}
                  onChange={(e) => setEditFullName(e.target.value)}
                  className="w-full px-3 py-2 border border-slate-200 rounded-md"
                />
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Rôle</label>
                <select
                  value={editRoleId}
                  onChange={(e) => setEditRoleId(e.target.value)}
                  disabled={editingUser.id === currentUser.id}
                  className="w-full px-3 py-2 border border-slate-200 rounded-md bg-white disabled:bg-slate-50"
                >
                  {roles.map((r) => (
                    <option key={r.id} value={r.id}>
                      {r.name}
                    </option>
                  ))}
                </select>
              </div>
              <label className="flex items-center gap-2 pt-1">
                <input
                  type="checkbox"
                  checked={editIsActive}
                  disabled={editingUser.id === currentUser.id}
                  onChange={(e) => setEditIsActive(e.target.checked)}
                />
                <span className="text-slate-700">Compte actif (autoriser la connexion)</span>
              </label>
            </div>

            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setEditingUser(null)}
                className="px-3.5 py-2 border border-slate-200 rounded-md"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-white bg-[#0056B3] hover:bg-[#004494] rounded-md font-medium disabled:opacity-50"
              >
                Enregistrer
              </button>
            </div>
          </form>
        </div>
      )}

      {/* RESET PASSWORD MODAL */}
      {resetTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <form
            onSubmit={handleResetPassword}
            className="bg-white rounded-lg border border-slate-200 max-w-md w-full p-6 space-y-4 text-xs"
          >
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-semibold text-slate-900">
                Réinitialiser le Mot de Passe — {resetTarget.matricule ?? resetTarget.username}
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="text-slate-400 hover:text-slate-700"
                aria-label="Fermer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <p className="text-slate-600">
              Le nouveau mot de passe sera haché de manière sécurisée et les sessions actives de cet utilisateur seront révoquées.
            </p>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Nouveau mot de passe</label>
              <input
                type="password"
                required
                minLength={6}
                autoComplete="new-password"
                value={resetPassword}
                onChange={(e) => setResetPassword(e.target.value)}
                placeholder="Minimum 6 caractères"
                className="w-full px-3 py-2 border border-slate-200 rounded-md"
              />
            </div>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                className="px-3.5 py-2 border border-slate-200 rounded-md"
              >
                Annuler
              </button>
              <button
                type="submit"
                disabled={busy}
                className="px-4 py-2 text-white bg-[#0056B3] hover:bg-[#004494] rounded-md font-medium disabled:opacity-50"
              >
                Réinitialiser
              </button>
            </div>
          </form>
        </div>
      )}

      {/* DELETE USER CONFIRMATION MODAL */}
      {deleteTarget && (
        <div className="fixed inset-0 z-50 bg-slate-950/50 flex items-center justify-center p-4">
          <div className="bg-white rounded-lg border border-slate-200 max-w-md w-full p-6 space-y-4 text-xs">
            <h3 className="text-sm font-semibold text-slate-900">
              Confirmer la Suppression
            </h3>
            <p className="text-slate-600 leading-relaxed">
              Voulez-vous vraiment supprimer le compte{' '}
              <span className="font-mono-tabular font-semibold text-slate-900">
                {deleteTarget.matricule ?? deleteTarget.email ?? deleteTarget.username}
              </span>{' '}
              ({deleteTarget.fullName}) ? Ses sessions seront fermées immédiatement. L’historique des opérations (production, arrivages, audit) sera conservé.
            </p>
            <div className="flex justify-end gap-2 pt-2">
              <button
                type="button"
                onClick={() => setDeleteTarget(null)}
                className="px-3.5 py-2 border border-slate-200 rounded-md"
              >
                Annuler
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void handleConfirmDelete()}
                className="px-4 py-2 text-white bg-red-600 hover:bg-red-700 rounded-md font-medium disabled:opacity-50"
              >
                Supprimer Définitivement
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
