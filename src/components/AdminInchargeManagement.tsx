import { useCallback, useEffect, useMemo, useState } from 'react';
import { authUrl, authHeadersJson } from '../lib/api';
import { ArrowLeft, Download, Search, Trash2, Upload, UserPlus, X } from 'lucide-react';

interface AdminInchargeManagementProps {
  onBack?: () => void;
  embedded?: boolean;
}

type InchargeRow = {
  id: string;
  name: string;
  mobile: string;
  preferred_assembly: string | null;
  profile_data: Record<string, unknown> | null;
};

function parseCsvLine(line: string) {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    const next = line[i + 1];
    if (ch === '"' && inQuotes && next === '"') {
      current += '"';
      i += 1;
      continue;
    }
    if (ch === '"') {
      inQuotes = !inQuotes;
      continue;
    }
    if (ch === ',' && !inQuotes) {
      result.push(current.trim());
      current = '';
      continue;
    }
    current += ch;
  }
  result.push(current.trim());
  return result;
}

function normalizeHeader(value: string) {
  return value.trim().toLowerCase().replace(/[\s/_-]+/g, '');
}

/** Matches typical Excel export columns; Designation dropdown merges with values seen in DB */
const DEFAULT_DESIGNATIONS = [
  'Zone Incharge',
  'District Incharge',
  'Halka Coordinator',
  'Block Coordinator',
];

const emptyAddForm = () => ({
  srNo: '',
  unique: '',
  zone: '',
  district: '',
  wing: '',
  designation: '',
  name: '',
  mobile: '',
  block: '',
  villageWard: '',
  acName: '',
});

export default function AdminInchargeManagement({ onBack, embedded }: AdminInchargeManagementProps) {
  const [csvUploading, setCsvUploading] = useState(false);
  const [addModalOpen, setAddModalOpen] = useState(false);
  const [addSaving, setAddSaving] = useState(false);
  const [addForm, setAddForm] = useState(() => emptyAddForm());
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [incharges, setIncharges] = useState<InchargeRow[]>([]);
  const [listLoading, setListLoading] = useState(false);
  const [listSearch, setListSearch] = useState('');
  const [designationFilter, setDesignationFilter] = useState('All Designations');
  const [deletingId, setDeletingId] = useState<string | null>(null);
  const [bulkDeleting, setBulkDeleting] = useState(false);

  const loadIncharges = useCallback(async (search?: string) => {
    setListLoading(true);
    try {
      const response = await fetch(authUrl('admin-list-incharges'), {
        method: 'POST',
        headers: authHeadersJson(),
        body: JSON.stringify({
          userId: 'admin',
          password: 'admin@123',
          ...(search?.trim() ? { search: search.trim() } : {}),
        }),
      });
      const data = await response.json();
      if (!response.ok || !data?.success) {
        throw new Error(data?.message || 'Failed to load incharges');
      }
      setIncharges(Array.isArray(data.incharges) ? data.incharges : []);
    } catch {
      setIncharges([]);
    } finally {
      setListLoading(false);
    }
  }, []);

  const deleteInchargeRow = async (targetUserId: string) => {
    if (!window.confirm('Is incharge user ko delete karna hai?')) return;
    setError('');
    setMessage('');
    setDeletingId(targetUserId);
    try {
      const response = await fetch(authUrl('admin-delete-user'), {
        method: 'POST',
        headers: authHeadersJson(),
        body: JSON.stringify({
          userId: 'admin',
          password: 'admin@123',
          targetUserId,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data?.success) {
        throw new Error(data?.message || 'Delete failed');
      }
      setMessage('Record deleted.');
      await loadIncharges();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Delete failed');
    } finally {
      setDeletingId(null);
    }
  };

  const bulkDeleteAllIncharges = async () => {
    if (
      !window.confirm(
        'Saare incharge users (jinke profile me Designation hai) delete ho jayenge. User Create se bane simple users par asar nahi — sheet wale records delete honge. Continue?'
      )
    ) {
      return;
    }
    setError('');
    setMessage('');
    setBulkDeleting(true);
    try {
      const response = await fetch(authUrl('admin-bulk-delete-incharges'), {
        method: 'POST',
        headers: authHeadersJson(),
        body: JSON.stringify({
          userId: 'admin',
          password: 'admin@123',
        }),
      });
      const data = await response.json();
      if (!response.ok || !data?.success) {
        throw new Error(data?.message || 'Bulk delete failed');
      }
      setMessage(`Deleted ${data.deleted ?? 0} incharge user(s).`);
      await loadIncharges();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Bulk delete failed');
    } finally {
      setBulkDeleting(false);
    }
  };

  useEffect(() => {
    loadIncharges();
  }, [loadIncharges]);

  const designationOptions = useMemo(() => {
    const set = new Set<string>();
    incharges.forEach((row) => {
      const profile = (row.profile_data ?? {}) as Record<string, unknown>;
      const designation = profile.Designation ?? profile.designation;
      if (designation) set.add(String(designation));
    });
    return ['All Designations', ...Array.from(set).sort()];
  }, [incharges]);

  const designationChoicesForForm = useMemo(() => {
    const set = new Set<string>(DEFAULT_DESIGNATIONS);
    incharges.forEach((row) => {
      const profile = (row.profile_data ?? {}) as Record<string, unknown>;
      const d = profile.Designation ?? profile.designation;
      if (d) set.add(String(d).trim());
    });
    return Array.from(set).filter(Boolean).sort((a, b) => a.localeCompare(b));
  }, [incharges]);

  const visibleRows = useMemo(() => {
    const q = listSearch.trim().toLowerCase();
    return incharges.filter((row) => {
      const profile = (row.profile_data ?? {}) as Record<string, unknown>;
      const designation = String(profile.Designation ?? profile.designation ?? '').toLowerCase();
      const zone = String(profile.Zone ?? profile.zone ?? '').toLowerCase();
      const district = String(profile.District ?? profile.district ?? '').toLowerCase();
      const halka = String(profile.Halka ?? profile.halka ?? profile.Block ?? profile.block ?? '').toLowerCase();

      if (designationFilter !== 'All Designations' && designation !== designationFilter.toLowerCase()) return false;
      if (!q) return true;

      return (
        row.name.toLowerCase().includes(q) ||
        row.mobile.includes(q) ||
        zone.includes(q) ||
        district.includes(q) ||
        halka.includes(q)
      );
    });
  }, [designationFilter, incharges, listSearch]);

  const summaryStats = useMemo(() => {
    const byDesignation = new Map<string, number>();
    visibleRows.forEach((row) => {
      const profile = (row.profile_data ?? {}) as Record<string, unknown>;
      const designation = String(profile.Designation ?? profile.designation ?? 'Other');
      byDesignation.set(designation, (byDesignation.get(designation) ?? 0) + 1);
    });
    return { total: visibleRows.length, byDesignation };
  }, [visibleRows]);

  const handleCsvUpload = async (file: File | null) => {
    if (!file) return;

    setError('');
    setMessage('');
    setCsvUploading(true);
    try {
      const text = await file.text();
      const lines = text.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
      if (lines.length < 2) throw new Error('CSV is empty');

      const rawHeaders = parseCsvLine(lines[0]).map((h) => h.trim());
      const headers = rawHeaders.map(normalizeHeader);
      const nameIdx = headers.findIndex((h) => h === 'name');
      const mobileIdx = headers.findIndex((h) => h === 'contactnumber' || h === 'mobile' || h === 'mobilenumber');
      const assemblyIdx = headers.findIndex((h) => h === 'acname' || h === 'assembly');
      if (nameIdx < 0 || mobileIdx < 0 || assemblyIdx < 0) {
        throw new Error('Required columns: Name, Contact Number, AC Name');
      }

      const users = lines.slice(1).map((line) => {
        const cols = parseCsvLine(line);
        const profile_data: Record<string, string> = {};
        rawHeaders.forEach((header, i) => {
          if (!header) return;
          profile_data[header] = (cols[i] ?? '').trim();
        });
        return {
          name: (cols[nameIdx] || '').trim(),
          mobile: (cols[mobileIdx] || '').replace(/\D/g, '').slice(0, 10),
          preferred_assembly: (cols[assemblyIdx] || '').trim(),
          profile_data,
        };
      }).filter((u) => u.name && u.mobile.length === 10 && u.preferred_assembly);

      if (users.length === 0) throw new Error('No valid users found in CSV');

      const response = await fetch(authUrl('admin-upload-users'), {
        method: 'POST',
        headers: authHeadersJson(),
        body: JSON.stringify({
          userId: 'admin',
          password: 'admin@123',
          users,
        }),
      });

      const data = await response.json();
      if (!response.ok || !data?.success) {
        throw new Error(data?.message || 'Bulk upload failed');
      }

      setMessage(`Upload success. Created: ${data.created ?? 0}, Updated: ${data.updated ?? 0}`);
      await loadIncharges();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'CSV upload failed');
    } finally {
      setCsvUploading(false);
    }
  };

  const handleExportVisible = () => {
    if (visibleRows.length === 0) return;
    const headerSet = new Set<string>(['Name', 'Contact Number', 'AC Name']);
    visibleRows.forEach((row) => {
      Object.keys((row.profile_data ?? {}) as Record<string, unknown>).forEach((k) => headerSet.add(k));
    });
    const headers = Array.from(headerSet);
    const escapeCsv = (value: unknown) => `"${String(value ?? '').replace(/"/g, '""')}"`;
    const rows = visibleRows.map((row) => {
      const profile = (row.profile_data ?? {}) as Record<string, unknown>;
      return headers.map((h) => {
        if (h === 'Name') return escapeCsv(row.name);
        if (h === 'Contact Number') return escapeCsv(row.mobile);
        if (h === 'AC Name') return escapeCsv(row.preferred_assembly ?? '');
        return escapeCsv(profile[h]);
      }).join(',');
    });
    const csv = [headers.map(escapeCsv).join(','), ...rows].join('\n');
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `incharges-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const closeAddModal = () => {
    setAddModalOpen(false);
    setAddForm(emptyAddForm());
  };

  const handleAddIncharge = async () => {
    setError('');
    setMessage('');
    const name = addForm.name.trim();
    const mobile = addForm.mobile.replace(/\D/g, '').slice(0, 10);
    const acName = addForm.acName.trim();
    if (!name || mobile.length !== 10 || !acName) {
      setError('Name, 10-digit Contact Number, and AC Name are required.');
      return;
    }
    if (!addForm.designation.trim()) {
      setError('Please select Designation.');
      return;
    }

    const profile_data: Record<string, string> = {
      'Sr No': addForm.srNo.trim(),
      Unique: addForm.unique.trim(),
      Zone: addForm.zone.trim(),
      District: addForm.district.trim(),
      'AC Name': acName,
      Wing: addForm.wing.trim(),
      Designation: addForm.designation.trim(),
      Name: name,
      'Contact Number': mobile,
      Block: addForm.block.trim(),
      'Village/Ward Name': addForm.villageWard.trim(),
      Halka: addForm.block.trim(),
    };

    setAddSaving(true);
    try {
      const response = await fetch(authUrl('admin-create-user'), {
        method: 'POST',
        headers: authHeadersJson(),
        body: JSON.stringify({
          userId: 'admin',
          password: 'admin@123',
          name,
          mobile,
          preferred_assembly: acName,
          profile_data,
        }),
      });
      const data = await response.json();
      if (!response.ok || !data?.success) {
        throw new Error(data?.message || 'Failed to save incharge');
      }
      setMessage('Incharge saved. Login: mobile OTP · Access: AC Name.');
      closeAddModal();
      await loadIncharges();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Save failed');
    } finally {
      setAddSaving(false);
    }
  };

  return (
    <div className={embedded ? 'w-full' : 'min-h-screen bg-gradient-to-br from-orange-50 to-amber-50'}>
      <div className={`${embedded ? 'max-w-[min(100%,80rem)]' : 'max-w-6xl'} mx-auto ${embedded ? '' : 'p-4 py-8'}`}>
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <div className="flex items-center gap-4 mb-8">
            {onBack && (
              <button onClick={onBack} className="p-2 hover:bg-gray-100 rounded-lg transition-colors">
                <ArrowLeft className="h-6 w-6 text-gray-600" />
              </button>
            )}
            <div>
              <h1 className="text-3xl font-bold text-gray-900">Incharge Management</h1>
              <p className="text-gray-600">Upload incharge sheet and auto-create/update user logins</p>
            </div>
          </div>

          <div className="space-y-6">
            <div className="bg-blue-50 border border-blue-200 rounded-lg p-4">
              <p className="text-sm text-blue-800 mb-3">
                Required headers: <span className="font-semibold">Name, Contact Number, AC Name</span>. Other columns are saved in profile.
              </p>
              <div className="flex flex-wrap items-center gap-3">
                <label className="inline-flex items-center gap-2 px-4 py-2 bg-white border border-blue-300 rounded-lg text-sm cursor-pointer hover:bg-blue-100">
                  <Upload className="h-4 w-4" />
                  {csvUploading ? 'Uploading...' : 'Upload Incharge CSV'}
                  <input
                    type="file"
                    accept=".csv,text/csv"
                    onChange={(e) => handleCsvUpload(e.target.files?.[0] || null)}
                    disabled={csvUploading}
                    className="hidden"
                  />
                </label>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setAddModalOpen(true);
                  }}
                  className="inline-flex items-center gap-2 px-4 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700"
                >
                  <UserPlus className="h-4 w-4" />
                  Add Incharge
                </button>
              </div>
            </div>

            <div className="border border-gray-200 rounded-xl p-4 bg-gray-50/80">
              <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
                <h2 className="text-lg font-semibold text-gray-900">Incharges ({visibleRows.length})</h2>
                <div className="relative flex-1 max-w-md min-w-[220px]">
                  <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-gray-400" />
                  <input
                    type="text"
                    value={listSearch}
                    onChange={(e) => setListSearch(e.target.value)}
                    placeholder="Search by name, phone, zone, district..."
                    className="w-full pl-9 pr-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                  />
                </div>
                <select
                  value={designationFilter}
                  onChange={(e) => setDesignationFilter(e.target.value)}
                  className="px-3 py-2 border border-gray-300 rounded-lg text-sm bg-white"
                >
                  {designationOptions.map((d) => (
                    <option key={d} value={d}>{d}</option>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={handleExportVisible}
                  className="px-4 py-2 bg-white border border-gray-300 text-sm rounded-lg hover:bg-gray-50 flex items-center gap-2"
                >
                  <Download className="h-4 w-4" />
                  Export
                </button>
                <button
                  type="button"
                  onClick={bulkDeleteAllIncharges}
                  disabled={bulkDeleting || listLoading}
                  className="px-4 py-2 bg-white border border-red-300 text-red-700 text-sm rounded-lg hover:bg-red-50 flex items-center gap-2 disabled:opacity-50"
                >
                  <Trash2 className="h-4 w-4" />
                  {bulkDeleting ? 'Deleting…' : 'Delete all incharges'}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setError('');
                    setAddModalOpen(true);
                  }}
                  className="px-4 py-2 bg-blue-600 text-white text-sm rounded-lg hover:bg-blue-700 flex items-center gap-2"
                >
                  <UserPlus className="h-4 w-4" />
                  Add Incharge
                </button>
              </div>

              <div className="grid grid-cols-2 md:grid-cols-4 gap-3 mb-4">
                <div className="rounded-lg bg-white border border-gray-200 p-3 text-center">
                  <div className="text-2xl font-bold text-gray-900">{summaryStats.total}</div>
                  <div className="text-xs text-gray-500">Total Incharges</div>
                </div>
                {Array.from(summaryStats.byDesignation.entries()).slice(0, 3).map(([designation, count]) => (
                  <div key={designation} className="rounded-lg bg-white border border-gray-200 p-3 text-center">
                    <div className="text-2xl font-bold text-gray-900">{count}</div>
                    <div className="text-xs text-gray-500 truncate">{designation}</div>
                  </div>
                ))}
              </div>

              {listLoading ? (
                <p className="text-sm text-gray-500 py-6 text-center">
                  Loading… (5000+ rows ke liye thoda time lag sakta hai)
                </p>
              ) : visibleRows.length === 0 ? (
                <p className="text-sm text-gray-500 py-6 text-center">No incharges found.</p>
              ) : (
                <div className="overflow-x-auto rounded-lg border border-gray-200 bg-white">
                  <table className="min-w-full text-sm">
                    <thead className="bg-gray-50 text-gray-700">
                      <tr>
                        <th className="px-3 py-2 text-left">Sr</th>
                        <th className="px-3 py-2 text-left">Name</th>
                        <th className="px-3 py-2 text-left">Phone</th>
                        <th className="px-3 py-2 text-left">Designation</th>
                        <th className="px-3 py-2 text-left">Zone</th>
                        <th className="px-3 py-2 text-left">District</th>
                        <th className="px-3 py-2 text-left">Halka/Block</th>
                        <th className="px-3 py-2 text-left">AC Name</th>
                        <th className="px-3 py-2 text-right w-24">Actions</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRows.map((row, index) => {
                        const pd = (row.profile_data ?? {}) as Record<string, unknown>;
                        return (
                          <tr key={row.id} className="border-t border-gray-100">
                            <td className="px-3 py-2">{String(pd['Sr No'] ?? pd.srno ?? index + 1)}</td>
                            <td className="px-3 py-2 font-medium text-gray-900">{row.name}</td>
                            <td className="px-3 py-2">{row.mobile}</td>
                            <td className="px-3 py-2">{String(pd.Designation ?? pd.designation ?? '-')}</td>
                            <td className="px-3 py-2">{String(pd.Zone ?? pd.zone ?? '-')}</td>
                            <td className="px-3 py-2">{String(pd.District ?? pd.district ?? '-')}</td>
                            <td className="px-3 py-2">{String(pd.Halka ?? pd.halka ?? pd.Block ?? pd.block ?? '-')}</td>
                            <td className="px-3 py-2">{row.preferred_assembly ?? '-'}</td>
                            <td className="px-3 py-2 text-right">
                              <button
                                type="button"
                                onClick={() => deleteInchargeRow(row.id)}
                                disabled={deletingId === row.id}
                                className="inline-flex items-center justify-center p-2 rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-50"
                                title="Delete"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            {error && <div className="bg-red-50 text-red-600 px-4 py-3 rounded-lg text-sm">{error}</div>}
            {message && <div className="bg-green-50 text-green-700 px-4 py-3 rounded-lg text-sm">{message}</div>}
          </div>
        </div>
      </div>

      {addModalOpen && (
        <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/50" role="dialog" aria-modal="true">
          <div className="bg-white rounded-2xl shadow-2xl max-w-lg w-full max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between border-b border-gray-100 px-6 py-4">
              <h3 className="text-lg font-semibold text-gray-900">Add Incharge</h3>
              <button
                type="button"
                onClick={closeAddModal}
                className="p-2 rounded-lg hover:bg-gray-100 text-gray-600"
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
            <div className="px-6 py-4 space-y-4 text-sm">
              <p className="text-gray-600 text-xs">
                Same fields as CSV upload. <span className="font-medium">Name, Contact Number, AC Name</span> required; Designation from list.
              </p>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-gray-700 font-medium">Sr No</span>
                  <input
                    value={addForm.srNo}
                    onChange={(e) => setAddForm((f) => ({ ...f, srNo: e.target.value }))}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
                <label className="block">
                  <span className="text-gray-700 font-medium">Unique</span>
                  <input
                    value={addForm.unique}
                    onChange={(e) => setAddForm((f) => ({ ...f, unique: e.target.value }))}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-gray-700 font-medium">Name *</span>
                  <input
                    value={addForm.name}
                    onChange={(e) => setAddForm((f) => ({ ...f, name: e.target.value }))}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-gray-700 font-medium">Contact Number *</span>
                  <input
                    value={addForm.mobile}
                    onChange={(e) => setAddForm((f) => ({ ...f, mobile: e.target.value.replace(/\D/g, '').slice(0, 10) }))}
                    maxLength={10}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-gray-700 font-medium">Designation *</span>
                  <select
                    value={addForm.designation}
                    onChange={(e) => setAddForm((f) => ({ ...f, designation: e.target.value }))}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg bg-white"
                  >
                    <option value="">Select designation</option>
                    {designationChoicesForForm.map((d) => (
                      <option key={d} value={d}>{d}</option>
                    ))}
                  </select>
                </label>
                <label className="block">
                  <span className="text-gray-700 font-medium">Zone</span>
                  <input
                    value={addForm.zone}
                    onChange={(e) => setAddForm((f) => ({ ...f, zone: e.target.value }))}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
                <label className="block">
                  <span className="text-gray-700 font-medium">District</span>
                  <input
                    value={addForm.district}
                    onChange={(e) => setAddForm((f) => ({ ...f, district: e.target.value }))}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
                <label className="block">
                  <span className="text-gray-700 font-medium">Wing</span>
                  <input
                    value={addForm.wing}
                    onChange={(e) => setAddForm((f) => ({ ...f, wing: e.target.value }))}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                    placeholder="e.g. Youth"
                  />
                </label>
                <label className="block">
                  <span className="text-gray-700 font-medium">Halka / Block</span>
                  <input
                    value={addForm.block}
                    onChange={(e) => setAddForm((f) => ({ ...f, block: e.target.value }))}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-gray-700 font-medium">Village / Ward Name</span>
                  <input
                    value={addForm.villageWard}
                    onChange={(e) => setAddForm((f) => ({ ...f, villageWard: e.target.value }))}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
                <label className="block sm:col-span-2">
                  <span className="text-gray-700 font-medium">AC Name *</span>
                  <input
                    value={addForm.acName}
                    onChange={(e) => setAddForm((f) => ({ ...f, acName: e.target.value }))}
                    className="mt-1 w-full px-3 py-2 border border-gray-300 rounded-lg"
                  />
                </label>
              </div>
            </div>
            <div className="flex justify-end gap-2 border-t border-gray-100 px-6 py-4">
              <button
                type="button"
                onClick={closeAddModal}
                className="px-4 py-2 text-sm font-medium text-gray-700 hover:bg-gray-100 rounded-lg"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={handleAddIncharge}
                disabled={addSaving}
                className="px-4 py-2 text-sm font-medium text-white bg-orange-600 hover:bg-orange-700 rounded-lg disabled:opacity-50"
              >
                {addSaving ? 'Saving…' : 'Save Incharge'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
