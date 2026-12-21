import { expect, test } from "vitest";
import { buildInfo } from "../scripts/buildInfo";
import { version } from "../package.json";

const mac = {
  GITHUB_ACTIONS: "true",
  GITHUB_RUN_ID: "12345678901",
  GITHUB_RUN_ATTEMPT: "1",
  GITHUB_SHA: "a".repeat(40),
  PDF_BUILD_TARGET: "macos-apple-silicon",
};

test("a GitHub build is stable within a job and distinct per run, retry and platform", () => {
  const info = buildInfo(mac);
  expect(info).toEqual({
    version,
    buildId: "12345678901.1-macos-apple-silicon",
    commit: mac.GITHUB_SHA,
  });
  expect(buildInfo({ ...mac, UNRELATED: "private" })).toEqual(info);
  for (const overrides of [
    { GITHUB_RUN_ID: "12345678902" },
    { GITHUB_RUN_ATTEMPT: "2" },
    { PDF_BUILD_TARGET: "macos-intel" },
    { PDF_BUILD_TARGET: undefined },
  ])
    expect(buildInfo({ ...mac, ...overrides }).buildId).not.toBe(info.buildId);
});

test("missing or invalid CI data cannot silently produce an ambiguous ID", () => {
  for (const overrides of [
    { GITHUB_RUN_ID: "" },
    { GITHUB_RUN_ATTEMPT: undefined },
    { GITHUB_SHA: "ab" },
    { PDF_BUILD_TARGET: "../app" },
  ])
    expect(() => buildInfo({ ...mac, ...overrides })).toThrow(/metadata/);
});

test("independent local builds have distinct IDs without a Git checkout", () => {
  const info = buildInfo({});
  expect(info.buildId).toMatch(/^local-[a-f0-9]{32}$/);
  expect(buildInfo({}).buildId).not.toBe(info.buildId);
});
