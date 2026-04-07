import { useAuth } from '../contexts/AuthContext';
import { getZoneDistrictAssembly } from '../lib/profileHelpers';
import { PlusCircle, List, User, LogOut, Upload, Users, MapPin } from 'lucide-react';

interface DashboardProps {
  onNavigate: (page: 'location' | 'submissions' | 'admin-upload' | 'admin-incharges' | 'admin-user-create') => void;
}

export default function Dashboard({ onNavigate }: DashboardProps) {
  const { user, logout } = useAuth();
  const isAdmin = user?.role === 'admin';
  const area = user && !isAdmin ? getZoneDistrictAssembly(user) : null;

  return (
    <div className="min-h-screen bg-gradient-to-br from-orange-50 to-amber-50">
      <div className="max-w-4xl mx-auto p-4 py-8">
        <div className="bg-white rounded-2xl shadow-xl p-8">
          <div className="flex items-center justify-between mb-8">
            <div>
              <h1 className="text-3xl font-bold text-gray-900 mb-2">Dashboard</h1>
              <p className="text-gray-600">Welcome, {user?.name}{isAdmin ? ' (Admin)' : ''}</p>
            </div>
            <div className="flex items-center gap-3">
              <div className="bg-orange-100 p-3 rounded-full">
                <User className="h-6 w-6 text-orange-600" />
              </div>
            </div>
          </div>

          {area && (
            <div className="mb-8 rounded-xl border border-gray-200 bg-gradient-to-br from-stone-50 to-orange-50/40 p-5">
              <div className="flex items-center gap-2 text-gray-700 font-semibold mb-3">
                <MapPin className="h-5 w-5 text-orange-600 shrink-0" />
                <span>Aapka area</span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 text-sm">
                <div>
                  <p className="text-xs uppercase tracking-wide text-gray-500 mb-1">Zone</p>
                  <p className="text-gray-900 font-medium">{area.zone}</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-gray-500 mb-1">District</p>
                  <p className="text-gray-900 font-medium">{area.district}</p>
                </div>
                <div>
                  <p className="text-xs uppercase tracking-wide text-gray-500 mb-1">Assembly (AC)</p>
                  <p className="text-gray-900 font-medium">{area.assembly}</p>
                </div>
              </div>
            </div>
          )}

          <div className={`grid grid-cols-1 ${isAdmin ? 'md:grid-cols-2' : 'md:grid-cols-2'} gap-6 mb-8`}>
            {!isAdmin && (
              <button
                onClick={() => onNavigate('location')}
                className="bg-gradient-to-br from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white p-8 rounded-xl shadow-lg transition-all transform hover:scale-105 flex flex-col items-center gap-4"
              >
                <PlusCircle className="h-16 w-16" />
                <span className="text-xl font-semibold">New Entry</span>
                <span className="text-sm text-orange-100">Register new Sakhi</span>
              </button>
            )}

            <button
              onClick={() => onNavigate('submissions')}
              className="bg-gradient-to-br from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white p-8 rounded-xl shadow-lg transition-all transform hover:scale-105 flex flex-col items-center gap-4"
            >
              <List className="h-16 w-16" />
              <span className="text-xl font-semibold">{isAdmin ? 'All Submissions' : 'My Submissions'}</span>
              <span className="text-sm text-amber-100">{isAdmin ? 'View all users entries' : 'View all entries'}</span>
            </button>

            {isAdmin && (
              <button
                onClick={() => onNavigate('admin-incharges')}
                className="bg-gradient-to-br from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 text-white p-8 rounded-xl shadow-lg transition-all transform hover:scale-105 flex flex-col items-center gap-4"
              >
                <Users className="h-16 w-16" />
                <span className="text-xl font-semibold">Incharge Management</span>
                <span className="text-sm text-emerald-100">Upload sheet + auto users</span>
              </button>
            )}

            {isAdmin && (
              <button
                onClick={() => onNavigate('admin-upload')}
                className="bg-gradient-to-br from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white p-8 rounded-xl shadow-lg transition-all transform hover:scale-105 flex flex-col items-center gap-4"
              >
                <Upload className="h-16 w-16" />
                <span className="text-xl font-semibold">Upload Locations CSV</span>
                <span className="text-sm text-blue-100">Bulk upload 20k+ records</span>
              </button>
            )}
          </div>

          <div className="border-t pt-6">
            <button
              onClick={logout}
              className="flex items-center gap-3 text-red-600 hover:text-red-700 transition-colors px-4 py-2 rounded-lg hover:bg-red-50"
            >
              <LogOut className="h-5 w-5" />
              <span className="font-medium">Logout</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
