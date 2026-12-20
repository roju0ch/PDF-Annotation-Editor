declare const __BUILD_INFO__: { version: string; buildId: string };

function selectBuildId(input: HTMLInputElement) {
  // WebKit can place the caret after a click on a read-only field.
  input.focus({ preventScroll: true });
  requestAnimationFrame(() => {
    if (document.activeElement === input)
      input.setSelectionRange(0, input.value.length);
  });
}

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
        onFocus={(event) => selectBuildId(event.currentTarget)}
        onClick={(event) => selectBuildId(event.currentTarget)}
      />
    </label>
  ) : (
    <div className="build-info">
      {label} <code>{buildId}</code>
    </div>
  );
}
