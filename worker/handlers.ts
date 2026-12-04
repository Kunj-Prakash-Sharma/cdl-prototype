import { GUEST_CLEANUP_CRON, GUEST_CLEANUP_JOB, guestCleanupHandler } from "./guest-cleanup";
import type { JobHandler } from "@/integrations/queue";
import {
  FILES_PURGE_JOB,
  LESSON_PURGE_JOB,
  UPLOAD_SWEEP_CRON,
  UPLOAD_SWEEP_JOB,
  VIDEO_PURGE_JOB,
  filesPurgeHandler,
  lessonPurgeHandler,
  uploadSweepHandler,
  videoPurgeHandler,
} from "@/modules/catalog/service";
import {
  ALERT_SWEEP_CRON,
  ALERT_SWEEP_JOB,
  CALLBACK_ALERT_JOB,
  alertSweepHandler,
  callbackAlertHandler,
} from "@/modules/leads/service";
import { RECEIPT_JOB, receiptHandler } from "@/modules/commerce/service";

/** Job name -> handler. Modules add their jobs here (e.g. "email.send", "video.sync"). */
export const handlers: Record<string, JobHandler> = {
  [CALLBACK_ALERT_JOB]: callbackAlertHandler,
  [ALERT_SWEEP_JOB]: alertSweepHandler,
  [GUEST_CLEANUP_JOB]: guestCleanupHandler,
  [VIDEO_PURGE_JOB]: videoPurgeHandler,
  [LESSON_PURGE_JOB]: lessonPurgeHandler,
  [FILES_PURGE_JOB]: filesPurgeHandler,
  [UPLOAD_SWEEP_JOB]: uploadSweepHandler,
  [RECEIPT_JOB]: receiptHandler,
};

/** Job name -> cron (UTC). Every scheduled job must also be in `handlers`. */
export const schedules: Record<string, string> = {
  [ALERT_SWEEP_JOB]: ALERT_SWEEP_CRON,
  [GUEST_CLEANUP_JOB]: GUEST_CLEANUP_CRON,
  [UPLOAD_SWEEP_JOB]: UPLOAD_SWEEP_CRON,
};
