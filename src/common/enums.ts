// Verdict of the OCR event (spec §4.1)
export enum Verdict {
  ACCEPTED = 'ACCEPTED',
  REVIEW = 'REVIEW',
  REJECTED = 'REJECTED',
}

// @deprecated legacy single-value reason enums (spec §4.1, pre-2026-08).
// The Android sync client no longer sends `rejection_reason` / `human_bypass_reason` —
// both technician reason pickers now feed a single `rejection_reasons: string[]` field
// (app-defined, open-ended string ids — see ReadRecordDto.rejection_reasons). These
// enums/columns are retained read-only so historical rows ingested before the app
// change stay queryable; nothing writes them going forward.
export enum RejectionReason {
  NO_METER = 'NO METER',
  SCREEN_OFF = 'SCREEN OFF',
  GLARE = 'GLARE',
  OBSCURED = 'OBSCURED',
  TILT = 'TILT',
  UNREADABLE = 'UNREADABLE',
}

// @deprecated see RejectionReason above — same migration, same reasoning.
export enum HumanBypassReason {
  MISSING_METER = 'MISSING METER',
  METER_BROKEN = 'METER BROKEN',
}

/**
 * How a capture attempt ended. A capture session is the group of photos a technician
 * took for one meter (§4.3) — identified by `capture_session_id`, ordered by
 * `capture_attempt`, with one row per photo.
 *
 * Every photo is uploaded, including ones the technician never acted on: the app
 * queues a record the moment the shutter fires, so closing the app mid-session still
 * lands the photo here. That means a session may legitimately have no FINAL row.
 *
 * Records ingested before the app started sending capture fields have no session and
 * default to FINAL (attempt 1), which is what they effectively were.
 */
export enum CaptureStatus {
  /** The attempt the technician submitted — or reported an issue on. At most one per session. */
  FINAL = 'FINAL',

  /** The technician saw this photo's result and went back to the camera for a better one. */
  RETAKEN = 'RETAKEN',

  /**
   * Captured but never resolved — the app was closed (or the technician walked away)
   * before this photo was either submitted or explicitly retaken. Real capture data,
   * but not a decision: exclude it when measuring what technicians actually reported.
   */
  ABANDONED = 'ABANDONED',
}

// Device-reported sync lifecycle (spec §3.3). Backend stores SYNCED on successful ingest.
export enum SyncStatus {
  PENDING = 'PENDING',
  SYNCED = 'SYNCED',
  FAILED = 'FAILED',
}

// Per-record ingestion outcome returned to the device (spec §3.3)
export enum IngestStatus {
  SUCCESS = 'SUCCESS',
  FAILED = 'FAILED',
}
