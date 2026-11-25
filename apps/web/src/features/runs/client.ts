import { createRunnerClient } from "@kipivo/runtime/client";

export const localRuns = createRunnerClient((suffix, init) =>
  fetch(`/api/local/runs${suffix}`, init),
);
