export function sanitizeCrashEvent(event) {
  const sanitized = {
    event_id: event.event_id,
    timestamp: event.timestamp,
    platform: event.platform,
    release: event.release,
    dist: event.dist,
    environment: 'production',
    level: event.level,
    debug_meta: event.debug_meta,
  };

  if (event.exception?.values) {
    sanitized.exception = {
      values: event.exception.values.map(exception => ({
        type: 'ApplicationError',
        value: 'Application error',
        stacktrace: exception.stacktrace ? {
          frames: exception.stacktrace.frames?.map(frame => ({
            filename: frame.filename,
            function: frame.function,
            lineno: frame.lineno,
            colno: frame.colno,
            in_app: frame.in_app,
          })),
        } : undefined,
      })),
    };
  }

  return sanitized;
}

export function initializeCrashReporting() {
  const dsn = process.env.EXPO_PUBLIC_SENTRY_DSN?.trim();

  if (
    __DEV__ ||
    process.env.EXPO_PUBLIC_CRASH_REPORTING_ENABLED !== 'true' ||
    !dsn
  ) {
    return false;
  }

  try {
    const Sentry = require('@sentry/react-native');
    Sentry.init({
      dsn,
      environment: 'production',
      sendDefaultPii: false,
      enableNative: true,
      enableNativeCrashHandling: true,
      enableAutoSessionTracking: false,
      enableAutoPerformanceTracing: false,
      enableAutoBreadcrumbTracking: false,
      enableCaptureFailedRequests: false,
      enableUserInteractionTracing: false,
      enableAppHangTracking: false,
      enableWatchdogTerminationTracking: false,
      enableLogs: false,
      enableAutoConsoleLogs: false,
      attachScreenshot: false,
      attachViewHierarchy: false,
      tracesSampleRate: 0,
      profilesSampleRate: 0,
      replaysSessionSampleRate: 0,
      replaysOnErrorSampleRate: 0,
      maxBreadcrumbs: 0,
      beforeBreadcrumb: () => null,
      beforeSend: sanitizeCrashEvent,
    });

    return true;
  } catch {
    return false;
  }
}
