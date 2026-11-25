import "@tanstack/react-start/server-only";
import { createApiClient } from "@kipivo/orpc/client";
import { getServerEnv } from "@/env";

export function getInstallClient() {
  const { apiOrigin } = getServerEnv();
  return apiOrigin ? createApiClient(apiOrigin) : undefined;
}
