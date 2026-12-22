import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import { testVersion } from "./inventory.mjs";

const unavailable =
  "The job was not acquired by Runner of type hosted even after multiple attempts";

export function retryRelease(run, api) {
  if (
    run.path !== ".github/workflows/release.yml" ||
    run.event !== "push" ||
    run.conclusion !== "failure" ||
    ![1, 2].includes(run.run_attempt) ||
    !run.head_branch?.startsWith("v") ||
    !testVersion.test(run.head_branch.slice(1))
  )
    return false;

  const path = `actions/runs/${run.id}`;
  const { jobs, total_count } = api(
    `${path}/attempts/${run.run_attempt}/jobs?per_page=100`,
  );
  // Never decide on a partial list or retry a mixed failure.
  if (jobs.length !== total_count) return false;
  const blocked = jobs.filter(
    (j) => !["success", "skipped"].includes(j.conclusion),
  );
  if (!blocked.length) return false;
  for (const job of blocked) {
    if (
      !["cancelled", "failure"].includes(job.conclusion) ||
      job.runner_id !== 0 ||
      job.steps.length !== 0
    )
      return false;
    const notes = api(`check-runs/${job.id}/annotations?per_page=100`);
    const errors = notes.filter((n) => n.annotation_level === "failure");
    if (
      notes.length >= 100 ||
      errors.length !== 1 ||
      errors[0].message !== unavailable ||
      !notes.some(
        (n) =>
          n.annotation_level === "notice" &&
          n.message.startsWith("Due to capacity constraints,"),
      )
    )
      return false;
  }

  // A manual rerun may already have superseded this event.
  const current = api(path);
  if (
    current.run_attempt !== run.run_attempt ||
    current.status !== "completed" ||
    current.conclusion !== "failure"
  )
    return false;
  api(`${path}/rerun-failed-jobs`, "POST");
  return true;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const { workflow_run: run } = JSON.parse(
    readFileSync(process.env.GITHUB_EVENT_PATH, "utf8"),
  );
  const retried = retryRelease(run, (path, method = "GET") => {
    const response = execFileSync(
      "gh",
      [
        "api",
        "--method",
        method,
        `repos/${process.env.GITHUB_REPOSITORY}/${path}`,
      ],
      { encoding: "utf8" },
    );
    if (method === "GET") return JSON.parse(response);
  });
  console.log(
    retried
      ? "Requested retry of blocked release jobs."
      : "No retry. Capacity criteria not met or run superseded.",
  );
}
