import { BarChart3, List, Upload, UserPlus, Users, Vote } from 'lucide-react';
import type { AdminNavPage } from './AdminLayout';

interface AdminHomeProps {
  onNavigate: (page: AdminNavPage) => void;
}

export default function AdminHome({ onNavigate }: AdminHomeProps) {
  return (
    <div className="max-w-4xl mx-auto">
      <div className="bg-white rounded-2xl shadow-xl p-8 mb-8">
        <h1 className="text-3xl font-bold text-gray-900 mb-2">Dashboard</h1>
        <p className="text-gray-600">Welcome — use the sidebar to open each section.</p>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
        <button
          type="button"
          onClick={() => onNavigate('submissions')}
          className="bg-gradient-to-br from-amber-500 to-amber-600 hover:from-amber-600 hover:to-amber-700 text-white p-6 rounded-xl shadow-lg text-left transition-all"
        >
          <List className="h-10 w-10 mb-3 opacity-90" />
          <span className="block font-semibold text-lg">All Submissions</span>
          <span className="text-sm text-amber-100">View all entries</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('admin-incharges')}
          className="bg-gradient-to-br from-emerald-500 to-emerald-600 hover:from-emerald-600 hover:to-emerald-700 text-white p-6 rounded-xl shadow-lg text-left transition-all"
        >
          <Users className="h-10 w-10 mb-3 opacity-90" />
          <span className="block font-semibold text-lg">Incharge Management</span>
          <span className="text-sm text-emerald-100">Upload sheet + auto users</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('admin-user-create')}
          className="bg-gradient-to-br from-orange-500 to-orange-600 hover:from-orange-600 hover:to-orange-700 text-white p-6 rounded-xl shadow-lg text-left transition-all"
        >
          <UserPlus className="h-10 w-10 mb-3 opacity-90" />
          <span className="block font-semibold text-lg">User Create</span>
          <span className="text-sm text-orange-100">Manual user create only</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('admin-voter-upload')}
          className="bg-gradient-to-br from-violet-500 to-violet-600 hover:from-violet-600 hover:to-violet-700 text-white p-6 rounded-xl shadow-lg text-left transition-all"
        >
          <Vote className="h-10 w-10 mb-3 opacity-90" />
          <span className="block font-semibold text-lg">Voter List Upload</span>
          <span className="text-sm text-violet-100">Electoral roll CSV (alag module)</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('admin-voter-summary')}
          className="bg-gradient-to-br from-fuchsia-500 to-fuchsia-600 hover:from-fuchsia-600 hover:to-fuchsia-700 text-white p-6 rounded-xl shadow-lg text-left transition-all"
        >
          <BarChart3 className="h-10 w-10 mb-3 opacity-90" />
          <span className="block font-semibold text-lg">Voter summary</span>
          <span className="text-sm text-fuchsia-100">Assembly & booth counts</span>
        </button>
        <button
          type="button"
          onClick={() => onNavigate('admin-upload')}
          className="bg-gradient-to-br from-blue-500 to-blue-600 hover:from-blue-600 hover:to-blue-700 text-white p-6 rounded-xl shadow-lg text-left transition-all"
        >
          <Upload className="h-10 w-10 mb-3 opacity-90" />
          <span className="block font-semibold text-lg">Locations CSV</span>
          <span className="text-sm text-blue-100">Bulk upload 20k+ records</span>
        </button>
      </div>
    </div>
  );
}
