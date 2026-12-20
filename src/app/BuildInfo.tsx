declare const __BUILD_INFO__: { version: string; buildId: string };

export function BuildInfo({ selectable = false }: { selectable?: boolean }) {
  const { version, buildId } = __BUILD_INFO__;
  const label = <>Version {version} · Build-ID</>;
  return selectable ? (
    <label className="build-info">
      {label}
      <input
        aria-label="Build-ID"
        readOnly
        value={buildId}
        onFocus={(event) => event.currentTarget.select()}
        onClick={(event) => event.currentTarget.select()}
      />
    </label>
  ) : (
    <div className="build-info">
      {label} <code>{buildId}</code>
    </div>
  );
}
