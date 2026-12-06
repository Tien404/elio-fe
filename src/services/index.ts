import { apiQuiz } from '@/api/quiz'
export { getOwnQuizResults } from '@/api/quiz'
import { apiIdentity } from '@/api/identity'
import { apiAdmin } from '@/api/administration'
import { apiCourses } from '@/api/courses'
import { apiContent, apiFiles } from '@/api/content'
import { apiAssessment } from '@/api/assessment'
export {
  getMvpSubmissions,
  getMvpSubmissionHistory,
  getPublishedAssignmentResults,
} from '@/api/assessment'
import { apiAssignmentPdf, apiQuizPdf } from '@/api/pdf-import'
import { apiPersonal } from '@/api/personal'
import type { PersonalService } from '@/services/personal-contracts'
import type { AdminService } from '@/services/admin-contracts'
import type { QuizService } from '@/services/quiz-contracts'
import type { AssessmentService } from '@/services/assessment-contracts'
import type { CourseService, ContentService } from '@/services/course-contracts'
import type { IdentityService, WorkspaceService, FileService } from '@/services/contracts'
import { ServiceError } from '@/services/errors'

export const quizPdf = apiQuizPdf
export const assignmentPdf = apiAssignmentPdf

const unavailable = async (): Promise<never> => {
  throw new ServiceError(501, 'This feature is unavailable.')
}

const apiWorkspace: WorkspaceService = {
  listOfferings: async () =>
    (await apiCourses.list({ pageSize: 100 })).items.map((v) => v.offering),
  downloadDemoAsset: unavailable,
}

export const services: {
  personal: PersonalService
  admin: AdminService
  quiz: QuizService
  assessment: AssessmentService
  identity: IdentityService
  workspace: WorkspaceService
  files: FileService
  courses: CourseService
  content: ContentService
} = {
  personal: apiPersonal,
  admin: apiAdmin,
  quiz: apiQuiz,
  assessment: apiAssessment,
  courses: apiCourses,
  content: apiContent,
  identity: apiIdentity,
  workspace: apiWorkspace,
  files: apiFiles,
}

export const sessionLifecycle = {
  remainingMs(expiresAt: string) {
    return Date.parse(expiresAt) - Date.now()
  },
  subscribe(_onChange: () => void, onExpired: () => void) {
    window.addEventListener('elio:expired', onExpired)
    return () => {
      window.removeEventListener('elio:expired', onExpired)
    }
  },
}
