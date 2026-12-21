import { test } from "node:test";
import assert from "node:assert/strict";
import {
  mkdtempSync,
  mkdirSync,
  writeFileSync,
  readFileSync,
  rmSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { resolve, join } from "node:path";
import { spawnSync } from "node:child_process";
import { androidBuildConfig, verifyAndroidPackage } from "./android-config.mjs";

test("temporary Android test keys use a separate identity; persistent builds retain the production app", () => {
  const base = { identifier: "io.example.pdf", productName: "PDF Viewer" };
  assert.deepEqual(androidBuildConfig(base, false), {
    identifier: "io.example.pdf.test",
    productName: "PDF Viewer Test",
  });
  assert.deepEqual(androidBuildConfig(base, true), {});
  assert.equal(
    verifyAndroidPackage(
      "package: name='io.example.pdf.test' versionCode='1'",
      base,
      false,
    ),
    "io.example.pdf.test",
  );
  assert.equal(
    verifyAndroidPackage(
      "package: name='io.example.pdf' versionCode='1'",
      base,
      true,
    ),
    "io.example.pdf",
  );
});

test("Android packaging rejects the production identity under an ephemeral test key", () => {
  const base = { identifier: "io.example.pdf", productName: "PDF Viewer" };
  assert.throws(
    () => verifyAndroidPackage("package: name='io.example.pdf'", base, false),
    /identity mismatch/,
  );
  assert.throws(
    () => verifyAndroidPackage("", base, false),
    /identity mismatch/,
  );
  assert.throws(
    () =>
      verifyAndroidPackage("package: name='io.example.pdf.test'", base, true),
    /identity mismatch/,
  );
});
const validate = resolve("scripts/release/validate.mjs"),
  publish = resolve("scripts/release/publish.mjs");
function fixture(version) {
  const dir = mkdtempSync(join(tmpdir(), "release-guard-"));
  mkdirSync(join(dir, "src-tauri"));
  const write = (name, value) =>
    writeFileSync(
      join(dir, name),
      typeof value === "string" ? value : JSON.stringify(value),
    );
  write("package.json", { version });
  write("package-lock.json", { version, packages: { "": { version } } });
  write("src-tauri/tauri.conf.json", { version });
  write("src-tauri/Cargo.toml", `[package]\nversion = "${version}"\n`);
  write(
    "src-tauri/Cargo.lock",
    `name = "pdf-annotation-editor"\nversion = "${version}"\n`,
  );
  return { dir, write };
}
const run = (script, cwd, event, ref) =>
  spawnSync(process.execPath, [script], {
    cwd,
    env: {
      ...process.env,
      GITHUB_OUTPUT: "",
      GITHUB_RUN_ID: "12345678901",
      GITHUB_RUN_ATTEMPT: "2",
      GITHUB_EVENT_NAME: event,
      GITHUB_REF: ref,
    },
    encoding: "utf8",
  });
test("test builds accept matching 0.x.y versions but reject stable 1.0 and mismatched lockfiles", () => {
  const f = fixture("0.1.0");
  try {
    assert.equal(
      run(validate, f.dir, "workflow_dispatch", "refs/heads/main").status,
      0,
    );
    f.write("src-tauri/tauri.conf.json", { version: "0.2.0" });
    assert.notEqual(
      run(validate, f.dir, "workflow_dispatch", "refs/heads/main").status,
      0,
    );
  } finally {
    rmSync(f.dir, { recursive: true });
  }
  const stable = fixture("1.0.0");
  try {
    assert.match(
      run(validate, stable.dir, "workflow_dispatch", "refs/heads/main").stderr,
      /Stable 1.0 is intentionally disabled/,
    );
  } finally {
    rmSync(stable.dir, { recursive: true });
  }
});
test("tag/version mismatch fails before building or publishing", () => {
  const f = fixture("0.1.0");
  try {
    assert.match(
      run(validate, f.dir, "push", "refs/tags/v0.2.0").stderr,
      /Tag must exactly match/,
    );
  } finally {
    rmSync(f.dir, { recursive: true });
  }
});
test("pull requests and manual runs cannot publish; missing artifacts block tag publication", () => {
  const f = fixture("0.1.0");
  try {
    for (const event of ["pull_request", "workflow_dispatch"]) {
      assert.match(
        run(publish, f.dir, event, "refs/tags/v0.1.0").stderr,
        /Publication is restricted/,
      );
      assert.match(
        run(
          resolve("scripts/release/update-downloads.mjs"),
          f.dir,
          event,
          "refs/tags/v0.1.0",
        ).stderr,
        /README publication requires an approved v0.x.y tag push/,
      );
    }
    const result = run(publish, f.dir, "push", "refs/tags/v0.1.0");
    assert.notEqual(result.status, 0);
    assert.match(result.stderr, /windows-x64.json/);
  } finally {
    rmSync(f.dir, { recursive: true });
  }
});

test("tampered package is rejected before any GitHub release is created", () => {
  const f = fixture("0.1.0");
  try {
    mkdirSync(join(f.dir, "release-assets"));
    const name = "PDF-Annotation-Editor_0.1.0_windows-x64.exe";
    f.write("release-assets/" + name, "tampered");
    const manifest = {
      version: "0.1.0",
      buildId: "12345678901.1-windows-x64",
      commit: process.env.GITHUB_SHA,
      target: "windows-x64",
      files: [{ name, bytes: 8, sha256: "incorrect" }],
    };
    for (const buildId of [
      "12345678902.1-windows-x64",
      "12345678901.3-windows-x64",
      "12345678901.2-linux-x64",
    ]) {
      f.write("release-assets/windows-x64.json", { ...manifest, buildId });
      assert.match(
        run(publish, f.dir, "push", "refs/tags/v0.1.0").stderr,
        /Artifact build ID mismatch/,
      );
    }
    f.write("release-assets/windows-x64.json", manifest);
    assert.match(
      run(publish, f.dir, "push", "refs/tags/v0.1.0").stderr,
      /Artifact checksum mismatch/,
    );
  } finally {
    rmSync(f.dir, { recursive: true });
  }
});

test("test ZIP, installer and manifest match the app, while tag URLs stay stable", () => {
  const version = "0.1.2";
  const target = "macos-apple-silicon";
  const commit = "a".repeat(40);
  const buildId = "12345678901.2-" + target;
  for (const tagged of [false, true]) {
    const { dir, write } = fixture(version);
    try {
      mkdirSync(join(dir, "dist"));
      mkdirSync(join(dir, "bundle"));
      write("bundle/editor.dmg", "test package");
      write("dist/build-info.json", { version, buildId, commit });
      const collect = (attempt) =>
        spawnSync(
          process.execPath,
          [resolve("scripts/release/collect.mjs"), "bundle", target, "dmg"],
          {
            cwd: dir,
            encoding: "utf8",
            env: {
              ...process.env,
              GITHUB_EVENT_NAME: tagged ? "push" : "pull_request",
              GITHUB_REF: tagged
                ? "refs/tags/v" + version
                : "refs/pull/1/merge",
              GITHUB_RUN_ID: "12345678901",
              GITHUB_RUN_ATTEMPT: attempt,
              GITHUB_SHA: commit,
              GITHUB_OUTPUT: join(dir, "output"),
              GITHUB_STEP_SUMMARY: join(dir, "summary"),
            },
          },
        );
      assert.match(collect("1").stderr, /does not match/);
      const result = collect("2");
      assert.equal(result.status, 0, result.stderr);
      const suffix = tagged ? target : buildId;
      assert.equal(
        readFileSync(join(dir, "output"), "utf8").trim(),
        "package=" + suffix,
      );
      const manifest = JSON.parse(
        readFileSync(join(dir, "release-assets", target + ".json")),
      );
      assert.equal(manifest.buildId, buildId);
      assert.equal(
        manifest.files[0].name,
        `PDF-Annotation-Editor_${version}_${suffix}.dmg`,
      );
      assert.ok(readFileSync(join(dir, "summary"), "utf8").includes(buildId));
    } finally {
      rmSync(dir, { recursive: true });
    }
  }
});
