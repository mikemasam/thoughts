import * as Sentry from "@sentry/react";

Sentry.init({
  dsn: "https://d2ae6065a84a82e97b76b2bde49cbc8e@o4511586682732544.ingest.de.sentry.io/4511586686402640",
  enableLogs: true,
});

export const SentryReactConfig = {
  // Callback called when an error is thrown and not caught by an ErrorBoundary.
  onUncaughtError: Sentry.reactErrorHandler((error, errorInfo) => {
    console.warn("Uncaught error", error, errorInfo.componentStack);
  }),
  // Callback called when React catches an error in an ErrorBoundary.
  onCaughtError: Sentry.reactErrorHandler(),
  // Callback called when React automatically recovers from errors.
  onRecoverableError: Sentry.reactErrorHandler(),
};
