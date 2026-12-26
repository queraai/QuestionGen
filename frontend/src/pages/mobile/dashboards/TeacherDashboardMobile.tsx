import React, { useState, useEffect, useCallback } from 'react';
import { Link } from 'react-router-dom';
import { useAuth } from '../../../auth/AuthContext';
import { papersApi } from '../../../api/papers';
import { usersApi } from '../../../api/users';
import type { Paper, User, Delivery } from '../../../types';
import { getDeliveryResultsPath, groupDeliveriesByBatch } from '../../../lib/groupDeliveries';
import { getStaggerDelay, MOTION } from '../../../lib/motion';
import { CreateUserDrawer } from '../../../components/users/CreateUserDrawer';
import { CustomSelect } from '../../../components/ui/custom-select';
import { UpdateUserModal } from '../../../components/users/UpdateUserModal';
import { ProficiencyBadge } from '../../../components/users/ProficiencyBadge';
import { BulkTierToolbar } from '../../../components/users/BulkTierToolbar';
import { StudentProgressionStatusChips } from '../../../components/users/StudentProgressionStatusChips';
import { StudentProgressionModal } from '../../../components/users/StudentProgressionModal';
import { canEditUser } from '../../../utils/userPermissions';
import {
  FilePlus,
  Sparkles,
  ChevronRight,
  Clock,
  Plus,
  Edit2,
  Users,
  Trash2,
  Lock,
  AlertCircle,
  X,
  Search,
  SlidersHorizontal,
  RotateCcw,
  TrendingUp,
  ArrowUpDown,
} from 'lucide-react';
import { useTeacherMyClass } from '../../../hooks/useTeacherMyClass';
import { sortStudentsByMyClass } from '../../../utils/studentSort';
import {
  SkeletonPaperGrid,
  SkeletonDeliveriesList,
  SkeletonCompactList,
} from '../../../components/ui/skeleton';
import { TeacherClassesSection } from '../../../components/teachers/TeacherClassesSection';
import { Pagination } from '../../../components/ui/pagination';
import { useToast } from '../../../context/ToastContext';

export const TeacherDashboardMobile: React.FC = () => {
  const { user: currentUser } = useAuth();
  const toast = useToast();
  const [papers, setPapers] = useState<Paper[]>([]);
  const [deliveries, setDeliveries] = useState<Delivery[]>([]);
  const [students, setStudents] = useState<User[]>([]);
  const [isLoadingPapers, setIsLoadingPapers] = useState<boolean>(true);
  const [isLoadingDeliveries, setIsLoadingDeliveries] = useState<boolean>(true);
  const [isLoadingStudents, setIsLoadingStudents] = useState<boolean>(true);

  const [studentsError, setStudentsError] = useState<string | null>(null);

  // Paper deletion states
  const [paperToDelete, setPaperToDelete] = useState<Paper | null>(null);
  const [isDeletingPaper, setIsDeletingPaper] = useState<boolean>(false);
  const [deletePaperError, setDeletePaperError] = useState<string | null>(null);

  // Pagination states
  const [papersPage, setPapersPage] = useState<number>(1);
  const PAPERS_PER_PAGE = 3; // 3 papers per page on mobile

  const [deliveriesPage, setDeliveriesPage] = useState<number>(1);
  const DELIVERIES_PER_PAGE = 4; // 4 deliveries per page on mobile

  const [studentsPage, setStudentsPage] = useState<number>(1);
  const STUDENTS_PER_PAGE = 5; // 5 students per page on mobile

  // Filter & Search states
  const [isPapersFilterOpen, setIsPapersFilterOpen] = useState(false);
  const [papersSearch, setPapersSearch] = useState('');
  const [papersSubjectFilter, setPapersSubjectFilter] = useState('ALL');
  const [papersSortOrder, setPapersSortOrder] = useState<'NEWEST' | 'OLDEST' | 'TITLE'>('NEWEST');

  const [isDeliveriesFilterOpen, setIsDeliveriesFilterOpen] = useState(false);
  const [deliveriesSearch, setDeliveriesSearch] = useState('');
  const [deliveriesModeFilter, setDeliveriesModeFilter] = useState<'ALL' | 'ONLINE' | 'PRINT'>('ALL');

  const [isStudentsFilterOpen, setIsStudentsFilterOpen] = useState(false);
  const [studentsSearch, setStudentsSearch] = useState('');
  const [sortByMyClass, setSortByMyClass] = useState(false);
  const { myClassIds, myClassLabel, hasMyClass } = useTeacherMyClass(currentUser);

  // Extract distinct subjects from papers
  const distinctPaperSubjects = React.useMemo(() => {
    const subs = new Set<string>();
    papers.forEach((p) => {
      if (p.subjects && Array.isArray(p.subjects)) {
        p.subjects.forEach((s) => subs.add(s));
      }
    });
    return Array.from(subs).sort();
  }, [papers]);

  const hasActivePapersFilter = Boolean(papersSearch.trim() || papersSubjectFilter !== 'ALL' || papersSortOrder !== 'NEWEST');
  const hasActiveDeliveriesFilter = Boolean(deliveriesSearch.trim() || deliveriesModeFilter !== 'ALL');
  const hasActiveStudentsFilter = Boolean(studentsSearch.trim());

  const resetPapersFilters = () => {
    setPapersSearch('');
    setPapersSubjectFilter('ALL');
    setPapersSortOrder('NEWEST');
    setPapersPage(1);
  };

  const resetDeliveriesFilters = () => {
    setDeliveriesSearch('');
    setDeliveriesModeFilter('ALL');
    setDeliveriesPage(1);
  };

  // Filtered & Sorted Papers
  const filteredPapers = React.useMemo(() => {
    let result = [...papers];
    if (papersSearch.trim()) {
      const q = papersSearch.toLowerCase();
      result = result.filter((p) =>
        (p.title || '').toLowerCase().includes(q) ||
        (p.chapter_title || '').toLowerCase().includes(q) ||
        String(p.id).includes(q)
      );
    }
    if (papersSubjectFilter !== 'ALL') {
      result = result.filter((p) => p.subjects && p.subjects.includes(papersSubjectFilter));
    }
    if (papersSortOrder === 'NEWEST') {
      result.sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
    } else if (papersSortOrder === 'OLDEST') {
      result.sort((a, b) => new Date(a.created_at).getTime() - new Date(b.created_at).getTime());
    } else if (papersSortOrder === 'TITLE') {
      result.sort((a, b) => (a.title || '').localeCompare(b.title || ''));
    }
    return result;
  }, [papers, papersSearch, papersSubjectFilter, papersSortOrder]);

  // Filtered Deliveries
  const filteredDeliveries = React.useMemo(() => {
    let result = [...deliveries];
    if (deliveriesSearch.trim()) {
      const q = deliveriesSearch.toLowerCase();
      result = result.filter((d) =>
        (d.paper_title || '').toLowerCase().includes(q) ||
        (d.version_label || '').toLowerCase().includes(q) ||
        (d.proficiency_label || '').toLowerCase().includes(q) ||
        (d.target_class_name || '').toLowerCase().includes(q) ||
        String(d.id).includes(q)
      );
    }
    if (deliveriesModeFilter !== 'ALL') {
      result = result.filter((d) => d.mode === deliveriesModeFilter);
    }
    return result;
  }, [deliveries, deliveriesSearch, deliveriesModeFilter]);

  // Filtered Students
  const filteredStudents = React.useMemo(() => {
    let result = students;
    if (studentsSearch.trim()) {
      const q = studentsSearch.toLowerCase();
      result = students.filter((s) => {
        const name = `${s.first_name || ''} ${s.last_name || ''}`.toLowerCase();
        const username = (s.username || '').toLowerCase();
        const email = (s.email || '').toLowerCase();
        const clsName = (s.class_section_name || '').toLowerCase();
        return name.includes(q) || username.includes(q) || email.includes(q) || clsName.includes(q);
      });
    }
    return sortByMyClass ? sortStudentsByMyClass(result, myClassIds) : result;
  }, [students, studentsSearch, sortByMyClass, myClassIds]);

  const paginatedPapers = React.useMemo(() => {
    const start = (papersPage - 1) * PAPERS_PER_PAGE;
    return filteredPapers.slice(start, start + PAPERS_PER_PAGE);
  }, [filteredPapers, papersPage]);

  const groupedDeliveries = React.useMemo(
    () => groupDeliveriesByBatch(filteredDeliveries),
    [filteredDeliveries]
  );

  const paginatedDeliveries = React.useMemo(() => {
    const start = (deliveriesPage - 1) * DELIVERIES_PER_PAGE;
    return groupedDeliveries.slice(start, start + DELIVERIES_PER_PAGE);
  }, [groupedDeliveries, deliveriesPage]);

  const paginatedStudents = React.useMemo(() => {
    const start = (studentsPage - 1) * STUDENTS_PER_PAGE;
    return filteredStudents.slice(start, start + STUDENTS_PER_PAGE);
  }, [filteredStudents, studentsPage]);

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(filteredPapers.length / PAPERS_PER_PAGE));
    if (papersPage > maxPage) setPapersPage(1);
  }, [filteredPapers.length, papersPage]);

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(groupedDeliveries.length / DELIVERIES_PER_PAGE));
    if (deliveriesPage > maxPage) setDeliveriesPage(1);
  }, [groupedDeliveries.length, deliveriesPage]);

  useEffect(() => {
    const maxPage = Math.max(1, Math.ceil(filteredStudents.length / STUDENTS_PER_PAGE));
    if (studentsPage > maxPage) setStudentsPage(1);
  }, [filteredStudents.length, studentsPage]);

  // Modal / Drawer state
  const [isCreateStudentOpen, setIsCreateStudentOpen] = useState(false);
  const [editUserId, setEditUserId] = useState<number | null>(null);
  const [progressionStudentId, setProgressionStudentId] = useState<number | null>(null);
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);

  const toggleStudentSelect = (id: number) => {
    setSelectedStudentIds((prev) =>
      prev.includes(id) ? prev.filter((sid) => sid !== id) : [...prev, id]
    );
  };

  const fetchStudents = useCallback(async () => {
    setIsLoadingStudents(true);
    setStudentsError(null);
    try {
      const data = await usersApi.getAllUsers({ role: 'Student' });
      setStudents(data);
    } catch (err: any) {
      console.error('Failed to load students:', err);
      setStudentsError(err.response?.data?.detail || 'Failed to load students.');
    } finally {
      setIsLoadingStudents(false);
    }
  }, []);

  useEffect(() => {
    const fetchPapers = async () => {
      setIsLoadingPapers(true);
      try {
        const data = await papersApi.getPapers();
        setPapers(data);
      } catch (err: any) {
        console.error('Failed to load papers:', err);
      } finally {
        setIsLoadingPapers(false);
      }
    };

    const fetchDeliveries = async () => {
      setIsLoadingDeliveries(true);
      try {
        const data = await papersApi.getDeliveries();
        setDeliveries(data);
      } catch (err: any) {
        console.error('Failed to load deliveries:', err);
      } finally {
        setIsLoadingDeliveries(false);
      }
    };

    fetchPapers();
    fetchDeliveries();
    fetchStudents();
  }, [fetchStudents]);

  const handleDeletePaper = async () => {
    if (!paperToDelete) return;
    setIsDeletingPaper(true);
    setDeletePaperError(null);
    try {
      await papersApi.deletePaper(paperToDelete.id);
      setPapers((prev) => prev.filter((p) => p.id !== paperToDelete.id));
      toast.success(`Paper "${paperToDelete.title}" was deleted successfully.`);
      setPaperToDelete(null);
    } catch (err: any) {
      const msg = err.response?.data?.detail || 'Failed to delete paper. Please try again.';
      setDeletePaperError(msg);
      toast.error(msg);
    } finally {
      setIsDeletingPaper(false);
    }
  };

  return (
    <div className="space-y-5 font-body">
      {/* ── Top Header ── */}
      <div className="space-y-1.5 border-b border-border pb-3">
        <div className="inline-flex items-center gap-1.5 px-2.5 py-0.5 rounded-pill bg-surface border border-border text-[11px] font-semibold text-forest">
          <Sparkles className="w-3 h-3 text-forest" />
          Academic Examination Studio
        </div>
        <h1 className="font-heading font-bold text-2xl text-ink tracking-tight">
          Teacher Studio
        </h1>
        <p className="text-xs text-ink/70">
          Design curriculum papers, configure Bloom's taxonomy, and review submissions.
        </p>
      </div>

      {/* ── Single Prominent Condensed Headline Stat Block ── */}
      <div className="p-4 rounded-card bg-surface border border-border shadow-card space-y-3">
        <div className="flex items-baseline justify-between">
          <div className="flex items-baseline gap-2">
            <span className="font-heading font-bold text-4xl text-forest tracking-tight">
              {papers.length}
            </span>
            <span className="font-heading font-semibold text-sm text-ink/80">
              Question Papers Created
            </span>
          </div>
          <span className="pill pill-grape text-xs">
            {deliveries.length} Deliveries
          </span>
        </div>

        <div className="flex items-center justify-between pt-2 border-t border-border/60 text-xs text-ink/70">
          <span>{students.length} Students in Cohort</span>
          <span className="font-mono text-[11px] text-forest font-semibold">
            {papers.filter((p) => p.status === 'FINALIZED').length} Finalized
          </span>
        </div>
      </div>

      {/* ── Primary Action: + Create New Paper ── */}
      <Link
        to="/papers/new"
        id="mobile-create-paper-btn"
        className="w-full py-3.5 px-4 rounded-pill bg-forest text-white font-heading font-semibold text-sm hover:bg-forest/90 active:scale-95 transition-all shadow-sm flex items-center justify-center gap-2 min-h-[48px] cursor-pointer"
      >
        <FilePlus className="w-4 h-4" />
        <span>Create New Paper</span>
      </Link>

      {/* ── Academic Classes & Teaching Scope (Grape Block) ── */}
      <TeacherClassesSection compact={true} />

      {/* ── Question Papers Feed (Most Important Content First) ── */}
      <div className="space-y-3">
        <div className="flex items-center justify-between text-xs text-ink/60 px-1 font-mono">
          <span>CURRICULUM PAPERS ({filteredPapers.length !== papers.length ? `${filteredPapers.length}/${papers.length}` : `${papers.length}`})</span>
          <button
            type="button"
            onClick={() => setIsPapersFilterOpen(!isPapersFilterOpen)}
            className={`px-2.5 py-1 rounded-pill border transition-all flex items-center gap-1 text-[11px] font-heading cursor-pointer min-h-[36px] ${
              isPapersFilterOpen || hasActivePapersFilter
                ? 'border-forest bg-forest/10 text-forest font-semibold'
                : 'border-border bg-surface text-ink/70'
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Filter</span>
            {hasActivePapersFilter && <span className="w-1.5 h-1.5 rounded-full bg-forest" />}
          </button>
        </div>

        {/* Mobile Micro-Toolbar for Papers */}
        {isPapersFilterOpen && (
          <div className="p-3 bg-surface border border-forest/30 rounded-card shadow-xs space-y-2.5 animate-fade-in text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink/40 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={papersSearch}
                onChange={(e) => {
                  setPapersSearch(e.target.value);
                  setPapersPage(1);
                }}
                placeholder="Search title or ID..."
                className="w-full pl-8 pr-7 py-2 rounded-pill bg-surface-muted/50 border border-border text-xs focus:border-forest focus:outline-none min-h-[40px]"
              />
              {papersSearch && (
                <button
                  type="button"
                  onClick={() => { setPapersSearch(''); setPapersPage(1); }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink/40 hover:text-ink cursor-pointer p-1"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="grid grid-cols-2 gap-2">
              <CustomSelect
                value={papersSubjectFilter}
                onChange={(val) => {
                  setPapersSubjectFilter(val);
                  setPapersPage(1);
                }}
                triggerClassName="px-2.5 py-1.5 rounded-pill bg-surface-muted/50 text-xs min-h-[38px]"
                options={[
                  { value: 'ALL', label: 'All Subjects' },
                  ...distinctPaperSubjects.map((sub) => ({ value: sub, label: sub })),
                ]}
              />

              <CustomSelect
                value={papersSortOrder}
                onChange={(val) => {
                  setPapersSortOrder(val as any);
                  setPapersPage(1);
                }}
                searchable={false}
                triggerClassName="px-2.5 py-1.5 rounded-pill bg-surface-muted/50 text-xs min-h-[38px]"
                options={[
                  { value: 'NEWEST', label: 'Newest First' },
                  { value: 'OLDEST', label: 'Oldest First' },
                  { value: 'TITLE', label: 'Title (A-Z)' },
                ]}
              />
            </div>

            {hasActivePapersFilter && (
              <button
                type="button"
                onClick={resetPapersFilters}
                className="w-full py-1.5 rounded-pill text-xs text-rose-600 bg-rose-50/50 hover:bg-rose-50 flex items-center justify-center gap-1 transition-colors min-h-[36px]"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset filters</span>
              </button>
            )}
          </div>
        )}



        {isLoadingPapers ? (
          <SkeletonPaperGrid count={2} />
        ) : papers.length === 0 ? (
          <div className="p-6 text-center text-xs text-ink/60 bg-surface border border-border rounded-card space-y-2">
            <p>No question papers created yet.</p>
            <Link
              to="/papers/new"
              className="inline-flex items-center text-xs font-heading font-semibold text-forest hover:underline"
            >
              Start your first paper →
            </Link>
          </div>
        ) : filteredPapers.length === 0 ? (
          <div className="p-6 text-center text-xs text-ink/60 bg-surface border border-border rounded-card space-y-2">
            <p>No question papers match your filters.</p>
            <button
              type="button"
              onClick={resetPapersFilters}
              className="text-xs text-forest font-semibold hover:underline cursor-pointer"
            >
              Clear filters
            </button>
          </div>
        ) : (
          paginatedPapers.map((p, idx) => {
            const isFinal = p.status === 'FINALIZED';
            return (
              <div
                key={p.id}
                style={getStaggerDelay(idx, true)}
                className={`animate-card-enter p-4 rounded-card bg-surface border border-border shadow-xs space-y-3 ${MOTION.touch.card.className}`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="space-y-1 min-w-0 flex-1">
                    <div className="flex items-center gap-2 flex-wrap">
                      <span className="font-mono text-[10px] text-ink/50">Paper #{p.id}</span>
                      {p.duration_minutes ? (
                        <span className="px-1.5 py-0.5 rounded text-[9px] font-mono bg-amber-50 text-amber-700 border border-amber-200">
                          ⏱ {p.duration_minutes}m
                        </span>
                      ) : null}
                    </div>
                    <h3 className="font-heading font-bold text-sm text-ink leading-snug">
                      <Link to={`/papers/${p.id}`} className="hover:text-forest transition-colors">
                        {p.title}
                      </Link>
                    </h3>
                    <div className="text-[11px] text-ink/60 font-medium flex items-center gap-1.5 flex-wrap">
                      {p.subjects && p.subjects.length > 0 ? (
                        <span>{p.subjects.join(', ')}</span>
                      ) : (
                        <span>{p.chapter_title || (p.chapter ? `Chapter #${p.chapter}` : 'General')}</span>
                      )}
                    </div>
                  </div>
                  <span
                    className={`pill text-[10px] py-0.5 px-2 shrink-0 ${
                      isFinal ? 'pill-forest' : 'pill-muted'
                    }`}
                  >
                    {isFinal ? 'Finalized' : 'Draft'}
                  </span>
                </div>

                <div className="flex items-center justify-between pt-2.5 border-t border-border/50 text-[11px]">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-ink/50">
                      {p.version_count ?? (p.versions?.length || 1)} Version{(p.version_count ?? (p.versions?.length || 1)) === 1 ? '' : 's'}
                    </span>
                    <span className="text-ink/30">•</span>
                    <span className="font-mono text-[10px] text-ink/40">
                      {new Date(p.created_at).toLocaleDateString()}
                    </span>
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      id={`mobile-delete-paper-${p.id}`}
                      onClick={() => {
                        setDeletePaperError(null);
                        setPaperToDelete(p);
                      }}
                      title={p.is_assigned ? 'Cannot delete: Paper has active deliveries' : 'Delete paper'}
                      className={`p-2 min-h-[36px] min-w-[36px] rounded-pill border transition-all flex items-center justify-center cursor-pointer active:scale-95 ${
                        p.is_assigned
                          ? 'border-border/60 bg-surface-muted/60 text-ink/40'
                          : 'border-rose-200/80 bg-rose-50/40 text-rose-600 hover:bg-rose-100 hover:border-rose-300'
                      }`}
                    >
                      {p.is_assigned ? <Lock className="w-3.5 h-3.5" /> : <Trash2 className="w-3.5 h-3.5" />}
                    </button>
                    <Link
                      to={`/papers/${p.id}`}
                      className="px-3 py-1.5 rounded-pill bg-surface-muted border border-border text-[11px] font-heading font-semibold text-forest hover:bg-forest hover:text-white transition-colors min-h-[36px] flex items-center gap-1 active:scale-95 cursor-pointer"
                    >
                      <span>Studio</span>
                      <ChevronRight className="w-3.5 h-3.5" />
                    </Link>
                  </div>
                </div>
              </div>
            );
          })
        )}

        <Pagination
          currentPage={papersPage}
          totalCount={filteredPapers.length}
          pageSize={PAPERS_PER_PAGE}
          onPageChange={setPapersPage}
          itemName="papers"
          className="mt-2"
        />
      </div>

      {/* ── Active Test Deliveries Feed ── */}
      <div className="space-y-3 pt-2">
        <div className="flex items-center justify-between text-xs text-ink/60 px-1 font-mono">
          <span>SCHEDULED DELIVERIES ({groupedDeliveries.length})</span>
          <button
            type="button"
            onClick={() => setIsDeliveriesFilterOpen(!isDeliveriesFilterOpen)}
            className={`px-2.5 py-1 rounded-pill border transition-all flex items-center gap-1 text-[11px] font-heading cursor-pointer min-h-[36px] ${
              isDeliveriesFilterOpen || hasActiveDeliveriesFilter
                ? 'border-ember bg-ember/10 text-ember font-semibold'
                : 'border-border bg-surface text-ink/70'
            }`}
          >
            <SlidersHorizontal className="w-3 h-3" />
            <span>Filter</span>
            {hasActiveDeliveriesFilter && <span className="w-1.5 h-1.5 rounded-full bg-ember" />}
          </button>
        </div>

        {/* Mobile Micro-Toolbar for Deliveries */}
        {isDeliveriesFilterOpen && (
          <div className="p-3 bg-surface border border-ember/30 rounded-card shadow-xs space-y-2.5 animate-fade-in text-xs">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink/40 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={deliveriesSearch}
                onChange={(e) => {
                  setDeliveriesSearch(e.target.value);
                  setDeliveriesPage(1);
                }}
                placeholder="Search title or ID..."
                className="w-full pl-8 pr-7 py-2 rounded-pill bg-surface-muted/50 border border-border text-xs focus:border-ember focus:outline-none min-h-[40px]"
              />
              {deliveriesSearch && (
                <button
                  type="button"
                  onClick={() => { setDeliveriesSearch(''); setDeliveriesPage(1); }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink/40 hover:text-ink cursor-pointer p-1"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>

            <div className="flex items-center gap-1 bg-surface-muted p-1 rounded-pill border border-border justify-around">
              {(['ALL', 'ONLINE', 'PRINT'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  onClick={() => {
                    setDeliveriesModeFilter(mode);
                    setDeliveriesPage(1);
                  }}
                  className={`flex-1 py-1 rounded-pill text-[11px] font-medium transition-colors min-h-[32px] cursor-pointer ${
                    deliveriesModeFilter === mode
                      ? 'bg-ember text-white shadow-xs font-semibold'
                      : 'text-ink/60 hover:text-ink'
                  }`}
                >
                  {mode === 'ALL' ? 'All' : mode === 'ONLINE' ? 'Online' : 'Print'}
                </button>
              ))}
            </div>

            {hasActiveDeliveriesFilter && (
              <button
                type="button"
                onClick={resetDeliveriesFilters}
                className="w-full py-1.5 rounded-pill text-xs text-rose-600 bg-rose-50/50 hover:bg-rose-50 flex items-center justify-center gap-1 transition-colors min-h-[36px]"
              >
                <RotateCcw className="w-3 h-3" />
                <span>Reset filters</span>
              </button>
            )}
          </div>
        )}

        {isLoadingDeliveries ? (
          <SkeletonDeliveriesList count={2} />
        ) : deliveries.length === 0 ? (
          <div className="p-4 text-center text-xs text-ink/60 bg-surface border border-border rounded-card">
            No active test deliveries. Finalize a paper to schedule one.
          </div>
        ) : filteredDeliveries.length === 0 ? (
          <div className="p-4 text-center text-xs text-ink/60 bg-surface border border-border rounded-card space-y-1">
            <p>No deliveries match your filters.</p>
            <button
              type="button"
              onClick={resetDeliveriesFilters}
              className="text-xs text-ember font-semibold hover:underline cursor-pointer"
            >
              Clear filters
            </button>
          </div>
        ) : (
          paginatedDeliveries.map((d, idx) => (
            <div
              key={d.batch_id ? `batch-${d.batch_id}` : d.id}
              style={getStaggerDelay(idx, true)}
              className={`animate-card-enter p-3.5 rounded-card bg-surface border border-border shadow-xs space-y-2 ${MOTION.touch.card.className}`}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="space-y-1 min-w-0">
                  <span className="font-heading font-bold text-xs text-ink block truncate">
                    {d._groupCount > 1 ? `Batch (${d._groupCount} Sets)` : `Delivery #${d.id}`} • {d.paper_title || 'Assessment'}
                  </span>
                  <div className="text-[11px] text-ink/60 flex flex-wrap items-center gap-1.5">
                    <Clock className="w-3 h-3 text-ink/40" />
                    <span>{d.mode} • Set {d.version_label}</span>
                    {d.target_class_name && (
                      <span className="pill pill-grape text-[10px]">
                        Class {d.target_class_name}
                      </span>
                    )}
                    {d.proficiency_tier && (
                      <ProficiencyBadge
                        tier={d.proficiency_tier}
                        label={d.proficiency_label}
                        showOrder
                        compact
                      />
                    )}
                  </div>
                </div>
                {d.mode === 'ONLINE' ? (
                  <Link
                    to={getDeliveryResultsPath(d)}
                    className="px-2.5 py-1 rounded-pill bg-surface-muted border border-border text-[11px] font-heading font-semibold text-forest hover:bg-forest hover:text-white transition-colors shrink-0"
                  >
                    {d.batch_id ? 'Results Hub →' : 'Results Roster →'}
                  </Link>
                ) : d.paper_id ? (
                  <Link
                    to={`/papers/${d.paper_id}/versions/${d.paper_version}/print`}
                    className="px-2.5 py-1 rounded-pill bg-forest text-white text-[11px] font-heading font-semibold hover:bg-forest/90 transition-colors shrink-0"
                  >
                    Print →
                  </Link>
                ) : null}
              </div>
            </div>
          ))
        )}

        <Pagination
          currentPage={deliveriesPage}
          totalCount={groupedDeliveries.length}
          pageSize={DELIVERIES_PER_PAGE}
          onPageChange={setDeliveriesPage}
          itemName="deliveries"
          className="mt-2"
        />
      </div>

      {/* ── Enrolled Students Section ── */}
      <div className="space-y-3 pt-2">
        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-ink/60 px-1 font-mono">
          <div className="flex items-center gap-1.5">
            <Users className="w-3.5 h-3.5 text-grape" />
            <span>ENROLLED STUDENTS ({filteredStudents.length !== students.length ? `${filteredStudents.length}/${students.length}` : `${students.length}`})</span>
          </div>
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setIsStudentsFilterOpen(!isStudentsFilterOpen)}
              className={`p-1.5 rounded-pill border transition-all flex items-center justify-center text-xs cursor-pointer min-h-[36px] min-w-[36px] ${
                isStudentsFilterOpen || hasActiveStudentsFilter
                  ? 'border-grape bg-grape/10 text-grape font-semibold'
                  : 'border-border bg-surface text-ink/70'
              }`}
              title="Search students"
            >
              <Search className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              id="mobile-teacher-sort-my-class-btn"
              disabled={!hasMyClass}
              onClick={() => {
                setSortByMyClass((prev) => !prev);
                setStudentsPage(1);
              }}
              className={`px-2.5 py-1 rounded-pill border transition-all flex items-center gap-1 text-[11px] font-heading font-semibold min-h-[36px] ${
                !hasMyClass
                  ? 'border-border bg-surface-muted/50 text-ink/40 cursor-not-allowed'
                  : sortByMyClass
                    ? 'border-grape bg-grape/15 text-grape shadow-xs cursor-pointer'
                    : 'border-border bg-surface text-ink/75 hover:border-grape/50 cursor-pointer'
              }`}
              title={
                !hasMyClass
                  ? 'No class assigned to your account'
                  : sortByMyClass
                    ? `Sorting ${myClassLabel || 'My Class'} students first (click to reset)`
                    : `Sort ${myClassLabel || 'My Class'} students first`
              }
            >
              <ArrowUpDown className="w-3 h-3" />
              <span>My Class</span>
            </button>
            <button
              type="button"
              id="mobile-teacher-create-student-btn"
              onClick={() => setIsCreateStudentOpen(true)}
              className="px-2.5 py-1 rounded-pill bg-grape text-white text-[11px] font-heading font-semibold hover:bg-grape/90 transition-all flex items-center gap-1 cursor-pointer min-h-[36px]"
            >
              <Plus className="w-3 h-3" />
              <span>Student</span>
            </button>
          </div>
        </div>

        {/* Mobile Micro-Search for Students */}
        {isStudentsFilterOpen && (
          <div className="p-2.5 bg-surface border border-grape/30 rounded-card shadow-xs flex items-center gap-2 animate-fade-in text-xs">
            <div className="relative flex-1">
              <Search className="w-3.5 h-3.5 text-ink/40 absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={studentsSearch}
                onChange={(e) => {
                  setStudentsSearch(e.target.value);
                  setStudentsPage(1);
                }}
                placeholder="Search name, username, class, email..."
                className="w-full pl-8 pr-7 py-2 rounded-pill bg-surface-muted/50 border border-border text-xs focus:border-grape focus:outline-none min-h-[40px]"
                autoFocus
              />
              {studentsSearch && (
                <button
                  type="button"
                  onClick={() => { setStudentsSearch(''); setStudentsPage(1); }}
                  className="absolute right-2.5 top-1/2 -translate-y-1/2 text-ink/40 hover:text-ink cursor-pointer p-1"
                >
                  <X className="w-3 h-3" />
                </button>
              )}
            </div>
          </div>
        )}

        <BulkTierToolbar
          selectedStudentIds={selectedStudentIds}
          onClearSelection={() => setSelectedStudentIds([])}
          onTierApplied={() => fetchStudents()}
        />

        {isLoadingStudents ? (
          <SkeletonCompactList count={3} />
        ) : studentsError ? (
          <div className="p-3 text-xs font-medium text-ember bg-ember/10 border border-ember/30 rounded-card">
            {studentsError}
          </div>
        ) : students.length === 0 ? (
          <div className="p-4 text-center text-xs text-ink/60 bg-surface border border-border rounded-card">
            No enrolled students in your classroom yet.
          </div>
        ) : filteredStudents.length === 0 ? (
          <div className="p-4 text-center text-xs text-ink/60 bg-surface border border-border rounded-card space-y-1">
            <p>No students match &ldquo;{studentsSearch}&rdquo;</p>
            <button
              type="button"
              onClick={() => { setStudentsSearch(''); setStudentsPage(1); }}
              className="text-xs text-grape font-semibold hover:underline cursor-pointer"
            >
              Clear search
            </button>
          </div>
        ) : (
          <div className="space-y-2">
            {paginatedStudents.map((s, idx) => {
              const fullName = [s.first_name, s.last_name].filter(Boolean).join(' ');
              const canEdit = canEditUser(currentUser, s);

              return (
                <div
                  key={s.id}
                  style={getStaggerDelay(idx, true)}
                  className={`animate-card-enter p-3 rounded-card bg-surface border border-border shadow-xs flex items-center justify-between gap-2 ${MOTION.touch.card.className}`}
                >
                  <div className="flex items-center gap-2.5 min-w-0 pr-1">
                    {canEdit && (
                      <input
                        type="checkbox"
                        checked={selectedStudentIds.includes(s.id)}
                        onChange={() => toggleStudentSelect(s.id)}
                        aria-label={`Select ${fullName || s.username}`}
                        className="h-4 w-4 rounded border-border accent-forest cursor-pointer shrink-0"
                      />
                    )}
                    <div className="min-w-0">
                      <div className="font-heading font-semibold text-xs text-ink truncate">
                        {fullName || s.username}
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5 mt-0.5">
                        <span className="font-mono text-[10px] text-ink/50 truncate">
                          @{s.username}
                          {s.class_section_name ? ` • ${s.class_section_name}` : ''}
                        </span>
                        <ProficiencyBadge
                          tier={s.proficiency_tier}
                          label={s.proficiency_label}
                          showOrder
                          compact
                        />
                        <StudentProgressionStatusChips student={s} compact />
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => setProgressionStudentId(s.id)}
                      className="px-2.5 py-1.5 rounded-pill border border-border bg-bg text-ink hover:border-forest text-[11px] font-heading font-semibold transition-all flex items-center gap-1 cursor-pointer min-h-[36px]"
                    >
                      <TrendingUp className="w-3 h-3 text-forest" />
                      <span>Growth</span>
                    </button>
                    {canEdit && (
                      <button
                        type="button"
                        id={`mobile-edit-student-${s.id}`}
                        onClick={() => setEditUserId(s.id)}
                        className="px-3 py-1.5 rounded-pill border border-border bg-surface text-ink hover:bg-forest hover:text-white text-[11px] font-heading font-semibold transition-all flex items-center gap-1 cursor-pointer min-h-[36px]"
                      >
                        <Edit2 className="w-3 h-3" />
                        <span>Edit</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })}

            <Pagination
              currentPage={studentsPage}
              totalCount={filteredStudents.length}
              pageSize={STUDENTS_PER_PAGE}
              onPageChange={setStudentsPage}
              itemName="students"
              className="mt-2"
            />
          </div>
        )}
      </div>

      {/* Modals & Drawers */}
      <CreateUserDrawer
        isOpen={isCreateStudentOpen}
        targetProfile="student"
        onClose={() => setIsCreateStudentOpen(false)}
        onUserCreated={() => fetchStudents()}
      />

      <UpdateUserModal
        userId={editUserId}
        isOpen={editUserId !== null}
        onClose={() => setEditUserId(null)}
        onUserUpdated={() => fetchStudents()}
      />

      <StudentProgressionModal
        studentId={progressionStudentId}
        isOpen={progressionStudentId !== null}
        onClose={() => setProgressionStudentId(null)}
        onStudentUpdated={(updated) =>
          setStudents((prev) => prev.map((st) => (st.id === updated.id ? updated : st)))
        }
      />

      {/* ── Mobile Delete Confirmation / Academic Integrity Guard Modal ── */}
      {paperToDelete && (
        <div
          className="fixed inset-0 z-50 bg-ink/40 backdrop-blur-xs flex items-end sm:items-center justify-center p-3 animate-fade-in"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-surface rounded-card border border-border p-5 max-w-md w-full shadow-lg space-y-4 animate-scale-up">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                {paperToDelete.is_assigned ? (
                  <div className="p-2 rounded-pill bg-amber-50 border border-amber-200 text-amber-700 shrink-0">
                    <Lock className="w-4 h-4" />
                  </div>
                ) : (
                  <div className="p-2 rounded-pill bg-rose-50 border border-rose-200 text-rose-600 shrink-0">
                    <Trash2 className="w-4 h-4" />
                  </div>
                )}
                <div className="min-w-0">
                  <h3 className="font-heading font-bold text-base text-ink">
                    {paperToDelete.is_assigned ? 'Paper Locked' : 'Delete Question Paper'}
                  </h3>
                  <p className="text-[11px] font-mono text-ink/50 truncate">
                    Paper #{paperToDelete.id} • {paperToDelete.title}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => {
                  setPaperToDelete(null);
                  setDeletePaperError(null);
                }}
                className="p-1.5 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-pill hover:bg-surface-muted text-ink/50 hover:text-ink transition-colors cursor-pointer active:scale-95 shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {deletePaperError && (
              <div className="p-3 rounded-card bg-rose-50 border border-rose-200 text-rose-700 text-xs font-medium flex items-center gap-2">
                <AlertCircle className="w-4 h-4 shrink-0 text-rose-600" />
                <span>{deletePaperError}</span>
              </div>
            )}

            {paperToDelete.is_assigned ? (
              <div className="space-y-3 text-xs text-ink/75 leading-relaxed">
                <p>
                  This paper is currently associated with{' '}
                  <strong className="text-ink">
                    {paperToDelete.delivery_count || 'active'} test delivery session(s)
                  </strong>{' '}
                  assigned to classes or cohorts.
                </p>
                <div className="p-3 rounded-card bg-amber-50 border border-amber-200 text-amber-800 space-y-1">
                  <span className="font-semibold block font-heading">Academic Integrity Guard:</span>
                  <span className="text-[11px] leading-normal block">
                    To preserve student test history, grading logs, and official performance records, question papers that have been delivered or assigned cannot be deleted.
                  </span>
                </div>
                <div className="pt-2 flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      setPaperToDelete(null);
                      setDeletePaperError(null);
                    }}
                    className="w-full sm:w-auto px-5 py-2.5 rounded-pill bg-surface-muted border border-border text-ink font-heading font-semibold text-xs hover:bg-forest hover:text-white hover:border-forest transition-colors cursor-pointer min-h-[44px] active:scale-95"
                  >
                    Understood
                  </button>
                </div>
              </div>
            ) : (
              <div className="space-y-4">
                <p className="text-xs text-ink/75 leading-relaxed">
                  Are you sure you want to permanently delete{' '}
                  <strong className="text-ink">"{paperToDelete.title}"</strong>? All drafted versions and syllabus blueprints associated with this paper will be permanently removed.
                </p>
                <div className="flex flex-col-reverse sm:flex-row items-center justify-end gap-2 pt-2">
                  <button
                    type="button"
                    disabled={isDeletingPaper}
                    onClick={() => {
                      setPaperToDelete(null);
                      setDeletePaperError(null);
                    }}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-pill border border-border text-ink/70 font-heading font-semibold text-xs hover:text-ink hover:border-ink/40 transition-colors cursor-pointer disabled:opacity-50 min-h-[44px] active:scale-95"
                  >
                    Cancel
                  </button>
                  <button
                    type="button"
                    disabled={isDeletingPaper}
                    onClick={handleDeletePaper}
                    className="w-full sm:w-auto px-4 py-2.5 rounded-pill bg-rose-600 text-white font-heading font-semibold text-xs hover:bg-rose-700 transition-colors cursor-pointer flex items-center justify-center gap-1.5 shadow-xs disabled:opacity-50 min-h-[44px] active:scale-95"
                  >
                    {isDeletingPaper ? (
                      <span>Deleting...</span>
                    ) : (
                      <>
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Paper</span>
                      </>
                    )}
                  </button>
                </div>
              </div>
            )}
          </div>
        </div>
      )}
    </div>
  );
};
