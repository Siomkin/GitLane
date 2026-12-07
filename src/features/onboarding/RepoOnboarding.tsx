// Repository onboarding (GL-38). Shown two ways:
//  - as the start-state experience when no repo is open (App renders it inline), and
//  - as a dismissible overlay raised from the tab strip's "+" while a repo is
//    open (`mode: overlay`) so clone / init / open are reachable mid-session.
// A small state machine (useOnboarding) drives seven screens: pick an action +
// recents (home), the clone form → live progress → error/success, and the init
// form → empty-repo success.

import { useTranslation } from "react-i18next";
import { useEscapeOwner } from "@/components/chrome/overlays/dialogs/frame";
import { CloneForm } from "./screens/clone-form";
import { CloneProgress } from "./screens/CloneProgress";
import { HomeScreen } from "./screens/HomeScreen";
import { InitForm } from "./screens/InitForm";
import { OnboardingError } from "./screens/error";
import { OnboardingSuccess } from "./screens/OnboardingSuccess";
import { ChevronLeft } from "./icons";
import { useOnboarding } from "./flows/useOnboarding";
import { ONBOARDING_MODE } from "./onboarding";

type RepoOnboardingProps =
  | { mode: typeof ONBOARDING_MODE.Inline }
  | { mode: typeof ONBOARDING_MODE.Overlay; onClose: () => void };

export const RepoOnboarding = (props: RepoOnboardingProps) => {
  const { t } = useTranslation("onboarding");
  const onClose = props.mode === ONBOARDING_MODE.Overlay ? props.onClose : undefined;
  // Overlay mode: opening a repo (or pressing Close) dismisses the overlay.
  const ob = useOnboarding(onClose);

  // Escape closes the overlay (no-op in inline start-state mode). It joins the
  // dialogs' Escape stack, so Escape in Settings raised over it closes Settings only.
  useEscapeOwner(onClose, onClose !== undefined);

  const body = (
    <>
      {ob.screen === "home" && <HomeScreen ob={ob} />}
      {ob.screen === "clone" && <CloneForm ob={ob} />}
      {ob.screen === "progress" && <CloneProgress ob={ob} />}
      {ob.screen === "error" && <OnboardingError ob={ob} />}
      {ob.screen === "init" && <InitForm ob={ob} />}
      {(ob.screen === "empty" || ob.screen === "opened") && <OnboardingSuccess ob={ob} />}
    </>
  );

  // Inline start-state: fill the area App reserves when no repo is open.
  if (props.mode === ONBOARDING_MODE.Inline) {
    return <main className="min-h-0 flex-1 overflow-y-auto">{body}</main>;
  }

  // Overlay: a solid panel below the title bar (so tabs + window controls stay
  // usable as the way back), with an explicit Close affordance.
  return (
    <div className="fixed inset-x-0 bottom-0 top-12 z-40 flex flex-col bg-neutral-100 dark:bg-neutral-900">
      {/* No rule under the bar: the home screen's cards separate it, as the
          History view's cards do under the toolbar. */}
      {/* No bottom padding: the home screen's own 10px gutter spaces the cards. */}
      <div className="flex shrink-0 items-center px-4 pt-1">
        <button type="button"
          onClick={props.onClose}
          className="flex items-center gap-1.5 rounded-lg px-2 py-1 text-[13px] font-medium text-neutral-500 hover:bg-black/5 hover:text-neutral-800 dark:hover:bg-white/5 dark:hover:text-neutral-200"
        >
          <ChevronLeft className="h-4 w-4" />
          {t("actions.close")}
        </button>
      </div>
      <main className="min-h-0 flex-1 overflow-y-auto">{body}</main>
    </div>
  );
};
