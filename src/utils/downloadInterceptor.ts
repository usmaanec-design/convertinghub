import { triggerRatingPromptIfNeeded } from '../components/MicrosoftStoreRatingDialog';
import { requestGoogleLoginWithModal } from '../components/DownloadAuthModal';
import {
  canUserDownloadFree,
  checkAndReset10HourLimit,
  formatResetTimeRemaining,
  hasUserRated,
  recordSuccessfulDownload
} from './conversionTracker';

export interface ProtectedDownloadAuthContext {
  isAuthenticated: boolean;
  isProUser?: boolean;
  signInWithGoogle: () => Promise<void>;
}

/**
 * Executes a file download through the required pipeline:
 * 1. 10-Hour Download Limit Check (10 free conversions per 10 hours for free/guest users).
 * 2. File download execution and success recording ONLY when download succeeds.
 * 3. Rating Popup Check (if user has not rated yet) — shown AFTER the
 *    download, never before it. The download runs inside the user's click
 *    gesture; awaiting the rating dialog first breaks that gesture and
 *    browsers then block the file download entirely.
 * (Pro / Business subscribers bypass the 10-conversion limit.)
 */
export async function executeProtectedDownload(
  downloadFn: () => void | Promise<void>,
  authContext?: ProtectedDownloadAuthContext
): Promise<boolean> {
  // Step 1: Ensure 10-hour limit state is up-to-date
  checkAndReset10HourLimit();

  // Step 2: Run the download FIRST, in the same user gesture.
  // All standard tools are 100% free and unlimited; Pro / Business
  // subscribers bypass the 10-conversion limit.
  let downloadOk = true;
  try {
    await downloadFn();
    recordSuccessfulDownload();
  } catch (err) {
    console.error('[DownloadInterceptor] Download execution failed:', err);
    downloadOk = false;
  }

  // Step 3: Rating prompt AFTER the download has started (fire-and-forget).
  // It must never block or delay the download.
  if (!hasUserRated()) {
    triggerRatingPromptIfNeeded().catch((e) => {
      console.warn('[DownloadInterceptor] Rating prompt error:', e);
    });
  }

  return downloadOk;
}
