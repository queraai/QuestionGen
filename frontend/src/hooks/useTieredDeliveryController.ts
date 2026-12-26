import { useState, useEffect, useCallback, useMemo } from 'react';
import { papersApi } from '../api/papers';
import { usersApi } from '../api/users';
import { classesApi } from '../api/classes';
import { useToast } from '../context/ToastContext';
import { extractApiErrorMessage } from '../utils/errorUtils';
import { useAsyncPaperGeneration } from './useAsyncPaperGeneration';
import type {
  ClassSection,
  Paper,
  TierCoverageReport,
  TieredDeliveryDispatchResponse,
  User,
} from '../types';

export function useTieredDeliveryController(
  paperId: number,
  preselectedClassId?: number,
  initialMode: 'ONLINE' | 'PRINT' = 'ONLINE'
) {
  const toast = useToast();

  const [paper, setPaper] = useState<Paper | null>(null);
  const [classes, setClasses] = useState<ClassSection[]>([]);
  const [students, setStudents] = useState<User[]>([]);

  const [mode, setMode] = useState<'ONLINE' | 'PRINT'>(initialMode);

  useEffect(() => {
    if (initialMode === 'PRINT' || initialMode === 'ONLINE') {
      setMode(initialMode);
    }
  }, [initialMode]);
  const [assignmentType, setAssignmentType] = useState<'class' | 'individual'>('class');
  const [selectedClassId, setSelectedClassId] = useState<number | ''>('');
  const [selectedStudentIds, setSelectedStudentIds] = useState<number[]>([]);
  const [excludedStudentIds, setExcludedStudentIds] = useState<Record<number, boolean>>({});
  const [studentSearch, setStudentSearch] = useState('');
  const [includeAlreadyAssigned, setIncludeAlreadyAssigned] = useState(false);

  const toggleExcludedStudent = useCallback((studentId: number) => {
    setExcludedStudentIds((prev) => {
      const next = { ...prev };
      if (next[studentId]) {
        delete next[studentId];
      } else {
        next[studentId] = true;
      }
      return next;
    });
  }, []);

  const setBulkExcludedStudents = useCallback((ids: number[], exclude: boolean) => {
    setExcludedStudentIds((prev) => {
      const next = { ...prev };
      for (const sid of ids) {
        if (exclude) {
          next[sid] = true;
        } else {
          delete next[sid];
        }
      }
      return next;
    });
  }, []);

  useEffect(() => {
    setExcludedStudentIds({});
  }, [selectedClassId, assignmentType, paperId]);

  const [availableFrom, setAvailableFrom] = useState('');
  const [availableUntil, setAvailableUntil] = useState('');

  const [coverage, setCoverage] = useState<TierCoverageReport | null>(null);
  const [isLoadingInitial, setIsLoadingInitial] = useState(true);
  const [isLoadingCoverage, setIsLoadingCoverage] = useState(false);
  const [isFinalizingDraftTier, setIsFinalizingDraftTier] = useState<number | null>(null);
  const [isDispatching, setIsDispatching] = useState(false);

  // Per-tier customization for how many finalized paraphrased sets to distribute / print
  const [tierSetCaps, setTierSetCaps] = useState<Record<number, number>>({});
  const [includedMatchedTiers, setIncludedMatchedTiers] = useState<Record<number, boolean>>({});

  // Missing-tier quick-generate selection & variant count per missing tier
  const [selectedMissingTiers, setSelectedMissingTiers] = useState<Record<number, boolean>>({});
  const [missingVariantCounts, setMissingVariantCounts] = useState<Record<number, number>>({});
  const [isStartingQuickGen, setIsStartingQuickGen] = useState(false);

  const [dispatchResult, setDispatchResult] = useState<TieredDeliveryDispatchResponse | null>(null);
  const [exportingKey, setExportingKey] = useState<string | null>(null);
  const [isExportingZip, setIsExportingZip] = useState(false);

  const syncDefaultsFromCoverage = useCallback((cov: TierCoverageReport) => {
    setTierSetCaps((prev) => {
      const next: Record<number, number> = { ...prev };
      for (const t of cov.available_paper_tiers) {
        if (next[t.tier] === undefined || next[t.tier] > t.finalized_versions_count) {
          next[t.tier] = t.finalized_versions_count;
        }
      }
      return next;
    });

    setIncludedMatchedTiers((prev) => {
      const next: Record<number, boolean> = { ...prev };
      for (const t of cov.available_paper_tiers) {
        if (next[t.tier] === undefined) {
          next[t.tier] = true;
        }
      }
      return next;
    });

    setSelectedMissingTiers((prev) => {
      const next: Record<number, boolean> = {};
      for (const m of cov.missing_tiers) {
        next[m.tier] = prev[m.tier] ?? true;
      }
      return next;
    });

    setMissingVariantCounts((prev) => {
      const next: Record<number, number> = { ...prev };
      for (const m of cov.missing_tiers) {
        if (next[m.tier] === undefined) {
          next[m.tier] = m.recommended_variant_count;
        }
      }
      return next;
    });
  }, []);

  const refreshCoverage = useCallback(
    async (opts?: {
      type?: 'class' | 'individual';
      classId?: number | '';
      studentIds?: number[];
    }) => {
      if (!paperId) return;
      const targetType = opts?.type ?? assignmentType;
      const targetClassId = opts?.classId !== undefined ? opts.classId : selectedClassId;
      const targetStudents = opts?.studentIds ?? selectedStudentIds;

      setIsLoadingCoverage(true);
      try {
        const cov = await papersApi.getTierCoverage(paperId, {
          class_section_id:
            targetType === 'class' && targetClassId ? Number(targetClassId) : undefined,
          student_ids:
            targetType === 'individual' && targetStudents.length > 0 ? targetStudents : undefined,
        });
        setCoverage(cov);
        syncDefaultsFromCoverage(cov);
      } catch (err: any) {
        toast.error(extractApiErrorMessage(err, 'Failed to check class tier coverage.'));
      } finally {
        setIsLoadingCoverage(false);
      }
    },
    [paperId, assignmentType, selectedClassId, selectedStudentIds, syncDefaultsFromCoverage, toast]
  );

  // Initial load: paper + classes + students + initial coverage
  useEffect(() => {
    if (!paperId) return;
    let cancelled = false;
    const load = async () => {
      setIsLoadingInitial(true);
      try {
        const [pData, classList, studentList] = await Promise.all([
          papersApi.getPaper(paperId),
          classesApi.getClasses(),
          usersApi.getAllUsers({ role: 'Student' }),
        ]);
        if (cancelled) return;
        setPaper(pData);
        setClasses(classList);
        setStudents(studentList);

        let initialType: 'class' | 'individual' = 'class';
        let initialClassId: number | '' = '';
        if (classList.length > 0) {
          initialClassId =
            preselectedClassId && classList.some((c) => c.id === preselectedClassId)
              ? preselectedClassId
              : classList[0].id;
          setSelectedClassId(initialClassId);
        } else {
          initialType = 'individual';
          setAssignmentType('individual');
        }

        const cov = await papersApi.getTierCoverage(paperId, {
          class_section_id:
            initialType === 'class' && initialClassId ? Number(initialClassId) : undefined,
        });
        if (cancelled) return;
        setCoverage(cov);
        syncDefaultsFromCoverage(cov);
      } catch (err: any) {
        if (!cancelled) {
          toast.error(extractApiErrorMessage(err, 'Failed to load paper and student roster.'));
        }
      } finally {
        if (!cancelled) setIsLoadingInitial(false);
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [paperId, preselectedClassId]);

  // Reload coverage whenever class or individual selection changes after initial load
  useEffect(() => {
    if (isLoadingInitial || !paperId) return;
    if (assignmentType === 'class' && selectedClassId) {
      void refreshCoverage({ type: 'class', classId: selectedClassId });
    } else if (assignmentType === 'individual') {
      void refreshCoverage({ type: 'individual', studentIds: selectedStudentIds });
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [assignmentType, selectedClassId, selectedStudentIds.length]);

  const handleQuickGenCompleted = useCallback(async () => {
    setIsStartingQuickGen(false);
    try {
      const updatedPaper = await papersApi.getPaper(paperId);
      setPaper(updatedPaper);
    } catch {
      // Non-fatal
    }
    await refreshCoverage();
    toast.success('Missing tier papers generated & finalized! Ready to assign.');
  }, [paperId, refreshCoverage, toast]);

  const handleQuickGenError = useCallback(
    (msg: string) => {
      setIsStartingQuickGen(false);
      toast.error(msg || 'Failed to generate missing tier papers.');
    },
    [toast]
  );

  const handleQuickGenCancelled = useCallback(() => {
    setIsStartingQuickGen(false);
    toast.info('Missing-tier generation cancelled. Existing sets & PDF remain intact.');
  }, [toast]);

  const { activeJob, isCancelling, startTieredGeneration, cancelGeneration, dismissJob } =
    useAsyncPaperGeneration({
      paperId,
      onCompleted: () => {},
      onTieredCompleted: () => {
        void handleQuickGenCompleted();
      },
      onError: handleQuickGenError,
      onCancelled: handleQuickGenCancelled,
    });

  const handleQuickGenerateMissingTiers = async () => {
    if (!coverage || isStartingQuickGen) return;
    const tiersToGenerate = coverage.missing_tiers
      .filter((m) => selectedMissingTiers[m.tier] && m.draft_versions_count === 0)
      .map((m) => ({
        tier: m.tier,
        variant_count: Math.max(1, Math.min(30, Number(missingVariantCounts[m.tier] || m.recommended_variant_count || 1))),
      }));

    if (tiersToGenerate.length === 0) {
      toast.error('Select at least one missing tier without drafts to generate.');
      return;
    }

    setIsStartingQuickGen(true);
    try {
      await startTieredGeneration({
        tier_configs: tiersToGenerate,
        auto_finalize: true,
        constraints: {}, // Reuses Paper.specifications.tiered_base_constraints + cached PDF text / Bank
      });
    } catch (err: any) {
      setIsStartingQuickGen(false);
      toast.error(extractApiErrorMessage(err, 'Could not start missing-tier generation.'));
    }
  };

  const handleFinalizeDraftTier = async (tier: number) => {
    setIsFinalizingDraftTier(tier);
    try {
      const res = await papersApi.finalizeAllVersions(paperId, tier);
      setPaper(res.paper);
      toast.success(`Finalized ${res.finalized_count} draft set(s) for Tier #${tier}.`);
      await refreshCoverage();
    } catch (err: any) {
      toast.error(extractApiErrorMessage(err, 'Failed to finalize draft versions for this tier.'));
    } finally {
      setIsFinalizingDraftTier(null);
    }
  };

  const handleDispatchTiered = async () => {
    if (!coverage || isDispatching) return;

    const activeTierRows =
      mode === 'PRINT' ? coverage.available_paper_tiers : coverage.matched_tiers;

    const includedTiers = activeTierRows
      .filter((t) => includedMatchedTiers[t.tier] !== false)
      .map((t) => t.tier);

    if (includedTiers.length === 0) {
      toast.error(
        mode === 'PRINT'
          ? 'Select at least one finalized tier to include in the print pack.'
          : 'No matched tiers are selected yet. Quick-generate missing tiers or select a matched tier.'
      );
      return;
    }

    if (mode === 'ONLINE') {
      const eligibleSelectedCount = activeTierRows
        .filter((t) => includedTiers.includes(t.tier))
        .reduce((sum, t) => {
          const stList = 'students' in t && Array.isArray(t.students) ? t.students : null;
          if (stList) {
            return (
              sum +
              stList.filter(
                (s) => (includeAlreadyAssigned || !s.already_assigned) && !excludedStudentIds[s.id]
              ).length
            );
          }
          return sum + (includeAlreadyAssigned ? t.total_students : t.unassigned_students);
        }, 0);
      if (eligibleSelectedCount === 0) {
        toast.error(
          'No eligible students remain selected in the checked tiers.'
        );
        return;
      }
    }

    if (availableFrom && availableUntil && new Date(availableFrom) >= new Date(availableUntil)) {
      toast.error('Available Until must be after Available From.');
      return;
    }

    setIsDispatching(true);
    try {
      const excludedIdsList = Object.keys(excludedStudentIds)
        .filter((k) => excludedStudentIds[Number(k)])
        .map(Number);
      const payload = {
        mode,
        class_section_id:
          assignmentType === 'class' && selectedClassId ? Number(selectedClassId) : null,
        student_ids: assignmentType === 'individual' ? selectedStudentIds : undefined,
        excluded_student_ids: excludedIdsList.length > 0 ? excludedIdsList : undefined,
        tiers: includedTiers,
        tier_configs: includedTiers.map((tNum) => ({
          tier: tNum,
          variant_count: tierSetCaps[tNum] || undefined,
        })),
        include_already_assigned: includeAlreadyAssigned,
        available_from: availableFrom ? new Date(availableFrom).toISOString() : null,
        available_until: availableUntil ? new Date(availableUntil).toISOString() : null,
      };
      const res = await papersApi.deliverTiered(paperId, payload);
      setDispatchResult(res);
      toast.success(
        mode === 'ONLINE'
          ? `Assigned ${res.assigned_students_total} student(s) strictly by tier across ${res.deliveries_count} delivery set(s).`
          : `Prepared ${res.deliveries_count} printable exam set(s) cleanly.`
      );
      await refreshCoverage();
    } catch (err: any) {
      toast.error(extractApiErrorMessage(err, 'Failed to dispatch tiered paper delivery.'));
    } finally {
      setIsDispatching(false);
    }
  };

  const handleExportSetDocx = async (versionId: number, target: 'paper' | 'answer-key') => {
    const k = `${versionId}-${target}`;
    setExportingKey(k);
    try {
      await papersApi.exportDocx(paperId, versionId, { target });
    } catch (err: any) {
      toast.error(extractApiErrorMessage(err, 'Failed to export Word document.'));
    } finally {
      setExportingKey(null);
    }
  };

  const handleDownloadBatchZip = async (includeKeys = true) => {
    if (!dispatchResult || isExportingZip) return;
    setIsExportingZip(true);
    try {
      await papersApi.exportTieredZip(paperId, {
        batchId: dispatchResult.batch_id,
        includeKeys,
      });
      toast.success('Tiered Print Pack (.zip) downloaded.');
    } catch (err: any) {
      toast.error(extractApiErrorMessage(err, 'Failed to export tiered ZIP pack.'));
    } finally {
      setIsExportingZip(false);
    }
  };

  const filteredRosterStudents = useMemo(() => {
    const q = studentSearch.trim().toLowerCase();
    return students.filter((s) => {
      if (!q) return true;
      const fullName = `${s.first_name || ''} ${s.last_name || ''}`.toLowerCase();
      return (
        s.username.toLowerCase().includes(q) ||
        fullName.includes(q) ||
        (s.email && s.email.toLowerCase().includes(q))
      );
    });
  }, [students, studentSearch]);

  const toggleStudentSelection = (studentId: number) => {
    setSelectedStudentIds((prev) =>
      prev.includes(studentId) ? prev.filter((id) => id !== studentId) : [...prev, studentId]
    );
  };

  const toggleTierIncluded = (tier: number) => {
    setIncludedMatchedTiers((prev) => ({ ...prev, [tier]: !(prev[tier] ?? true) }));
  };

  const updateTierSetCap = (tier: number, value: number, maxVal: number) => {
    setTierSetCaps((prev) => ({
      ...prev,
      [tier]: Math.max(1, Math.min(maxVal, value)),
    }));
  };

  const toggleMissingTier = (tier: number) => {
    setSelectedMissingTiers((prev) => ({ ...prev, [tier]: !prev[tier] }));
  };

  const updateMissingVariantCount = (tier: number, value: number) => {
    setMissingVariantCounts((prev) => ({
      ...prev,
      [tier]: Math.max(1, Math.min(30, value)),
    }));
  };

  return {
    paper,
    classes,
    students,
    filteredRosterStudents,
    mode,
    setMode,
    assignmentType,
    setAssignmentType,
    selectedClassId,
    setSelectedClassId,
    selectedStudentIds,
    toggleStudentSelection,
    excludedStudentIds,
    toggleExcludedStudent,
    setBulkExcludedStudents,
    studentSearch,
    setStudentSearch,
    includeAlreadyAssigned,
    setIncludeAlreadyAssigned,
    availableFrom,
    setAvailableFrom,
    availableUntil,
    setAvailableUntil,
    coverage,
    isLoadingInitial,
    isLoadingCoverage,
    isFinalizingDraftTier,
    isDispatching,
    tierSetCaps,
    includedMatchedTiers,
    toggleTierIncluded,
    updateTierSetCap,
    selectedMissingTiers,
    toggleMissingTier,
    missingVariantCounts,
    updateMissingVariantCount,
    activeJob,
    isCancelling,
    isStartingQuickGen,
    cancelQuickGen: cancelGeneration,
    dismissJob,
    dispatchResult,
    exportingKey,
    isExportingZip,
    refreshCoverage,
    handleQuickGenerateMissingTiers,
    handleFinalizeDraftTier,
    handleDispatchTiered,
    handleExportSetDocx,
    handleDownloadBatchZip,
  };
}
