import { database } from "@kipivo/db";
import { envs, resolveAuthSettings } from "./env";
import { createAuthRuntime } from "./runtime";

const settings = resolveAuthSettings(envs(), database !== null);
const runtime = settings && database ? createAuthRuntime(database, settings) : null;
export const auth = runtime?.auth ?? null;
export const closeAuth = async () => runtime?.close();
