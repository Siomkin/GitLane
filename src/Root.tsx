import { useTranslation } from "react-i18next";

import App from "./App";
import { cn } from "./lib/cn";
import { ErrorBoundary } from "./components/ui/ErrorBoundary";
import { ErrorFallback } from "./components/ui/ErrorFallback";
import { useLanguageSync } from "./hooks/useResolvedLanguage";
import { useResolvedTheme } from "./hooks/useResolvedTheme";

/** Full-window crash screen. App's `.dark` root is gone by now, so it applies
 * the resolved theme itself rather than flashing light in dark mode. */
const RootFallback = ({ message }: { message: string }) => {
  const theme = useResolvedTheme();
  const { t } = useTranslation("chrome");
  return (
    <div className={cn(theme === "dark" && "dark")}>
      <ErrorFallback
        message={t("rootError.message", { message })}
        onRetry={() => window.location.reload()}
        retryLabel={t("rootError.reload")}
        className="h-screen bg-neutral-100 text-neutral-600 dark:bg-neutral-900 dark:text-neutral-300"
      />
    </div>
  );
};

/** The last-resort boundary: a render error that escapes every narrower one
 * shows a full-window Reload screen instead of an empty window background. */
export const Root = () => {
  useLanguageSync();
  return (
    <ErrorBoundary fallback={({ error }) => <RootFallback message={error.message} />}>
      <App />
    </ErrorBoundary>
  );
};
