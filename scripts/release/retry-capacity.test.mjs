import assert from "node:assert/strict";
import { test } from "node:test";
import { retryRelease } from "./retry-capacity.mjs";

const run = {
  id: 42,
  path: ".github/workflows/release.yml",
  event: "push",
  head_branch: "v0.1.4",
  status: "completed",
  conclusion: "failure",
  run_attempt: 1,
};
const blocked = { id: 7, conclusion: "cancelled", runner_id: 0, steps: [] };
const notes = [
  {
    annotation_level: "failure",
    message:
      "The job was not acquired by Runner of type hosted even after multiple attempts",
  },
  {
    annotation_level: "notice",
    message:
      "Due to capacity constraints, jobs targeting macOS arm64 runners may experience longer queue times.",
  },
];

function simulate({
  event = run,
  jobs = [blocked],
  annotations = notes,
  current = event,
  count = jobs.length,
} = {}) {
  const posts = [];
  const result = retryRelease(event, (path, method) => {
    if (method === "POST") return posts.push(path);
    if (path === "actions/runs/42") return current;
    if (
      path === `actions/runs/42/attempts/${event.run_attempt}/jobs?per_page=100`
    )
      return { jobs, total_count: count };
    assert.match(path, /^check-runs\/(7|8)\/annotations\?per_page=100$/);
    return annotations;
  });
  assert.deepEqual(posts, result ? ["actions/runs/42/rerun-failed-jobs"] : []);
  return result;
}

test("retry only the failed release jobs once per eligible attempt", () => {
  assert.ok(
    simulate({
      jobs: [
        blocked,
        { ...blocked, id: 8 },
        { conclusion: "success" },
        { conclusion: "skipped" },
      ],
    }),
  );
  assert.ok(simulate({ event: { ...run, run_attempt: 2 } }));
});
test("test failures, mixed failures, incomplete data and other cancellations stop the release", () => {
  const failed = {
    conclusion: "failure",
    runner_id: 123,
    steps: [{ conclusion: "failure" }],
  };
  for (const jobs of [
    [failed],
    [blocked, failed],
    [{ ...blocked, steps: failed.steps }],
    [{ ...blocked, runner_id: 123 }],
    [],
    [{ conclusion: "timed_out" }],
  ])
    assert.equal(simulate({ jobs }), false);
  for (const annotations of [
    [],
    [notes[0]],
    [notes[1]],
    [...notes, { annotation_level: "failure", message: "test failure" }],
  ])
    assert.equal(simulate({ annotations }), false);
  assert.equal(simulate({ count: 101 }), false);
});
test("reject non-release events, exhausted retries and stale events", () => {
  for (const change of [
    { event: "pull_request" },
    { event: "workflow_dispatch" },
    { conclusion: "cancelled" },
    { head_branch: "main" },
    { path: "other.yml" },
    { run_attempt: 3 },
  ])
    assert.equal(simulate({ event: { ...run, ...change } }), false);
  assert.equal(simulate({ current: { ...run, run_attempt: 2 } }), false);
});
