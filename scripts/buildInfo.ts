import { randomBytes } from "node:crypto";
import pkg from "../package.json" with { type: "json" };

const { version } = pkg;

// Called once per Vite build. No device or document information is involved.
export function buildInfo(env: NodeJS.ProcessEnv) {
  if (env.GITHUB_ACTIONS !== "true")
    return { version, buildId: "local-" + randomBytes(16).toString("hex") };

  const {
    GITHUB_RUN_ID: run,
    GITHUB_RUN_ATTEMPT: attempt,
    PDF_BUILD_TARGET: target = "web",
    GITHUB_SHA: commit,
  } = env;
  if (
    !/^[1-9]\d*$/.test(run ?? "") ||
    !/^[1-9]\d*$/.test(attempt ?? "") ||
    !/^[a-z0-9-]+$/.test(target) ||
    !/^[0-9a-f]{40}$/.test(commit ?? "")
  )
    throw Error("Incomplete or invalid GitHub build metadata");

  return { version, buildId: `${run}.${attempt}-${target}`, commit };
}
