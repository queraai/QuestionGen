import { apiClient } from './client';
import type {
  Delivery,
  Paper,
  PaperPrintData,
  PaperVersion,
  QuestionPreview,
  PdfInspectionResult,
  TierCoverageReport,
  TieredDeliveryDispatchResponse,
  PaperDeliverySummaryResponse,
  PaperExportJobStatusResponse,
} from '../types';

function triggerBlobDownload(
  data: BlobPart,
  mimeType: string,
  dispositionHeader: string | undefined,
  fallbackFilename: string
): void {
  const blob = new Blob([data], { type: mimeType });
  const url = window.URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;

  let filename = fallbackFilename;
  if (dispositionHeader && dispositionHeader.indexOf('filename=') !== -1) {
    const match = dispositionHeader.match(/filename="?([^"]+)"?/);
    if (match && match[1]) filename = match[1];
  }
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  window.URL.revokeObjectURL(url);
  document.body.removeChild(link);
}

export interface CreatePaperInput {
  title: string;
  instructions: string;
  chapter?: number | null;
  subjects?: string[];
  duration_minutes?: number;
  total_question_count?: number;
  specifications?: Record<string, any>;
}

export interface SelectQuestionsConstraints {
  topic_ids?: number[];
  chapter_ids?: number[];
  subjects?: string[];
  subject_breakdown?: Array<{ subject: string; marks?: number; count?: number }>;
  difficulty_distribution?: Record<string, number>;
  difficulty?: 'EASY' | 'MEDIUM' | 'HARD' | '';
  question_type?: 'MCQ' | 'SHORT_ANSWER' | 'LONG_ANSWER' | '';
  learner_level?: 'BEGINNER' | 'INTERMEDIATE' | 'ADVANCED' | '';
  marks_per_question?: number | string | null;
  total_marks?: number | null;
  quantity?: number | null;
  total_question_count?: number | null;
  duration_minutes?: number | null;
  mark_distribution?: Array<{
    marks: number;
    count: number;
    question_types?: string[];
  }>;
}

export interface CreateVersionInput {
  question_ids?: number[];
  questions_data?: any[];
  constraints_used?: Record<string, any>;
  status?: 'DRAFT' | 'FINALIZED';
  version_label?: string;
}

export interface CloneVersionInput {
  question_ids?: number[];
  status?: 'DRAFT' | 'FINALIZED';
}

export interface DeliverVersionInput {
  mode: 'PRINT' | 'ONLINE';
  student_ids?: number[];
  class_section_id?: number;
  available_from?: string | null;
  available_until?: string | null;
}

export interface AsyncPdfInspectionJob {
  job_id: string;
  filename: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  total_pages: number;
  processed_pages: number;
  figures_found: number;
  ocr_pages_count: number;
  current_stage: string;
  eta_seconds: number;
  error_message?: string;
  result?: PdfInspectionResult;
}

export interface TierGenerationConfig {
  tier: number;
  variant_count: number;
}

export interface TierGenerationSummaryItem {
  tier: number;
  label: string;
  variant_count: number;
  version_ids: number[];
}

export interface AsyncGenerationJob {
  job_id: string;
  paper_id: number;
  mode?: 'single' | 'tiered';
  source_mode?: string;
  status: 'QUEUED' | 'RUNNING' | 'COMPLETED' | 'FAILED' | 'CANCELLED';
  total_pages: number;
  total_chunks: number;
  completed_chunks: number;
  current_stage: string;
  current_page_range: string;
  eta_seconds: number;
  questions_drafted: number;
  tier_summary?: TierGenerationSummaryItem[];
  error_message?: string;
  questions?: QuestionPreview[];
  count?: number;
}

function buildSelectQuestionsPayload(constraints: SelectQuestionsConstraints): Record<string, any> {
  const payload: Record<string, any> = {};
  if (constraints.topic_ids && constraints.topic_ids.length > 0) {
    payload.topic_ids = constraints.topic_ids;
  }
  if (constraints.difficulty) {
    payload.difficulty = constraints.difficulty;
  }
  if (constraints.question_type) {
    payload.question_type = constraints.question_type;
  }
  if (constraints.learner_level) {
    payload.learner_level = constraints.learner_level;
  }
  if (constraints.marks_per_question !== undefined && constraints.marks_per_question !== '' && constraints.marks_per_question !== null) {
    payload.marks_per_question = Number(constraints.marks_per_question);
  }
  if (constraints.total_marks !== undefined && constraints.total_marks !== null && constraints.total_marks > 0) {
    payload.total_marks = Number(constraints.total_marks);
  }
  if (constraints.quantity !== undefined && constraints.quantity !== null && constraints.quantity > 0) {
    payload.quantity = Number(constraints.quantity);
  }
  if (constraints.duration_minutes !== undefined && constraints.duration_minutes !== null) {
    payload.duration_minutes = Number(constraints.duration_minutes);
  }
  if (constraints.mark_distribution && constraints.mark_distribution.length > 0) {
    payload.mark_distribution = constraints.mark_distribution;
  }
  return payload;
}

export const papersApi = {
  getPapers: async (): Promise<Paper[]> => {
    const response = await apiClient.get<Paper[]>('/api/papers/');
    return response.data;
  },

  getPaper: async (id: number): Promise<Paper> => {
    const response = await apiClient.get<Paper>(`/api/papers/${id}/`);
    return response.data;
  },

  createPaper: async (data: CreatePaperInput): Promise<Paper> => {
    const response = await apiClient.post<Paper>('/api/papers/', data);
    return response.data;
  },

  updatePaper: async (id: number, data: Partial<CreatePaperInput>): Promise<Paper> => {
    const response = await apiClient.patch<Paper>(`/api/papers/${id}/`, data);
    return response.data;
  },

  inspectPdf: async (file: File): Promise<PdfInspectionResult> => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.post<PdfInspectionResult>('/api/papers/inspect-pdf/', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
    });
    return response.data;
  },

  inspectPdfAsync: async (
    file: File,
    options?: {
      signal?: AbortSignal;
      onUploadProgress?: (pct: number) => void;
    }
  ): Promise<AsyncPdfInspectionJob> => {
    const formData = new FormData();
    formData.append('file', file);
    const response = await apiClient.post<AsyncPdfInspectionJob>('/api/papers/inspect-pdf-async/', formData, {
      headers: {
        'Content-Type': 'multipart/form-data',
      },
      signal: options?.signal,
      onUploadProgress: (evt) => {
        if (!options?.onUploadProgress || !evt.total) return;
        const pct = Math.min(100, Math.max(0, Math.round((evt.loaded / evt.total) * 100)));
        options.onUploadProgress(pct);
      },
    });
    return response.data;
  },

  getInspectionJobStatus: async (jobId: string): Promise<AsyncPdfInspectionJob> => {
    const response = await apiClient.get<AsyncPdfInspectionJob>(`/api/papers/inspect-jobs/${jobId}/`);
    return response.data;
  },

  cancelInspectionJob: async (jobId: string): Promise<AsyncPdfInspectionJob> => {
    const response = await apiClient.post<AsyncPdfInspectionJob>(`/api/papers/inspect-jobs/${jobId}/cancel/`);
    return response.data;
  },

  selectQuestions: async (
    paperId: number,
    constraints: SelectQuestionsConstraints
  ): Promise<QuestionPreview[]> => {
    const payload = buildSelectQuestionsPayload(constraints);
    const response = await apiClient.post<{ questions: QuestionPreview[] } | QuestionPreview[]>(
      `/api/papers/${paperId}/select-questions/`,
      payload
    );
    const data: any = response.data;
    return Array.isArray(data) ? data : (data.questions || []);
  },

  startAsyncGeneration: async (
    paperId: number,
    constraints: SelectQuestionsConstraints
  ): Promise<AsyncGenerationJob> => {
    const payload = buildSelectQuestionsPayload(constraints);
    const response = await apiClient.post<AsyncGenerationJob>(
      `/api/papers/${paperId}/generate-async/`,
      payload
    );
    return response.data;
  },

  getGenerationJobStatus: async (
    paperId: number,
    jobId: string
  ): Promise<AsyncGenerationJob> => {
    const response = await apiClient.get<AsyncGenerationJob>(
      `/api/papers/${paperId}/generation-jobs/${jobId}/`
    );
    return response.data;
  },

  cancelGenerationJob: async (
    paperId: number,
    jobId: string
  ): Promise<AsyncGenerationJob> => {
    const response = await apiClient.post<AsyncGenerationJob>(
      `/api/papers/${paperId}/generation-jobs/${jobId}/cancel/`
    );
    return response.data;
  },

  getPaperVersions: async (paperId: number): Promise<PaperVersion[]> => {
    const response = await apiClient.get<PaperVersion[]>(`/api/papers/${paperId}/versions/`);
    return response.data;
  },

  createVersion: async (
    paperId: number,
    data: CreateVersionInput
  ): Promise<PaperVersion> => {
    const response = await apiClient.post<PaperVersion>(
      `/api/papers/${paperId}/versions/`,
      data
    );
    return response.data;
  },

  getPaperVersion: async (
    paperId: number,
    versionId: number
  ): Promise<PaperVersion> => {
    const response = await apiClient.get<PaperVersion>(
      `/api/papers/${paperId}/versions/${versionId}/`
    );
    return response.data;
  },

  finalizeVersion: async (
    paperId: number,
    versionId: number
  ): Promise<PaperVersion> => {
    const response = await apiClient.post<PaperVersion>(
      `/api/papers/${paperId}/versions/${versionId}/finalize/`
    );
    return response.data;
  },

  startTieredGeneration: async (
    paperId: number,
    payload: {
      tier_configs: TierGenerationConfig[];
      auto_finalize?: boolean;
      constraints: SelectQuestionsConstraints;
    }
  ): Promise<AsyncGenerationJob> => {
    const response = await apiClient.post<AsyncGenerationJob>(
      `/api/papers/${paperId}/generate-tiered-async/`,
      {
        tier_configs: payload.tier_configs,
        auto_finalize: payload.auto_finalize ?? true,
        constraints: buildSelectQuestionsPayload(payload.constraints),
      }
    );
    return response.data;
  },

  finalizeAllVersions: async (
    paperId: number,
    proficiencyTier?: number | null
  ): Promise<{ paper_id: number; finalized_count: number; paper: Paper }> => {
    const body =
      proficiencyTier !== undefined && proficiencyTier !== null
        ? { proficiency_tier: proficiencyTier }
        : {};
    const response = await apiClient.post<{
      paper_id: number;
      finalized_count: number;
      paper: Paper;
    }>(`/api/papers/${paperId}/finalize-all/`, body);
    return response.data;
  },

  cloneVersion: async (
    paperId: number,
    versionId: number,
    data?: CloneVersionInput
  ): Promise<PaperVersion> => {
    const response = await apiClient.post<PaperVersion>(
      `/api/papers/${paperId}/versions/${versionId}/clone/`,
      data || {}
    );
    return response.data;
  },

  deliverVersion: async (
    paperId: number,
    versionId: number,
    data: DeliverVersionInput
  ): Promise<Delivery> => {
    const response = await apiClient.post<Delivery>(
      `/api/papers/${paperId}/versions/${versionId}/deliver/`,
      data
    );
    return response.data;
  },

  getTierCoverage: async (
    paperId: number,
    params?: { class_section_id?: number | null; student_ids?: number[] }
  ): Promise<TierCoverageReport> => {
    const query = new URLSearchParams();
    if (params?.class_section_id) {
      query.set('class_section_id', String(params.class_section_id));
    }
    if (params?.student_ids && params.student_ids.length > 0) {
      query.set('student_ids', params.student_ids.join(','));
    }
    const qs = query.toString();
    const response = await apiClient.get<TierCoverageReport>(
      `/api/papers/${paperId}/tier-coverage/${qs ? `?${qs}` : ''}`
    );
    return response.data;
  },

  deliverTiered: async (
    paperId: number,
    payload: {
      mode: 'ONLINE' | 'PRINT';
      class_section_id?: number | null;
      student_ids?: number[];
      excluded_student_ids?: number[];
      tiers?: number[];
      tier_configs?: Array<{ tier: number; variant_count?: number; version_ids?: number[] }>;
      include_already_assigned?: boolean;
      available_from?: string | null;
      available_until?: string | null;
    }
  ): Promise<TieredDeliveryDispatchResponse> => {
    const response = await apiClient.post<TieredDeliveryDispatchResponse>(
      `/api/papers/${paperId}/deliver-tiered/`,
      payload
    );
    return response.data;
  },

  getPrintLayout: async (
    paperId: number,
    versionId: number
  ): Promise<PaperPrintData> => {
    const response = await apiClient.get<PaperPrintData>(
      `/api/papers/${paperId}/versions/${versionId}/print/`
    );
    return response.data;
  },

  exportDocx: async (
    paperId: number,
    versionId: number,
    options?: {
      target?: 'paper' | 'answer-key';
      linesPerMark?: number;
      overrides?: Record<number, number>;
      lineStyle?: 'dotted' | 'solid';
    }
  ): Promise<void> => {
    const params = new URLSearchParams();
    if (options?.target) params.set('target', options.target);
    if (options?.linesPerMark !== undefined) params.set('lines_per_mark', String(options.linesPerMark));
    if (options?.lineStyle) params.set('line_style', options.lineStyle);
    if (options?.overrides && Object.keys(options.overrides).length > 0) {
      params.set('overrides', JSON.stringify(options.overrides));
    }

    const response = await apiClient.get(
      `/api/papers/${paperId}/versions/${versionId}/export-docx/?${params.toString()}`,
      { responseType: 'blob' }
    );
    triggerBlobDownload(
      response.data,
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      response.headers['content-disposition'],
      `Exam_v${versionId}.docx`
    );
  },

  exportVersionPdf: async (
    paperId: number,
    versionId: number,
    options?: {
      target?: 'paper' | 'answer-key';
      linesPerMark?: number;
      overrides?: Record<number, number>;
      lineStyle?: 'dotted' | 'dashed' | 'solid';
    }
  ): Promise<void> => {
    const params = new URLSearchParams();
    if (options?.target) params.set('target', options.target);
    if (options?.linesPerMark !== undefined) params.set('lines_per_mark', String(options.linesPerMark));
    if (options?.lineStyle) params.set('line_style', options.lineStyle);
    if (options?.overrides && Object.keys(options.overrides).length > 0) {
      params.set('overrides', JSON.stringify(options.overrides));
    }

    const response = await apiClient.get(
      `/api/papers/${paperId}/versions/${versionId}/export-pdf/?${params.toString()}`,
      { responseType: 'blob' }
    );
    const suffix = options?.target === 'answer-key' ? '_Answer_Key' : '';
    triggerBlobDownload(
      response.data,
      'application/pdf',
      response.headers['content-disposition'],
      `Exam_Version_${versionId}${suffix}.pdf`
    );
  },

  getDeliveries: async (): Promise<Delivery[]> => {
    const response = await apiClient.get<Delivery[]>('/api/deliveries/');
    return response.data;
  },

  getPaperDeliverySummary: async (paperId: number): Promise<PaperDeliverySummaryResponse> => {
    const response = await apiClient.get<PaperDeliverySummaryResponse>(
      `/api/papers/${paperId}/delivery-summary/`
    );
    return response.data;
  },

  exportTieredZip: async (
    paperId: number,
    options?: {
      format?: 'pdf' | 'docx';
      batchId?: string;
      versionIds?: number[];
      tiers?: number[];
      includeKeys?: boolean;
      includeDrafts?: boolean;
      linesPerMark?: number;
      lineStyle?: 'dotted' | 'dashed' | 'solid';
    }
  ): Promise<void> => {
    const params = new URLSearchParams();
    if (options?.format) params.set('pack_format', options.format);
    if (options?.batchId) params.set('batch_id', options.batchId);
    if (options?.versionIds && options.versionIds.length > 0) {
      params.set('version_ids', options.versionIds.join(','));
    }
    if (options?.tiers && options.tiers.length > 0) {
      params.set('tiers', options.tiers.join(','));
    }
    params.set('include_keys', options?.includeKeys === false ? '0' : '1');
    if (options?.includeDrafts) params.set('include_drafts', '1');
    if (options?.linesPerMark !== undefined) {
      params.set('lines_per_mark', String(options.linesPerMark));
    }
    if (options?.lineStyle) params.set('line_style', options.lineStyle);

    const response = await apiClient.get(
      `/api/papers/${paperId}/export-tiered-zip/?${params.toString()}`,
      { responseType: 'blob' }
    );
    triggerBlobDownload(
      response.data,
      'application/zip',
      response.headers['content-disposition'],
      `Paper_${paperId}_Print_Pack.zip`
    );
  },

  startPackExportJob: async (
    paperId: number,
    options?: {
      format?: 'pdf' | 'docx';
      batchId?: string;
      versionIds?: number[];
      tiers?: number[];
      includeKeys?: boolean;
      includeDrafts?: boolean;
      linesPerMark?: number;
      lineStyle?: 'dotted' | 'dashed' | 'solid';
    }
  ): Promise<PaperExportJobStatusResponse> => {
    const response = await apiClient.post<PaperExportJobStatusResponse>(
      `/api/papers/${paperId}/export-pack-async/`,
      {
        format: options?.format ?? 'pdf',
        batch_id: options?.batchId ?? '',
        version_ids: options?.versionIds,
        tiers: options?.tiers,
        include_keys: options?.includeKeys ?? true,
        include_drafts: options?.includeDrafts ?? true,
        lines_per_mark: options?.linesPerMark ?? 2,
        line_style: options?.lineStyle ?? 'dotted',
      }
    );
    return response.data;
  },

  getPackExportJobStatus: async (
    paperId: number,
    jobId: string
  ): Promise<PaperExportJobStatusResponse> => {
    const response = await apiClient.get<PaperExportJobStatusResponse>(
      `/api/papers/${paperId}/export-jobs/${jobId}/`
    );
    return response.data;
  },

  cancelPackExportJob: async (paperId: number, jobId: string): Promise<{ status: string }> => {
    const response = await apiClient.post<{ status: string }>(
      `/api/papers/${paperId}/export-jobs/${jobId}/cancel/`
    );
    return response.data;
  },

  downloadPackExportJobFile: async (
    paperId: number,
    jobId: string,
    fallbackFilename?: string
  ): Promise<void> => {
    const response = await apiClient.get(
      `/api/papers/${paperId}/export-jobs/${jobId}/download/`,
      { responseType: 'blob' }
    );
    triggerBlobDownload(
      response.data,
      'application/zip',
      response.headers['content-disposition'],
      fallbackFilename || `Paper_${paperId}_Print_Pack.zip`
    );
  },

  deletePaper: async (id: number): Promise<{ detail: string }> => {
    const response = await apiClient.delete<{ detail: string }>(`/api/papers/${id}/`);
    return response.data;
  },
};

