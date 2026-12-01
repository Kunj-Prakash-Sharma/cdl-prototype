// PUBLIC interface of modules/catalog. Other modules and pages import only this file.
import { getCourse } from "./courses";

export { coursesForInterests } from "./suggestions";
/** True when the slug is in the course list (courses are still static data, D67). */
export const courseExists = (slug: string): boolean => getCourse(slug) !== undefined;
export type { CourseSuggestion, RiasecType } from "./suggestions";

// Video lessons (docs/specs/video.md). Admin functions assume the caller already ran requireAdmin().
export {
  FILES_PURGE_JOB,
  LESSON_PURGE_JOB,
  VIDEO_PURGE_JOB,
  filesPurgeHandler,
  lessonPurgeHandler,
  videoPurgeHandler,
} from "./jobs";
export {
  completeVideoUpload,
  createLesson,
  deleteLessonForever,
  getSkillVocabulary,
  listLessons,
  listVideoHistory,
  makeVideoLive,
  listTrash,
  moveLesson,
  removeLesson,
  restoreLesson,
  setPublished,
  startVideoUpload,
  updateLesson,
} from "./lessons";
export { getCourseContent, setCourseContent } from "./course-content";
// Real courses and the read layer for both kinds (docs/specs/add-course.md). `courseExists` above stays for the static
// list until the readers switch over.
export {
  courseSlugExists,
  createCourse,
  getCourseSummary,
  listCourses,
  publishCourse,
  unpublishCourse,
  updateCourse,
} from "./course-admin";
export { getPlayback, listProgress, saveProgress } from "./playback";
export {
  completeResourceUpload,
  deleteResource,
  getResourceDownload,
  listCourseResources,
  listCourseResourcesForLearners,
  renameResource,
  startResourceUpload,
} from "./resources-service";
export type {
  CatalogErrorCode,
  CatalogResult,
  CourseContentView,
  CourseFormResult,
  CourseKind,
  CourseSummary,
  LessonView,
  PlaybackResult,
  ProgressView,
  ResourceDownloadResult,
  ResourceView,
  TrashedLessonView,
  VideoHistoryEntry,
  VideoStateView,
} from "./types";
