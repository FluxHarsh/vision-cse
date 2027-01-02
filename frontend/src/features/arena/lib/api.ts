import type {
  AdminAssessment,
  AdminAssessmentQuestion,
  AdminContest,
  AdminDashboardStats,
  AdminIntegrityEvent,
  AdminProblem,
  AdminTestCase,
  ArenaUser,
  AttemptResult,
  AttemptStateResponse,
  ContestProblemAdminItem,
  ContestProblemListItem,
  IntegrityEventType,
  Language,
  LeaderboardResponse,
  QuestionType,
  SampleRunResult,
  StudentAssessmentItem,
  StudentContest,
  StudentProblemDetail,
  SubmissionDetail,
  SubmissionSummary,
  TestCaseKind,
  UploadUrlsResponse,
  VirtualSession,
} from './types'

const API_ORIGIN = ((import.meta.env.VITE_ARENA_API_URL as string | undefined) ?? '').replace(/\/+$/, '')
const BASE = `${API_ORIGIN}/api/v1/arena`

export class ArenaApiError extends Error {
  status: number
  code: string
  details?: unknown

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message)
    this.name = 'ArenaApiError'
    this.status = status
    this.code = code
    this.details = details
  }
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  const headers: Record<string, string> = {
    ...(init.body !== undefined ? { 'Content-Type': 'application/json' } : {}),
    ...(init.headers as Record<string, string> | undefined),
  }

  const res = await fetch(`${BASE}${path}`, {
    ...init,
    credentials: 'include',
    headers,
  })

  if (res.status === 204) {
    return undefined as T
  }

  const data = (await res.json().catch(() => null)) as Record<string, unknown> | null

  if (!res.ok) {
    const errObj = (data?.error ?? {}) as { code?: string; message?: string; details?: unknown }
    let message = errObj.message ?? `Request failed (${res.status})`
    // Surface exact field-level Zod issues instead of generic "Request validation failed."
    if (Array.isArray(errObj.details) && errObj.details.length > 0) {
      const first = errObj.details
        .slice(0, 3)
        .map((issue) => {
          const item = issue as { path?: string; message?: string }
          if (item.path && item.message) return `${item.path}: ${item.message}`
          return item.message ?? ''
        })
        .filter(Boolean)
        .join(' · ')
      if (first) message = `${message} (${first})`
    }
    throw new ArenaApiError(
      res.status,
      errObj.code ?? 'HTTP_ERROR',
      message,
      errObj.details,
    )
  }

  return data as T
}

export const arenaApi = {
  // Public
  getTime: () => request<{ serverTime: string; epochMs: number }>('/time'),

  // Auth
  me: () => request<{ user: ArenaUser }>('/auth/me'),
  loginWithGoogle: (credential: string) =>
    request<{ user: ArenaUser }>('/auth/google', {
      method: 'POST',
      body: JSON.stringify({ credential }),
    }),
  logout: () => request<void>('/auth/logout', { method: 'POST' }),

  // Student contests
  listContests: (params: { phase?: 'upcoming' | 'running' | 'ended'; limit?: number; offset?: number } = {}) => {
    const qs = new URLSearchParams()
    if (params.phase) qs.set('phase', params.phase)
    if (params.limit) qs.set('limit', String(params.limit))
    if (params.offset) qs.set('offset', String(params.offset))
    const q = qs.toString()
    return request<{ items: StudentContest[]; total: number; serverTime: string }>(`/contests${q ? `?${q}` : ''}`)
  },
  getContest: (id: string) => request<{ contest: StudentContest }>(`/contests/${id}`),
  registerContest: (id: string) =>
    request<{ registeredAt: string; contest: StudentContest }>(`/contests/${id}/register`, { method: 'POST' }),
  unregisterContest: (id: string) => request<void>(`/contests/${id}/register`, { method: 'DELETE' }),
  listContestProblems: (contestId: string) =>
    request<{ problems: ContestProblemListItem[] }>(`/contests/${contestId}/problems`),
  getContestProblem: (contestId: string, label: string) =>
    request<{ problem: StudentProblemDetail }>(`/contests/${contestId}/problems/${label}`),
  getLeaderboard: (contestId: string, limit = 50, offset = 0) =>
    request<LeaderboardResponse>(`/contests/${contestId}/leaderboard?limit=${limit}&offset=${offset}`),

  // Submissions & Run
  submitCode: (contestId: string, label: string, body: { language: Language; sourceCode: string; virtualSessionId?: string }) =>
    request<{ submissionId: string; submission: SubmissionSummary }>(`/contests/${contestId}/problems/${label}/submissions`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  runSamples: (contestId: string, label: string, body: { language: Language; sourceCode: string; customStdin?: string }) =>
    request<{ results: SampleRunResult[] }>(`/contests/${contestId}/problems/${label}/run`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  listSubmissions: (params: { contestId?: string; problemId?: string; limit?: number } = {}) => {
    const qs = new URLSearchParams()
    if (params.contestId) qs.set('contestId', params.contestId)
    if (params.problemId) qs.set('problemId', params.problemId)
    if (params.limit) qs.set('limit', String(params.limit))
    const q = qs.toString()
    return request<{ items: SubmissionSummary[]; total: number }>(`/submissions${q ? `?${q}` : ''}`)
  },
  getSubmission: (id: string) => request<{ submission: SubmissionDetail }>(`/submissions/${id}`),

  // Admin
  adminStats: () => request<AdminDashboardStats>('/admin/dashboard/stats'),
  adminListContests: () => request<{ items: AdminContest[]; total: number }>('/admin/contests?limit=50'),
  adminCreateContest: (body: Record<string, unknown>) =>
    request<{ contest: AdminContest }>('/admin/contests', { method: 'POST', body: JSON.stringify(body) }),
  adminUpdateContest: (id: string, body: Record<string, unknown>) =>
    request<{ contest: AdminContest }>(`/admin/contests/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  adminPublishContest: (id: string) =>
    request<{ contest: AdminContest }>(`/admin/contests/${id}/publish`, { method: 'POST' }),
  adminUnpublishContest: (id: string) =>
    request<{ contest: AdminContest }>(`/admin/contests/${id}/unpublish`, { method: 'POST' }),
  adminArchiveContest: (id: string) =>
    request<{ contest: AdminContest }>(`/admin/contests/${id}/archive`, { method: 'POST' }),
  adminDeleteContest: (id: string) =>
    request<void>(`/admin/contests/${id}`, { method: 'DELETE' }),
  adminListRegistrations: (contestId: string) =>
    request<{
      total: number
      items: { userId: string; email: string; name: string | null; scholarNumber: string | null; registeredAt: string }[]
    }>(`/admin/contests/${contestId}/registrations?limit=100`),
  adminRebuildLeaderboard: (id: string) =>
    request<{ ok: boolean; userCount: number }>(`/admin/contests/${id}/leaderboard/rebuild`, { method: 'POST' }),
  adminListProblems: () => request<{ items: AdminProblem[]; total: number }>('/admin/problems?limit=50'),
  adminCreateProblem: (body: Record<string, unknown>) =>
    request<{ problem: AdminProblem }>('/admin/problems', { method: 'POST', body: JSON.stringify(body) }),
  adminUpdateProblem: (id: string, body: Record<string, unknown>) =>
    request<{ problem: AdminProblem }>(`/admin/problems/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  adminPublishProblem: (id: string) =>
    request<{ problem: AdminProblem }>(`/admin/problems/${id}/publish`, { method: 'POST' }),
  adminUnpublishProblem: (id: string) =>
    request<{ problem: AdminProblem }>(`/admin/problems/${id}/unpublish`, { method: 'POST' }),
  adminCloneProblem: (id: string) =>
    request<{ problem: AdminProblem }>(`/admin/problems/${id}/clone`, { method: 'POST' }),
  adminDeleteProblem: (id: string) =>
    request<void>(`/admin/problems/${id}`, { method: 'DELETE' }),
  adminListTestCases: (problemId: string) =>
    request<{ testCases: AdminTestCase[] }>(`/admin/problems/${problemId}/test-cases`),
  adminCreateUploadUrls: (
    problemId: string,
    cases: { kind: TestCaseKind; weight?: number; inputSizeBytes: number; outputSizeBytes: number }[],
  ) =>
    request<UploadUrlsResponse>(`/admin/problems/${problemId}/test-cases/upload-urls`, {
      method: 'POST',
      body: JSON.stringify({ cases }),
    }),
  adminConfirmTestCases: (problemId: string, testCaseIds: string[]) =>
    request<{ results: { id: string; result: string; reason?: string }[] }>(
      `/admin/problems/${problemId}/test-cases/confirm`,
      { method: 'POST', body: JSON.stringify({ testCaseIds }) },
    ),
  adminDeleteTestCase: (problemId: string, caseId: string) =>
    request<void>(`/admin/problems/${problemId}/test-cases/${caseId}`, { method: 'DELETE' }),
  adminGetContestProblems: (contestId: string) =>
    request<{ problems: ContestProblemAdminItem[] }>(`/admin/contests/${contestId}/problems`),
  adminSetContestProblems: (contestId: string, problems: { problemId: string; points: number }[]) =>
    request<{ problems: ContestProblemAdminItem[] }>(`/admin/contests/${contestId}/problems`, {
      method: 'PUT',
      body: JSON.stringify({ problems }),
    }),

  // Virtual Contests
  startVirtualSession: (contestId: string) =>
    request<{ session: VirtualSession }>(`/contests/${contestId}/virtual/start`, { method: 'POST' }),
  listVirtualSessions: (contestId: string) =>
    request<{ items: VirtualSession[] }>(`/contests/${contestId}/virtual/sessions`),

  // MCQ Assessments (Student)
  listAssessments: () => request<{ items: StudentAssessmentItem[]; total: number; serverTime: string }>('/assessments?limit=50'),
  startOrResumeAssessment: (assessmentId: string) =>
    request<AttemptStateResponse>(`/assessments/${assessmentId}/attempt`, { method: 'POST' }),
  autosaveAssessmentAnswer: (assessmentId: string, questionId: string, selectedOptionIds: string[]) =>
    request<{ saved: boolean; updatedAt: string }>(`/assessments/${assessmentId}/attempt/answers`, {
      method: 'PUT',
      body: JSON.stringify({ questionId, selectedOptionIds }),
    }),
  submitAssessmentAttempt: (assessmentId: string) =>
    request<{ result: AttemptResult }>(`/assessments/${assessmentId}/attempt/submit`, { method: 'POST' }),
  getAssessmentResult: (assessmentId: string) =>
    request<{ result: AttemptResult }>(`/assessments/${assessmentId}/result`),

  // MCQ Assessments (Admin)
  adminListAssessments: () => request<{ items: AdminAssessment[]; total: number }>('/admin/assessments?limit=50'),
  adminGetAssessment: (id: string) =>
    request<{ assessment: AdminAssessment & { questions: AdminAssessmentQuestion[] } }>(`/admin/assessments/${id}`),
  adminCreateAssessment: (body: Record<string, unknown>) =>
    request<{ assessment: AdminAssessment }>('/admin/assessments', { method: 'POST', body: JSON.stringify(body) }),
  adminUpdateAssessment: (id: string, body: Record<string, unknown>) =>
    request<{ assessment: AdminAssessment }>(`/admin/assessments/${id}`, { method: 'PATCH', body: JSON.stringify(body) }),
  adminAddQuestion: (
    assessmentId: string,
    body: {
      prompt: string
      type: QuestionType
      marks: number
      negativeMarks: number
      options: { text: string; isCorrect: boolean }[]
    },
  ) =>
    request<{ question: AdminAssessmentQuestion }>(`/admin/assessments/${assessmentId}/questions`, {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  adminDeleteQuestion: (assessmentId: string, questionId: string) =>
    request<void>(`/admin/assessments/${assessmentId}/questions/${questionId}`, { method: 'DELETE' }),
  adminPublishAssessment: (id: string) =>
    request<{ assessment: AdminAssessment }>(`/admin/assessments/${id}/publish`, { method: 'POST' }),
  adminArchiveAssessment: (id: string) =>
    request<{ assessment: AdminAssessment }>(`/admin/assessments/${id}/archive`, { method: 'POST' }),

  // Integrity Events
  recordIntegrityEvent: (body: {
    contestId?: string
    assessmentId?: string
    attemptId?: string
    type: IntegrityEventType
    metadata?: Record<string, unknown>
  }) =>
    request<{ event: { id: string; type: IntegrityEventType; recordedAt: string } }>('/integrity-events', {
      method: 'POST',
      body: JSON.stringify(body),
    }),
  adminListContestIntegrity: (contestId: string) =>
    request<{ total: number; items: AdminIntegrityEvent[] }>(`/admin/integrity-events/contests/${contestId}?limit=200`),
  adminListAssessmentIntegrity: (assessmentId: string) =>
    request<{ total: number; items: AdminIntegrityEvent[] }>(`/admin/integrity-events/assessments/${assessmentId}?limit=200`),
}
