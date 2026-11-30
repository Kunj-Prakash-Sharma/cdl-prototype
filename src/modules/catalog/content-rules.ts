// Limits for lesson and course text and for resource files (docs/specs/course-content.md). Constants only, no server
// code, so the admin dialogs (client) and the services (server) validate against the same numbers.

export const DESCRIPTION_MIN = 20;
export const DESCRIPTION_MAX = 1000;
export const COURSE_DESCRIPTION_MIN = 20;
export const COURSE_DESCRIPTION_MAX = 2000;

export const SKILL_MIN_LENGTH = 2;
export const SKILL_MAX_LENGTH = 40;
export const MAX_SKILLS = 8;
export const MAX_SUGGESTIONS = 6;
/** The course page shows at most this many skills (the union of its published lessons' skills). */
export const MAX_COURSE_SKILLS = 12;

export const OUTCOME_MIN_LENGTH = 3;
export const OUTCOME_MAX_LENGTH = 120;
export const MAX_OUTCOMES = 8;

export const RESOURCE_MAX_BYTES = 50 * 1024 * 1024; // 50 MB
export const MAX_RESOURCES_PER_LESSON = 10;
export const RESOURCE_TITLE_MAX = 80;
export const RESOURCE_FILE_NAME_MAX = 100;
/** A learner's download link lives this long. */
export const RESOURCE_LINK_SEC = 300;
