import { readFileSync, writeFileSync } from "node:fs";
import { pathToFileURL } from "node:url";
import {
  installerName,
  listReleases,
  platforms,
  publishedAssets,
  testVersion,
} from "./inventory.mjs";

const start = "<!-- release-downloads:start -->";
const end = "<!-- release-downloads:end -->";

function section(readme) {
  const first = readme.indexOf(start);
  const last = readme.indexOf(end);
  if (
    first < 0 ||
    last < first ||
    first !== readme.lastIndexOf(start) ||
    last !== readme.lastIndexOf(end)
  )
    throw Error(
      "Expected exactly one marked release-downloads section in README.md",
    );
  const from = first + start.length;
  const version = readme
    .slice(from, last)
    .match(/<!-- release-version: (.*?) -->/)?.[1];
  if (version !== undefined && !testVersion.test(version))
    throw Error("Invalid README release version");
  return { from, to: last, version };
}

const compare = (a, b) => a.localeCompare(b, "en", { numeric: true });

export async function checkDownload(asset) {
  // Public access must work without the token used to read the release inventory.
  const response = await globalThis.fetch(asset.browser_download_url, {
    method: "HEAD",
    credentials: "omit",
    signal: globalThis.AbortSignal.timeout(30_000),
  });
  const size = response.headers.get("content-length");
  if (
    !response.ok ||
    response.headers.get("content-type")?.includes("text/html") ||
    (size !== null && Number(size) !== asset.size)
  )
    throw Error(
      `Public download check failed for ${asset.name}: HTTP ${response.status}`,
    );
}

export async function updateDownloads({
  readme,
  pending,
  repository,
  releases,
  verify = checkDownload,
}) {
  const current = section(readme);
  const previous = pending ? section(pending).version : undefined;
  // A delayed tag run must also see releases newer than its own tag.
  const sorted = releases.toSorted((a, b) => compare(b.tag_name, a.tag_name));
  for (const release of sorted) {
    const assets = publishedAssets(repository, release);
    if (!assets) continue;
    const version = release.tag_name.slice(1);
    if ([current.version, previous].some((v) => v && compare(v, version) > 0))
      return readme;

    const rows = [
      `<!-- release-version: ${version} -->`,
      "",
      "| Plattform | Architektur | Version | Download |",
      "| --- | --- | --- | --- |",
    ];
    const installers = [];
    for (const { target, os, arch, formats } of platforms) {
      const links = Object.entries(formats).map(([ext, label]) => {
        const asset = assets.get(installerName(version, target, ext));
        installers.push(asset);
        return `[${label}](${asset.browser_download_url})`;
      });
      rows.push(`| ${os} | ${arch} | ${version} | ${links.join(" · ")} |`);
    }
    await Promise.all(installers.map(verify));
    const newline = readme.includes("\r\n") ? "\r\n" : "\n";
    return (
      readme.slice(0, current.from) +
      ["", "", ...rows, "", ""].join(newline) +
      readme.slice(current.to)
    );
  }
  return readme;
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(process.argv[1]).href
) {
  const {
    GITHUB_EVENT_NAME,
    GITHUB_REF,
    GITHUB_REPOSITORY: repository,
  } = process.env;
  const tag = GITHUB_REF?.replace("refs/tags/", "");
  if (
    GITHUB_EVENT_NAME !== "push" ||
    !GITHUB_REF?.startsWith("refs/tags/v") ||
    !testVersion.test(tag.slice(1))
  )
    throw Error("README publication requires an approved v0.x.y tag push");
  const releases = await listReleases(repository);
  if (
    !releases.some((r) => r.tag_name === tag && publishedAssets(repository, r))
  )
    throw Error(
      `Published inventory for ${tag} is unavailable. Retry the downloads job.`,
    );
  const readme = readFileSync("README.md", "utf8");
  const pending = process.argv[2] && readFileSync(process.argv[2], "utf8");
  const updated = await updateDownloads({
    readme,
    pending,
    repository,
    releases,
  });
  if (updated !== readme) writeFileSync("README.md", updated);
}
