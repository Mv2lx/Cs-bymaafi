import React, { useCallback, useEffect, useState } from 'react';
import { Plus, Shield } from 'lucide-react';
import { authFetch } from '../lib/firebase.ts';

interface UserRow {
  id: number;
  email: string;
  username: string;
  fullName: string;
  roleId: number;
  roleCode: string;
  roleName: string;
  isActive: boolean;
  lastLoginAt: string | null;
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

export const UsersPage: React.FC = () => {
  const [tab, setTab] = useState<'users' | 'roles'>('users');
  const [users, setUsers] = useState<UserRow[]>([]);
  const [roles, setRoles] = useState<RoleRow[]>([]);
  const [permissions, setPermissions] = useState<PermissionRow[]>([]);
  const [error, setError] = useState('');
  const [notice, setNotice] = useState('');

  // Invite user form
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [roleId, setRoleId] = useState('');

  // Custom role form
  const [roleCode, setRoleCode] = useState('');
  const [roleName, setRoleName] = useState('');
  const [roleDesc, setRoleDesc] = useState('');
  const [selectedPerms, setSelectedPerms] = useState<number[]>([]);

  const loadData = useCallback(async () => {
    setError('');
    try {
      const [uRes, rRes] = await Promise.all([authFetch('/api/users'), authFetch('/api/roles')]);
      if (!uRes.ok || !rRes.ok) throw new Error('Accès administrateur requis.');
      const uJson = await uRes.json();
      const rJson = await rRes.json();
      setUsers(uJson.users ?? []);
      setRoles(rJson.roles ?? []);
      setPermissions(rJson.permissions ?? []);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur chargement utilisateurs.');
    }
  }, []);

  useEffect(() => {
    void loadData();
  }, [loadData]);

  const handleInviteUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/users', {
        method: 'POST',
        body: JSON.stringify({ email, fullName, roleId: Number(roleId) }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec création utilisateur.');
      setNotice(`Compte ${email} pré-enregistré.`);
      setEmail('');
      setFullName('');
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur utilisateur.');
    }
  };

  const handleUpdateUser = async (userRow: UserRow, patch: { roleId?: number; isActive?: boolean }) => {
    setError('');
    setNotice('');
    try {
      const res = await authFetch(`/api/users/${userRow.id}`, {
        method: 'PATCH',
        body: JSON.stringify(patch),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec modification utilisateur.');
      setNotice(`Compte ${userRow.email} mis à jour (historique préservé).`);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur modification.');
    }
  };

  const handleCreateRole = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setNotice('');
    try {
      const res = await authFetch('/api/roles', {
        method: 'POST',
        body: JSON.stringify({
          code: roleCode,
          name: roleName,
          description: roleDesc,
          permissionIds: selectedPerms,
        }),
      });
      const body = await res.json();
      if (!res.ok) throw new Error(body.error || 'Échec création rôle.');
      setNotice(`Rôle ${roleName} créé.`);
      setRoleCode('');
      setRoleName('');
      setRoleDesc('');
      setSelectedPerms([]);
      await loadData();
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Erreur rôle.');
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
          Utilisateurs ({users.length})
        </button>
        <button
          type="button"
          onClick={() => setTab('roles')}
          className={`px-3 py-1.5 text-xs font-medium rounded-md ${tab === 'roles' ? 'bg-white text-slate-900 shadow-sm' : 'text-slate-600'}`}
        >
          Rôles & Permissions ({roles.length})
        </button>
      </div>

      {error && <div className="p-3 rounded bg-red-50 border border-red-200 text-xs text-red-800">{error}</div>}
      {notice && <div className="p-3 rounded bg-emerald-50 border border-emerald-200 text-xs text-emerald-800">{notice}</div>}

      {tab === 'users' ? (
        <div className="space-y-5">
          <form onSubmit={handleInviteUser} className="bg-white border border-slate-200 rounded-lg p-5 space-y-3 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Plus className="w-4 h-4 text-[#0056B3]" />
              <span>Ajouter / Pré-attribuer un Compte Utilisateur</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-4 gap-3">
              <input type="email" required placeholder="Adresse e-mail Google *" value={email} onChange={(e) => setEmail(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-md" />
              <input type="text" placeholder="Nom complet" value={fullName} onChange={(e) => setFullName(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-md" />
              <select required value={roleId} onChange={(e) => setRoleId(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-md bg-white">
                <option value="">Rôle initial…</option>
                {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
              </select>
              <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#0056B3] rounded-md">
                Enregistrer le Compte
              </button>
            </div>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Nom</th>
                  <th className="py-2.5 px-4">E-mail</th>
                  <th className="py-2.5 px-4">Rôle</th>
                  <th className="py-2.5 px-4">Statut</th>
                  <th className="py-2.5 px-4">Dernière Connexion</th>
                  <th className="py-2.5 px-4 text-right">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {users.map((u) => (
                  <tr key={u.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-semibold text-slate-900">{u.fullName}</td>
                    <td className="py-2.5 px-4 font-mono-tabular text-slate-700">{u.email}</td>
                    <td className="py-2.5 px-4">
                      <select
                        value={u.roleId}
                        onChange={(e) => void handleUpdateUser(u, { roleId: Number(e.target.value) })}
                        className="px-2 py-1 border border-slate-200 rounded bg-white text-xs"
                      >
                        {roles.map((r) => <option key={r.id} value={r.id}>{r.name}</option>)}
                      </select>
                    </td>
                    <td className="py-2.5 px-4">
                      <span className={`px-2 py-0.5 rounded border text-[11px] font-semibold ${u.isActive ? 'bg-emerald-50 text-emerald-700 border-emerald-200' : 'bg-slate-100 text-slate-600 border-slate-200'}`}>
                        {u.isActive ? 'ACTIF' : 'DÉSACTIVÉ'}
                      </span>
                    </td>
                    <td className="py-2.5 px-4 font-mono-tabular text-slate-500">
                      {u.lastLoginAt ? new Date(u.lastLoginAt).toLocaleString('fr-FR') : 'Jamais'}
                    </td>
                    <td className="py-2.5 px-4 text-right">
                      <button
                        type="button"
                        onClick={() => void handleUpdateUser(u, { isActive: !u.isActive })}
                        className="px-2.5 py-1 border border-slate-200 rounded hover:bg-slate-100 text-xs"
                      >
                        {u.isActive ? 'Désactiver' : 'Réactiver'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="space-y-5">
          <form onSubmit={handleCreateRole} className="bg-white border border-slate-200 rounded-lg p-5 space-y-4 text-xs">
            <div className="flex items-center gap-2 text-sm font-semibold text-slate-900">
              <Shield className="w-4 h-4 text-[#0056B3]" />
              <span>Créer un Nouveau Rôle Personnalisé</span>
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <input type="text" required placeholder="Code (ex. SUPERVISEUR_QUALITE)" value={roleCode} onChange={(e) => setRoleCode(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-md font-mono-tabular" />
              <input type="text" required placeholder="Libellé (ex. Superviseur Qualité)" value={roleName} onChange={(e) => setRoleName(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-md" />
              <input type="text" placeholder="Description" value={roleDesc} onChange={(e) => setRoleDesc(e.target.value)} className="px-3 py-2 border border-slate-200 rounded-md" />
            </div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2 pt-2">
              {permissions.map((p) => (
                <label key={p.id} className="flex items-center gap-2 p-2 border border-slate-200 rounded bg-slate-50/50">
                  <input
                    type="checkbox"
                    checked={selectedPerms.includes(p.id)}
                    onChange={(e) => {
                      setSelectedPerms((prev) =>
                        e.target.checked ? [...prev, p.id] : prev.filter((id) => id !== p.id),
                      );
                    }}
                  />
                  <span>{p.label}</span>
                </label>
              ))}
            </div>
            <button type="submit" className="px-4 py-2 text-xs font-medium text-white bg-[#0056B3] rounded-md">
              Créer le Rôle
            </button>
          </form>

          <div className="bg-white border border-slate-200 rounded-lg overflow-hidden">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-slate-600 font-semibold">
                  <th className="py-2.5 px-4">Code</th>
                  <th className="py-2.5 px-4">Nom</th>
                  <th className="py-2.5 px-4">Description</th>
                  <th className="py-2.5 px-4 text-right">Permissions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {roles.map((r) => (
                  <tr key={r.id}>
                    <td className="py-2.5 px-4 font-mono-tabular font-semibold">{r.code}</td>
                    <td className="py-2.5 px-4 font-semibold">{r.name}</td>
                    <td className="py-2.5 px-4 text-slate-600">{r.description}</td>
                    <td className="py-2.5 px-4 text-right font-mono-tabular">{r.permissionIds.length}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
};
