import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { readFileSync } from "node:fs";
import { test } from "node:test";
import { listReleases } from "./inventory.mjs";
import { checkDownload, updateDownloads } from "./update-downloads.mjs";

const repository = "example/editor";
const installers = [
  "windows-x64.exe",
  "linux-x64.AppImage",
  "linux-x64.deb",
  "android-arm64-test.apk",
  "macos-intel.dmg",
  "macos-apple-silicon.dmg",
];
const before = "Introduction\n<!-- release-downloads:start -->";
const after = "<!-- release-downloads:end -->\nInstallation\n";
const initial = before + "\nAwaiting first release\n" + after;

function release(version) {
  const names = [
    ...installers.map((file) => `PDF-Annotation-Editor_${version}_${file}`),
    "windows-x64.json",
    "linux-x64.json",
    "android-arm64-test.json",
    "macos-intel.json",
    "macos-apple-silicon.json",
    "SHA256SUMS.txt",
  ];
  return {
    tag_name: `v${version}`,
    draft: false,
    prerelease: true,
    published_at: "2026-01-01T00:00:00Z",
    assets: names.map((name) => ({
      name,
      size: 128,
      state: "uploaded",
      browser_download_url: `https://github.com/${repository}/releases/download/v${version}/${name}`,
    })),
  };
}

const update = (releases, options = {}) =>
  updateDownloads({
    repository,
    releases,
    readme: initial,
    verify: async () => {},
    ...options,
  });

test("two releases, repeats and late runs keep the highest complete version on main and in the open PR", async () => {
  const first = release("0.9.12"),
    next = release("0.10.0");
  const old = await update([first]);
  assert.match(old, /0\.9\.12/);
  const checked = [];
  const latest = await update([next, first], {
    readme: old,
    verify: (asset) => checked.push(asset.browser_download_url),
  });
  assert.ok(latest.startsWith(before) && latest.endsWith(after));
  assert.doesNotMatch(latest, /0\.9\.12/);
  assert.match(latest, /\| Plattform \| Architektur \| Version \| Download \|/);
  assert.match(latest, /\[Test-APK\]/);
  const urls = Array.from(
    latest.matchAll(/\]\((https:[^)]+)\)/g),
    (match) => match[1],
  );
  assert.deepEqual(
    urls,
    next.assets.slice(0, 6).map((a) => a.browser_download_url),
  );
  assert.deepEqual(checked, urls);
  assert.equal(await update([first, next], { readme: latest }), latest);
  assert.equal(await update([first], { readme: latest }), latest);
});

test("drafts, stable releases, missing packages or evidence, and unexpected or invalid assets do not replace links", async () => {
  const first = release("0.1.0"),
    old = await update([first]);
  for (const invalidate of [
    (r) => {
      r.draft = true;
    },
    (r) => {
      r.prerelease = false;
    },
    (r) => {
      r.published_at = null;
    },
    (r) => {
      r.assets.shift();
    },
    (r) => {
      r.assets.pop();
    },
    (r) => {
      r.assets[0].state = "starter";
    },
    (r) => {
      r.assets[0].size = 0;
    },
    (r) => {
      r.assets[0].browser_download_url = "https://example.org/private";
    },
    (r) => {
      r.assets.push({ name: "unexpected.zip" });
    },
  ]) {
    const incomplete = release("0.2.0");
    invalidate(incomplete);
    assert.equal(await update([incomplete, first], { readme: old }), old);
  }
  assert.equal(await update([release("1.0.0"), release("0.02.0")]), initial);
  assert.equal(await update([]), initial);
});

test("only anonymously accessible installer files can replace the marked block", async (t) => {
  const current = release("0.1.0"),
    next = release("0.2.0"),
    old = await update([current]);
  const [asset] = next.assets;
  let response = { headers: { "content-length": String(asset.size) } };
  t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(options.method, "HEAD");
    assert.equal(options.credentials, "omit");
    assert.equal(options.headers, undefined);
    return new globalThis.Response(
      null,
      url === asset.browser_download_url ? response : {},
    );
  });
  await checkDownload(asset);
  for (response of [
    { status: 404 },
    { headers: { "content-type": "text/html" } },
    { headers: { "content-length": "0" } },
  ]) {
    await assert.rejects(
      update([current, next], { readme: old, verify: checkDownload }),
      /Public download check failed/,
    );
  }
  for (const invalid of [
    initial.replace(before, ""),
    initial + after,
    initial + before,
  ]) {
    await assert.rejects(
      update([current], { readme: invalid }),
      /marked release-downloads section/,
    );
  }
});

test("release selection includes later API pages and aborts on a failed listing", async (t) => {
  const first = Array(100).fill({ ...release("0.1.0"), draft: true });
  const next = release("0.2.0");
  let secondPage = globalThis.Response.json([next]);
  t.mock.method(globalThis, "fetch", async (url) => {
    if (url.endsWith("&page=1")) return globalThis.Response.json(first);
    assert.ok(url.endsWith("&page=2"));
    return secondPage;
  });
  assert.match(
    await update(await listReleases(repository)),
    /release-version: 0\.2\.0/,
  );
  secondPage = new globalThis.Response(null, { status: 503 });
  await assert.rejects(listReleases(repository), /HTTP 503/);
});

test("generating the real README preserves the installation command for the configured macOS bundle", async () => {
  const { productName } = JSON.parse(
    readFileSync("src-tauri/tauri.conf.json", "utf8"),
  );
  const readme = readFileSync("README.md", "utf8");
  const updated = await update([release("0.999.999")], { readme });
  const instructions = updated.split("<!-- release-downloads:end -->")[1];
  assert.equal(instructions, readme.split("<!-- release-downloads:end -->")[1]);
  assert.ok(
    instructions.includes(
      `xattr -dr com.apple.quarantine "/Applications/${productName}.app"`,
    ),
  );
});

test(
  "README push preserves concurrent edits and repeats without extra commits",
  { skip: process.platform === "win32" },
  (t) => {
    const cwd = mkdtempSync(join(tmpdir(), "release-git-"));
    t.after(() => rmSync(cwd, { recursive: true, force: true }));
    const script = fileURLToPath(
      new URL("./propose-downloads.sh", import.meta.url),
    );
    execFileSync(
      "bash",
      [
        "-ec",
        `
    git init -q -b main source
    cd source
    git config user.name test
    git config user.email test@example.org
    mkdir -p scripts/release
    echo old > README.md
    echo 'import fs from "node:fs"; fs.writeFileSync("README.md",fs.readFileSync("README.md","utf8").replace("old","new"))' > scripts/release/update-downloads.mjs
    git add .
    git commit -qm initial
    git clone -q --bare . ../remote
    git clone -q ../remote ../runner
    echo concurrent >> README.md
    git commit -qam concurrent
    git push -q ../remote main
    cd ../runner
    bash "$1"
    bash "$1"
    cd ../remote
    test "$(git show main:README.md)" = "$(printf 'new\\nconcurrent')"
    test "$(git rev-list --count main)" = 3
  `,
        "test",
        script,
      ],
      { cwd, stdio: "pipe" },
    );
  },
);
