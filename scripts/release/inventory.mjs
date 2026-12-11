export const testVersion = /^0\.(0|[1-9]\d{0,2})\.(0|[1-9]\d{0,2})$/;

// The publisher and the README use the same inventory. macOS is followed by
// its installation instructions in the README.
export const platforms = [
  {
    target: "windows-x64",
    os: "Windows",
    arch: "x64",
    formats: { exe: "Installer (.exe)" },
  },
  {
    target: "linux-x64",
    os: "Linux",
    arch: "x64",
    formats: { AppImage: "AppImage", deb: "DEB" },
  },
  {
    target: "android-arm64-test",
    os: "Android",
    arch: "ARM64",
    formats: { apk: "Test-APK" },
  },
  {
    target: "macos-intel",
    os: "macOS",
    arch: "Intel (x86_64)",
    formats: { dmg: "DMG" },
  },
  {
    target: "macos-apple-silicon",
    os: "macOS",
    arch: "Apple Silicon (ARM64)",
    formats: { dmg: "DMG" },
  },
];

export function installerName(version, target, extension) {
  return `PDF-Annotation-Editor_${version}_${target}.${extension}`;
}

// Use the actual GitHub asset URLs, accepting only the named files of this
// repository and tag. The manifests and checksums are part of a full release.
export function publishedAssets(repository, release) {
  const tag = release.tag_name;
  const version = tag.slice(1);
  if (
    !tag.startsWith("v") ||
    !testVersion.test(version) ||
    release.draft ||
    !release.prerelease ||
    !release.published_at
  )
    return;

  const names = platforms.flatMap(({ target, formats }) => [
    `${target}.json`,
    ...Object.keys(formats).map((ext) => installerName(version, target, ext)),
  ]);
  names.push("SHA256SUMS.txt");
  const assets = new Map(release.assets.map((asset) => [asset.name, asset]));
  if (
    release.assets.length !== names.length ||
    !names.every((name) => {
      const asset = assets.get(name);
      return (
        asset?.state === "uploaded" &&
        asset.size > 0 &&
        asset.browser_download_url ===
          `https://github.com/${repository}/releases/download/${tag}/${name}`
      );
    })
  )
    return;
  return assets;
}

export async function listReleases(repository) {
  const releases = [];
  for (let page = 1; ; page++) {
    const response = await globalThis.fetch(
      `https://api.github.com/repos/${repository}/releases?per_page=100&page=${page}`,
      {
        headers: process.env.GH_TOKEN
          ? { Authorization: `Bearer ${process.env.GH_TOKEN}` }
          : {},
      },
    );
    if (!response.ok)
      throw Error(`Cannot read GitHub releases: HTTP ${response.status}`);
    const batch = await response.json();
    releases.push(...batch);
    if (batch.length < 100) return releases;
  }
}
