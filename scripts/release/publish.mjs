import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import {
  installerName,
  listReleases,
  platforms,
  publishedAssets,
  testVersion,
} from "./inventory.mjs";
const version = JSON.parse(readFileSync("package.json")).version;
const tag = `v${version}`;
if (
  process.env.GITHUB_EVENT_NAME !== "push" ||
  process.env.GITHUB_REF !== `refs/tags/${tag}` ||
  !testVersion.test(version)
)
  throw Error("Publication is restricted to approved v0.x.y tag pushes.");
const assets = [];
const buildIds = [];
for (const { target, formats } of platforms) {
  const extensions = Object.keys(formats);
  const manifest = JSON.parse(readFileSync(`release-assets/${target}.json`));
  if (
    manifest.version !== version ||
    manifest.commit !== process.env.GITHUB_SHA ||
    manifest.target !== target
  )
    throw Error("Artifact version/commit mismatch: " + target);
  // Successful jobs can come from an earlier attempt of the same tag run.
  const id = /^(\d+)\.([1-9]\d*)-([a-z0-9-]+)$/.exec(manifest.buildId);
  if (
    !id ||
    id[1] !== process.env.GITHUB_RUN_ID ||
    !(Number(id[2]) <= Number(process.env.GITHUB_RUN_ATTEMPT)) ||
    id[3] !== target
  )
    throw Error("Artifact build ID mismatch: " + target);
  buildIds.push(`- \`${manifest.buildId}\``);
  if (manifest.files.length !== extensions.length)
    throw Error("Artifact inventory mismatch: " + target);
  for (const ext of extensions) {
    const name = installerName(version, target, ext);
    const entry = manifest.files.find((f) => f.name === name);
    const data = readFileSync("release-assets/" + name);
    if (
      !entry ||
      !data.length ||
      entry.bytes !== data.length ||
      entry.sha256 !== createHash("sha256").update(data).digest("hex")
    )
      throw Error("Artifact checksum mismatch: " + name);
    assets.push(name);
  }
}
const manifests = platforms.map(({ target }) => target + ".json");
if (
  readdirSync("release-assets").some(
    (f) => ![...assets, ...manifests].includes(f),
  )
)
  throw Error("Unexpected artifact file");
const repository = process.env.GITHUB_REPOSITORY;
const existing = (await listReleases(repository)).find(
  (r) => r.tag_name === tag,
);
if (existing) {
  if (!publishedAssets(repository, existing))
    throw Error(
      `Existing release ${tag} is incomplete, a draft or outside release policy. Inspect it before retrying.`,
    );
  console.log(`${tag} is already published with a complete inventory.`);
  process.exit(0);
}
writeFileSync(
  "SHA256SUMS.txt",
  assets
    .map(
      (name) =>
        createHash("sha256")
          .update(readFileSync("release-assets/" + name))
          .digest("hex") +
        "  " +
        name,
    )
    .join("\n") + "\n",
);
const notes = `Testversion ${tag} – keine stabile Veröffentlichung.\n\nWindows: NSIS mit WebView2-Offline-Installer. macOS: separate Intel-/Apple-Silicon-DMGs. Linux x64: AppImage und DEB. Android: ARM64-Test-APK.\n\n**Build-IDs**\n\n${buildIds.join("\n")}\n\nSignierungsstatus siehe die beigefügten Plattform-Manifeste. Ohne eigene Zertifikate sind Desktop-Pakete unsigniert/ad-hoc-signiert und die APK hat einen kurzlebigen CI-Testschlüssel: Android-Updates zwischen solchen Builds erfordern Deinstallation. Keine Store-Freigabe oder Zusage für jedes Gerät.\n\nInstallation, Signierung, Systemvoraussetzungen und Einschränkungen: https://github.com/${process.env.GITHUB_REPOSITORY}/blob/${tag}/docs/RELEASES.md\n\nProgrammdateien und MuPDF-WASM sind lokal enthalten. Prüfsummen: SHA256SUMS.txt. Quellcode und AGPL-Lizenz liegen am selben Tag.\n`;
writeFileSync("release-notes.md", notes);
const gh = (args) => execFileSync("gh", args, { stdio: "inherit" });
// A new tag is public only after the complete draft upload succeeds.
gh([
  "release",
  "create",
  tag,
  "--verify-tag",
  "--draft",
  "--prerelease",
  "--latest=false",
  "--title",
  `PDF Annotation Editor ${tag} · Testversion`,
  "--notes-file",
  "release-notes.md",
  ...[...assets, ...manifests].map((f) => "release-assets/" + f),
  "SHA256SUMS.txt",
]);
gh(["release", "edit", tag, "--draft=false", "--prerelease", "--latest=false"]);
