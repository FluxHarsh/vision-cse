export type ArenaRole = 'STUDENT' | 'ADMIN' | 'DEVELOPER'
export type Language = 'CPP' | 'JAVA' | 'PYTHON' | 'JAVASCRIPT'
export type Difficulty = 'EASY' | 'MEDIUM' | 'HARD'
export type ContestPhase = 'draft' | 'upcoming' | 'running' | 'ended' | 'archived'
export type Verdict =
  | 'ACCEPTED'
  | 'WRONG_ANSWER'
  | 'TIME_LIMIT_EXCEEDED'
  | 'MEMORY_LIMIT_EXCEEDED'
  | 'RUNTIME_ERROR'
  | 'COMPILATION_ERROR'

export interface ArenaUser {
  id: string
  email: string
  name: string | null
  scholarNumber: string | null
  role: ArenaRole
}

export interface StudentContest {
  id: string
  title: string
  description: string
  phase: 'upcoming' | 'running' | 'ended'
  startsAt: string
  endsAt: string
  durationMinutes: number
  startsInSeconds: number | null
  endsInSeconds: number | null
  registration: {
    state: 'not_open' | 'open' | 'closed'
    opensAt: string | null
    closesAt: string
    isRegistered: boolean
  }
  problemCount: number
  virtualEnabled: boolean
  serverTime: string
}

export interface ContestProblemListItem {
  label: string
  position: number
  points: number
  title: string
  difficulty: Difficulty
}

export interface StudentProblemDetail {
  id: string
  label: string
  points: number
  title: string
  statement: string
  inputFormat: string
  outputFormat: string
  constraints: string
  difficulty: Difficulty
  timeLimitMs: number
  memoryLimitMb: number
  allowedLanguages: Language[]
  samples: { input: string; output: string }[]
}

export interface SubmissionSummary {
  id: string
  contestId: string
  problemId: string
  virtualSessionId: string | null
  language: Language
  status: 'QUEUED' | 'RUNNING' | 'JUDGED' | 'INFRA_FAILURE'
  verdict: Verdict | null
  score: number
  maxScore: number
  passedTests: number
  totalTests: number
  executionTimeMs: number | null
  memoryUsedKb: number | null
  submittedAt: string
  judgedAt: string | null
}

export interface SubmissionDetail extends SubmissionSummary {
  sourceCode: string
  compileOutput: string | null
  errorMessage: string | null
  tests: {
    position: number
    kind: 'SAMPLE' | 'HIDDEN'
    verdict: Verdict | null
    timeMs: number | null
    memoryKb: number | null
  }[]
}

export interface SampleRunResult {
  label: string
  status: string
  stdout: string | null
  stderr: string | null
  compileOutput: string | null
  timeMs: number | null
  memoryKb: number | null
  passed: boolean | null
}

export interface LeaderboardEntry {
  rank: number
  userId: string
  name: string | null
  scholarNumber: string | null
  totalPoints: number
  totalPenaltyMinutes: number
  solvedCount: number
  problems: Record<
    string,
    {
      score: number
      solved: boolean
      wrongAttempts: number
      solveTimeMinutes: number | null
      penaltyMinutes: number
    }
  >
}

export interface LeaderboardResponse {
  contestId: string
  frozen: boolean
  total: number
  items: LeaderboardEntry[]
  myEntry: LeaderboardEntry | null
}

export interface AdminContest {
  id: string
  title: string
  description: string
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'
  phase: ContestPhase
  startsAt: string
  endsAt: string
  registrationOpensAt: string | null
  registrationClosesAt: string | null
  penaltyPerWrongMinutes: number
  partialScoring: boolean
  virtualEnabled: boolean
  createdAt: string
}

export interface AdminProblem {
  id: string
  title: string
  statement: string
  inputFormat: string
  outputFormat: string
  constraints: string
  difficulty: Difficulty
  timeLimitMs: number
  memoryLimitMb: number
  allowedLanguages: Language[]
  status: 'DRAFT' | 'PUBLISHED'
  createdAt: string
}

export interface AdminDashboardStats {
  counts: {
    users: number
    contests: number
    problems: number
    assessments: number
  }
  submissions: {
    queued: number
    running: number
    infraFailure: number
  }
  queue: {
    enabled: boolean
    waiting: number
    active: number
    delayed: number
    failed: number
  }
  judge0: {
    ok: boolean
    version?: string
    error?: string
  }
  serverTime: string
}

// ---- Test Cases (Admin Uploader) --------------------------------------------
export type TestCaseKind = 'SAMPLE' | 'HIDDEN'
export type TestCaseStatus = 'PENDING' | 'READY'

export interface AdminTestCase {
  id: string
  position: number
  kind: TestCaseKind
  weight: number
  inputSizeBytes: number
  outputSizeBytes: number
  status: TestCaseStatus
  createdAt: string
}

export interface UploadUrlsResponse {
  expiresInSeconds: number
  cases: {
    id: string
    position: number
    kind: TestCaseKind
    weight: number
    input: { method: 'PUT'; url: string; sizeBytes: number }
    output: { method: 'PUT'; url: string; sizeBytes: number }
  }[]
}

export interface ContestProblemAdminItem {
  label: string
  position: number
  points: number
  problemId: string
  title: string
  status: 'DRAFT' | 'PUBLISHED'
}

// ---- Virtual Contests -------------------------------------------------------
export interface VirtualSession {
  id: string
  contestId: string
  startedAt: string
  endsAt: string
  active?: boolean
  remainingSeconds: number
}

// ---- MCQ Assessments --------------------------------------------------------
export type QuestionType = 'SINGLE_CHOICE' | 'MULTIPLE_CHOICE'
export type AttemptStatus = 'IN_PROGRESS' | 'SUBMITTED' | 'AUTO_SUBMITTED'

export interface StudentAssessmentItem {
  id: string
  title: string
  description: string
  phase: 'upcoming' | 'running' | 'ended'
  startsAt: string
  endsAt: string
  durationMinutes: number
  questionCount: number
  attempt: {
    id: string
    status: AttemptStatus
    deadlineAt: string
    submittedAt: string | null
  } | null
}

export interface StudentQuestion {
  id: string
  prompt: string
  type: QuestionType
  marks: number
  negativeMarks: number
  options: { id: string; text: string }[]
}

export interface AttemptStateResponse {
  attempt: {
    id: string
    assessmentId: string
    status: AttemptStatus
    startedAt: string
    deadlineAt: string
    submittedAt: string | null
    remainingSeconds: number
  }
  questions: StudentQuestion[]
  answers: { questionId: string; selectedOptionIds: string[] }[]
  serverTime: string
}

export interface AttemptResult {
  id: string
  status: AttemptStatus
  submittedAt: string | null
  resultsReleased: boolean
  score?: number | null
  maxScore?: number | null
  correctCount?: number | null
  wrongCount?: number | null
  skippedCount?: number | null
}

export interface AdminAssessment {
  id: string
  title: string
  description: string
  status: 'DRAFT' | 'PUBLISHED' | 'ARCHIVED'
  startsAt: string
  endsAt: string
  durationMinutes: number
  shuffleQuestions: boolean
  shuffleOptions: boolean
  showResultImmediately: boolean
  _count?: { questions: number; attempts: number }
}

export interface AdminAssessmentQuestion {
  id: string
  position: number
  prompt: string
  type: QuestionType
  marks: number
  negativeMarks: number
  options: { id: string; position: number; text: string; isCorrect: boolean }[]
}

// ---- Integrity Events -------------------------------------------------------
export type IntegrityEventType =
  | 'TAB_SWITCH'
  | 'WINDOW_BLUR'
  | 'FULLSCREEN_EXIT'
  | 'COPY_ATTEMPT'
  | 'PASTE_ATTEMPT'
  | 'RIGHT_CLICK'
  | 'DEVTOOLS_OPEN'
  | 'OTHER'

export interface AdminIntegrityEvent {
  id: string
  userId: string
  contestId: string | null
  assessmentId: string | null
  attemptId: string | null
  type: IntegrityEventType
  metadata: Record<string, unknown> | null
  recordedAt: string
  user: {
    id: string
    name: string | null
    email: string
    scholarNumber: string | null
  }
}
