import React, { useState, useEffect } from 'react';
import { Link } from 'react-router-dom';
import { usersApi } from '../../../api/users';
import { useAuth } from '../../../auth/AuthContext';
import { getStaggerDelay, MOTION } from '../../../lib/motion';
import { CreateSchoolDrawer } from '../../../components/schools/CreateSchoolDrawer';
import { EditSchoolModal } from '../../../components/schools/EditSchoolModal';
import { CreateUserDrawer } from '../../../components/users/CreateUserDrawer';
import { UpdateUserModal } from '../../../components/users/UpdateUserModal';
import { BulkImportModal } from '../../../components/schools/BulkImportModal';
import { SchoolFeaturePolicyModal } from '../../../components/schools/SchoolFeaturePolicyModal';
import { ShieldCheck, Search, Edit2, Building2, Loader2, X, Users as UsersIcon, FileSpreadsheet, ShieldAlert, UserPlus, Database, UploadCloud, Sparkles, Cpu, Gauge, SlidersHorizontal } from 'lucide-react';
import type { User, School, UserStats } from '../../../types';
import { Pagination } from '../../../components/ui/pagination';
import { SkeletonRoleDeck, SkeletonRoster } from '../../../components/ui/skeleton';
import { SuperAdminAuditLogViewer } from '../../../components/audit/SuperAdminAuditLogViewer';
import { SuperAdminAIQuotaMeter } from '../../../components/ai-quota/SuperAdminAIQuotaMeter';
import { DemoAccountsCard } from '../../../components/dashboards/DemoAccountsCard';
import { SHOW_SLM_BENCHMARKS_UI } from '../../../constants/features';

export const SuperAdminDashboardMobile: React.FC = () => {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [totalUsersCount, setTotalUsersCount] = useState<number>(0);
  const [currentPage, setCurrentPage] = useState<number>(1);
  const pageSize = 10;
  const [schools, setSchools] = useState<School[]>([]);
  const [activeTab, setActiveTab] = useState<'accounts' | 'schools' | 'demos' | 'ai-quota' | 'logs'>('accounts');
  const [isInitialLoading, setIsInitialLoading] = useState<boolean>(true);
  const [isUpdatingUsers, setIsUpdatingUsers] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [roleFilter, setRoleFilter] = useState<string>('ALL');
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [userStats, setUserStats] = useState<UserStats | null>(null);

  // Modals state
  const [isCreateSchoolOpen, setIsCreateSchoolOpen] = useState(false);
  const [editingSchool, setEditingSchool] = useState<School | null>(null);
  const [createUserProfile, setCreateUserProfile] = useState<'qbm' | 'teacher' | null>(null);
  const [editUserId, setEditUserId] = useState<number | null>(null);
  const [bulkImportSchool, setBulkImportSchool] = useState<School | null>(null);
  const [featurePolicySchool, setFeaturePolicySchool] = useState<School | null>(null);

  // Debounce search query to server (400ms pause)
  useEffect(() => {
    const timer = setTimeout(() => {
      setSearchQuery(searchTerm);
      setCurrentPage(1);
    }, 400);
    return () => clearTimeout(timer);
  }, [searchTerm]);

  const fetchData = async () => {
    setIsUpdatingUsers(true);
    setErrorMessage(null);
    try {
      const [usersData, schoolsData, statsData] = await Promise.all([
        usersApi.getUsers({
          page: currentPage,
          page_size: pageSize,
          search: searchQuery.trim() || undefined,
          role: roleFilter !== 'ALL' ? roleFilter : undefined,
        }),
        usersApi.getSchools().catch(() => [] as School[]),
        usersApi.getUserStats().catch(() => null),
      ]);
      setUsers(usersData.results);
      setTotalUsersCount(usersData.count);
      setSchools(schoolsData);
      if (statsData) {
        setUserStats(statsData);
      }
    } catch (err: any) {
      setErrorMessage(
        err.response?.data?.detail || 'Failed to load user accounts from server.'
      );
    } finally {
      setIsInitialLoading(false);
      setIsUpdatingUsers(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [currentPage, pageSize, searchQuery, roleFilter]);

  const getRolePillClass = (role?: string) => {
    switch (role) {
      case 'Super Admin':
        return 'pill-forest';
      case 'School Admin':
        return 'pill-ember';
      case 'Teacher':
        return 'pill-ember';
      case 'Student':
        return 'pill-lime';
      case 'Data Entry Operator':
        return 'pill-forest';
      case 'Validator':
        return 'pill-grape';
      case 'DEO & Validator':
        return 'pill-lime';
      case 'Question Bank Manager':
        return 'pill-grape';
      default:
        return 'pill-muted';
    }
  };

  return (
    <div className="space-y-4 font-body pb-12">
      {/* ── Mobile Top Header ── */}
      <div className="space-y-1.5 border-b border-border pb-3">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-pill bg-surface border border-border text-[11px] font-semibold text-forest">
          <ShieldCheck className="w-3 h-3 text-forest" />
          Global Control • Mobile
        </div>
        <h1 className="font-heading font-bold text-xl text-ink tracking-tight">
          Super Admin Roster
        </h1>
        <p className="text-xs text-ink/70">
          {userStats?.total ?? totalUsersCount} accounts across {schools.length} institutions
        </p>
      </div>

      {errorMessage && (
        <div className="p-3 text-xs font-medium text-ember bg-ember/10 border border-ember/30 rounded-card">
          {errorMessage}
        </div>
      )}

      {/* ── Action Triggers Bar ── */}
      <div className="flex items-center gap-2 overflow-x-auto pb-1 no-scrollbar">
        {SHOW_SLM_BENCHMARKS_UI && (
          <Link
            to="/superadmin/benchmark-results"
            id="superadmin-mobile-slm-benchmarks-btn"
            className="px-3.5 py-2 rounded-pill bg-forest text-white text-xs font-heading font-semibold hover:bg-forest/90 transition-all flex items-center gap-1.5 shrink-0 active:scale-95 shadow-xs cursor-pointer"
          >
            <Cpu className="w-3.5 h-3.5 text-lime" />
            <span>SLM Benchmarks</span>
          </Link>
        )}

        <Link
          to="/dataset-ingestion"
          id="superadmin-mobile-dataset-ingestion-btn"
          className="px-3.5 py-2 rounded-pill border border-border bg-surface text-ink text-xs font-heading font-semibold hover:bg-surface-muted transition-all flex items-center gap-1.5 shrink-0 active:scale-95 shadow-xs cursor-pointer"
        >
          <UploadCloud className="w-3.5 h-3.5 text-forest" />
          <span>Dataset Ingestion</span>
        </Link>

        <Link
          to="/dashboard/qbm"
          id="superadmin-mobile-qbm-engine-btn"
          className="px-3.5 py-2 rounded-pill bg-[#0F766E] text-white text-xs font-heading font-semibold hover:bg-[#0F766E]/90 transition-all flex items-center gap-1.5 shrink-0 active:scale-95 shadow-xs cursor-pointer"
        >
          <Database className="w-3.5 h-3.5" />
          <span>Question Bank (QBM) Engine</span>
        </Link>

        <button
          type="button"
          id="superadmin-mobile-create-qbm-btn"
          onClick={() => setCreateUserProfile('qbm')}
          className="px-3.5 py-2 rounded-pill border border-border bg-surface text-ink text-xs font-heading font-semibold hover:bg-surface-muted transition-all flex items-center gap-1.5 shrink-0 active:scale-95 shadow-xs cursor-pointer"
        >
          <UserPlus className="w-3.5 h-3.5 text-forest" />
          <span>Add QBM Staff</span>
        </button>

        <button
          type="button"
          id="superadmin-mobile-create-school-btn"
          onClick={() => setIsCreateSchoolOpen(true)}
          className="px-3.5 py-2 rounded-pill bg-forest text-white text-xs font-heading font-semibold hover:bg-forest/90 transition-all flex items-center gap-1.5 shrink-0 active:scale-95 shadow-xs cursor-pointer"
        >
          <Building2 className="w-3.5 h-3.5" />
          <span>Add School / Coaching Class & Admin</span>
        </button>
      </div>

      {/* ── Role Count Summary Chips ── */}
      {activeTab !== 'logs' && activeTab !== 'ai-quota' && (
        <div className="grid grid-cols-2 gap-2">
          <div className="p-3 rounded-card bg-forest text-white shadow-xs flex justify-between items-center">
            <span className="text-xs font-heading font-medium">Admins</span>
            <span className="font-heading font-bold text-lg">
              {(userStats?.super_admin ?? users.filter((u) => u.role_label === 'Super Admin').length) +
               (userStats?.school_admin ?? users.filter((u) => u.role_label === 'School Admin').length)}
            </span>
          </div>
          <div className="p-3 rounded-card bg-surface border border-border shadow-xs flex justify-between items-center">
            <span className="text-xs font-heading font-medium text-ink/80">Teachers</span>
            <span className="font-heading font-bold text-lg text-ink">
              {userStats?.teacher ?? users.filter((u) => u.role_label === 'Teacher').length}
            </span>
          </div>
        </div>
      )}

      {/* ── View Mode Switcher (Accounts vs Schools vs Demos vs AI Quota vs Logs) ── */}
      <div className="flex items-center gap-1 overflow-x-auto no-scrollbar p-1 bg-surface-muted rounded-pill border border-border">
        <button
          type="button"
          onClick={() => setActiveTab('accounts')}
          className={`flex-1 min-w-[74px] py-1.5 px-2 rounded-pill text-[10px] sm:text-[11px] font-heading font-semibold transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
            activeTab === 'accounts'
              ? 'bg-forest text-white shadow-xs'
              : 'text-ink/60 hover:text-ink'
          }`}
        >
          <UsersIcon className="w-3 h-3 shrink-0" />
          <span>Accounts</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('schools')}
          className={`flex-1 min-w-[70px] py-1.5 px-2 rounded-pill text-[10px] sm:text-[11px] font-heading font-semibold transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
            activeTab === 'schools'
              ? 'bg-forest text-white shadow-xs'
              : 'text-ink/60 hover:text-ink'
          }`}
        >
          <Building2 className="w-3 h-3 shrink-0" />
          <span>Schools</span>
        </button>

        <button
          type="button"
          id="mobile-tab-demos-btn"
          onClick={() => setActiveTab('demos')}
          className={`flex-1 min-w-[68px] py-1.5 px-2 rounded-pill text-[10px] sm:text-[11px] font-heading font-semibold transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
            activeTab === 'demos'
              ? 'bg-forest text-white shadow-xs'
              : 'text-ink/60 hover:text-ink'
          }`}
        >
          <Sparkles className="w-3 h-3 text-forest shrink-0" />
          <span>Demos</span>
        </button>

        <button
          type="button"
          id="mobile-tab-ai-quota-btn"
          onClick={() => setActiveTab('ai-quota')}
          className={`flex-1 min-w-[72px] py-1.5 px-2 rounded-pill text-[10px] sm:text-[11px] font-heading font-semibold transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
            activeTab === 'ai-quota'
              ? 'bg-forest text-white shadow-xs'
              : 'text-ink/60 hover:text-ink'
          }`}
        >
          <Gauge className={`w-3 h-3 shrink-0 ${activeTab === 'ai-quota' ? 'text-lime' : 'text-forest'}`} />
          <span>AI Quota</span>
        </button>

        <button
          type="button"
          onClick={() => setActiveTab('logs')}
          className={`flex-1 min-w-[60px] py-1.5 px-2 rounded-pill text-[10px] sm:text-[11px] font-heading font-semibold transition-all flex items-center justify-center gap-1 whitespace-nowrap ${
            activeTab === 'logs'
              ? 'bg-forest text-white shadow-xs'
              : 'text-ink/60 hover:text-ink'
          }`}
        >
          <ShieldAlert className="w-3 h-3 text-ember shrink-0" />
          <span>Logs</span>
        </button>
      </div>

      {activeTab === 'logs' && <SuperAdminAuditLogViewer />}

      {activeTab === 'ai-quota' && <SuperAdminAIQuotaMeter variant="mobile" />}

      {activeTab === 'demos' && <DemoAccountsCard variant="mobile" />}

      {activeTab === 'schools' && (
        <div className="space-y-2.5">
          <div className="flex items-center justify-between text-xs text-ink/60 px-1 font-mono">
            <span>SCHOOLS & COACHING CLASSES ({schools.length})</span>
            <button
              type="button"
              onClick={() => setIsCreateSchoolOpen(true)}
              className="text-forest font-semibold text-[11px] hover:underline cursor-pointer"
            >
              + Add Organization
            </button>
          </div>

          {schools.map((s) => (
            <div
              key={s.id}
              className="p-3.5 rounded-card bg-surface border border-border shadow-xs space-y-2"
            >
              <div className="flex items-center justify-between">
                <span className="font-heading font-semibold text-xs text-ink truncate">
                  {s.name}
                </span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    id={`mobile-import-school-${s.id}`}
                    onClick={() => setBulkImportSchool(s)}
                    className="p-1 rounded-sm text-ink/60 hover:text-forest hover:bg-forest/10 transition-colors cursor-pointer"
                    title="Excel Bulk Import (Students / Teachers)"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5 text-forest" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setFeaturePolicySchool(s)}
                    className="p-1 rounded-sm text-ink/60 hover:text-ember hover:bg-ember/10 transition-colors cursor-pointer"
                    title="School Feature Controls (Upload Material & Exam Security)"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5 text-ember" />
                  </button>
                  <button
                    type="button"
                    id={`mobile-edit-school-${s.id}`}
                    onClick={() => setEditingSchool(s)}
                    className="p-1 rounded-sm text-ink/60 hover:text-forest hover:bg-forest/10 transition-colors cursor-pointer"
                    title="Edit Quotas and Q-Bank Access"
                  >
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <span className="font-mono text-[10px] text-ink/50 bg-bg px-1.5 py-0.5 rounded-sm">
                    #{s.id}
                  </span>
                </div>
              </div>
              <div className="flex items-center gap-2 text-[11px] text-ink/65 font-mono">
                <span>Board: {s.config?.board || 'Standard'}</span>
                <span>•</span>
                <span>{s.config?.curriculum || 'NCERT'}</span>
              </div>
              <div className="flex flex-wrap items-center gap-1.5 pt-1">
                <span className="pill text-[10px] bg-forest/10 text-forest border border-forest/20">
                  Students: {s.student_count ?? 0} / {s.max_students ?? 500}
                </span>
                <span className="pill text-[10px] bg-grape/10 text-grape border border-grape/20">
                  Teachers: {s.teacher_count ?? 0} / {s.max_teachers ?? 50}
                </span>
                <span
                  className={`pill text-[10px] ${
                    s.question_bank_enabled
                      ? 'bg-sky-500/10 text-sky-700 border border-sky-500/20 font-medium'
                      : 'bg-ink/5 text-ink/45 border border-border'
                  }`}
                >
                  Q-Bank: {s.question_bank_enabled ? 'Active' : 'Disabled'}
                </span>
              </div>
            </div>
          ))}

          {schools.length === 0 && (
            <div className="p-6 text-center text-xs text-ink/50 italic bg-surface rounded-card border border-border">
              No registered schools found.
            </div>
          )}
        </div>
      )}

      {activeTab === 'accounts' && (
        <>
          {/* Quick Demo Access Bar on mobile */}
          <div className="p-2.5 rounded-card bg-forest/5 border border-forest/15 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="w-3.5 h-3.5 text-forest shrink-0" />
              <span className="text-[11px] text-ink/80 font-medium">Demonstration Sandboxes</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('demos')}
              className="px-2.5 py-1 rounded-pill bg-forest text-white text-[10px] font-heading font-semibold hover:bg-forest/90 transition-colors cursor-pointer shrink-0"
            >
              Open Demos
            </button>
          </div>

          {/* ── Search & Filter Controls ── */}
          <div className="space-y-2 pt-1">
            <div className="relative">
              {isUpdatingUsers ? (
                <Loader2 className="w-4 h-4 text-forest animate-spin absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              ) : (
                <Search className="w-4 h-4 text-ink/40 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              )}
              <input
                type="text"
                placeholder="Search by username, email, school..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="w-full pl-9 pr-8 py-2 rounded-card border border-border bg-surface text-xs text-ink placeholder:text-ink/40 focus:outline-none focus:border-forest transition-colors"
              />
              {searchTerm && (
                <button
                  type="button"
                  onClick={() => {
                    setSearchTerm('');
                    setSearchQuery('');
                    setCurrentPage(1);
                  }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 rounded-full text-ink/40 hover:text-ink hover:bg-surface-muted transition-colors cursor-pointer"
                  title="Clear search"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Horizontal scrollable role filter chips */}
            <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar text-xs">
              {[
                'ALL',
                'Super Admin',
                'School Admin',
                'Teacher',
                'Student',
                'Question Bank Manager',
                'Data Entry Operator',
                'Validator',
                'DEO & Validator',
              ].map((role) => (
                <button
                  key={role}
                  onClick={() => {
                    setRoleFilter(role);
                    setCurrentPage(1);
                  }}
                  className={`px-3 py-1.5 rounded-pill font-heading text-xs whitespace-nowrap transition-all active:scale-95 ${
                    roleFilter === role
                      ? 'bg-ink text-white font-semibold'
                      : 'bg-surface border border-border text-ink/70 hover:text-ink'
                  }`}
                >
                  {role === 'ALL' ? 'All Roles' : role}
                </button>
              ))}
            </div>
          </div>

          {isInitialLoading && (
            <div className="space-y-3" aria-label="Loading mobile dashboard skeleton">
              <SkeletonRoleDeck />
              <SkeletonRoster count={5} />
            </div>
          )}

          {/* ── Single-Column Feed of Accounts ── */}
          {!isInitialLoading && (
            <div className={`space-y-2.5 transition-opacity duration-150 ${isUpdatingUsers ? 'opacity-60' : 'opacity-100'}`}>
              <div className="flex items-center justify-between text-xs text-ink/60 px-1 font-mono">
                <span>ACCOUNTS ({totalUsersCount})</span>
              </div>

              {users.length === 0 ? (
                <div className="p-8 text-center bg-surface border border-border rounded-card space-y-2">
                  <span className="font-heading font-semibold text-sm text-ink block">
                    No accounts match your criteria.
                  </span>
                  <p className="text-xs text-ink/50">
                    {searchTerm || roleFilter !== 'ALL'
                      ? 'Try clearing your search or filter.'
                      : 'No accounts recorded yet.'}
                  </p>
                  {(searchTerm || roleFilter !== 'ALL') && (
                    <button
                      type="button"
                      onClick={() => {
                        setSearchTerm('');
                        setSearchQuery('');
                        setRoleFilter('ALL');
                        setCurrentPage(1);
                      }}
                      className="mt-1 px-3 py-1 rounded-pill text-xs font-heading font-semibold bg-forest text-white"
                    >
                      Clear Filters
                    </button>
                  )}
                </div>
              ) : (
                users.map((u, idx) => (
                  <div
                    key={u.id}
                    style={getStaggerDelay(idx, true)}
                    className={`animate-card-enter p-3.5 rounded-card bg-surface border border-border shadow-xs space-y-2.5 ${MOTION.touch.card.className}`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="font-heading font-bold text-sm text-ink flex items-center gap-1.5">
                          <span>{u.username}</span>
                          {currentUser && (currentUser.id === u.id || (currentUser.username && u.username && currentUser.username.toLowerCase() === u.username.toLowerCase())) && (
                            <span className="px-1.5 py-0.2 rounded-pill bg-forest/15 border border-forest/30 text-forest text-[9px] font-bold">
                              You
                            </span>
                          )}
                        </div>
                        {u.email && (
                          <div className="text-[11px] text-ink/60 font-mono">{u.email}</div>
                        )}
                        {u.mobile_number && (
                          <div className="text-[11px] text-forest font-mono font-medium">{u.mobile_number}</div>
                        )}
                      </div>
                      <span className={`pill text-[10px] py-0.5 px-2 ${getRolePillClass(u.role_label)}`}>
                        {u.role_label || 'User'}
                      </span>
                    </div>

                    <div className="flex items-center justify-between pt-2 border-t border-border/50 text-[11px]">
                      <span className="truncate max-w-[170px] text-ink/60">
                        {u.school_name ? `🏫 ${u.school_name}` : 'Global Tenant'}
                      </span>
                      <button
                        type="button"
                        id={`mobile-edit-user-${u.id}`}
                        onClick={() => setEditUserId(u.id)}
                        className="px-3 py-1 rounded-pill border border-border bg-bg text-ink font-heading font-semibold text-xs flex items-center gap-1 active:scale-95 transition-transform cursor-pointer"
                      >
                        <Edit2 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                    </div>
                  </div>
                ))
              )}

              {/* Mobile Pagination */}
              <Pagination
                currentPage={currentPage}
                totalCount={totalUsersCount}
                pageSize={pageSize}
                onPageChange={setCurrentPage}
                itemName="accounts"
              />
            </div>
          )}
        </>
      )}

      {/* Modals & Drawers */}
      <CreateSchoolDrawer
        isOpen={isCreateSchoolOpen}
        onClose={() => setIsCreateSchoolOpen(false)}
        onSchoolCreated={() => fetchData()}
      />

      <EditSchoolModal
        school={editingSchool}
        isOpen={editingSchool !== null}
        onClose={() => setEditingSchool(null)}
        onSchoolUpdated={() => fetchData()}
      />

      {createUserProfile && (
        <CreateUserDrawer
          isOpen={true}
          targetProfile={createUserProfile}
          onClose={() => setCreateUserProfile(null)}
          onUserCreated={() => fetchData()}
        />
      )}

      <UpdateUserModal
        userId={editUserId}
        isOpen={editUserId !== null}
        onClose={() => setEditUserId(null)}
        onUserUpdated={() => fetchData()}
      />

      <SchoolFeaturePolicyModal
        isOpen={featurePolicySchool !== null}
        onClose={() => setFeaturePolicySchool(null)}
        schoolId={featurePolicySchool?.id}
        schoolName={featurePolicySchool?.name}
      />

      <BulkImportModal
        isOpen={bulkImportSchool !== null}
        onClose={() => setBulkImportSchool(null)}
        schoolId={bulkImportSchool?.id}
        schoolName={bulkImportSchool?.name}
        initialRole="student"
        onSuccess={() => fetchData()}
      />
    </div>
  );
};
