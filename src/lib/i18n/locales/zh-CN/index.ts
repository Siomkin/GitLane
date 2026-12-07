import common from "./common.json";
import chrome from "./chrome.json";
import settings from "./settings.json";
import onboarding from "./onboarding.json";
import navigation from "./navigation.json";
import graph from "./graph.json";
import changes from "./changes.json";
import review from "./review.json";
import conflicts from "./conflicts.json";
import pulls from "./pulls.json";
import terminal from "./terminal.json";
import errors from "./errors.json";

export const zhCN = {
  common,
  chrome,
  settings,
  onboarding,
  navigation,
  graph,
  changes,
  review,
  conflicts,
  pulls,
  terminal,
  errors,
} as const;

export default zhCN;
