import type { ReactElement } from "react";

type HeaderProps = {
  iconSrc: string;
  title: string;
  subtitle: string;
  version: string;
  versionLabel: string;
};

export function Header({
  iconSrc,
  title,
  subtitle,
  version,
  versionLabel,
}: HeaderProps): ReactElement {
  return (
    <header className="app-header">
      <span className="app-mark">
        <img alt="" height={32} src={iconSrc} width={32} />
      </span>
      <span className="app-header-copy min-w-0">
        <h1 className="app-title" title={title}>
          <span translate="no">{title}</span>
        </h1>
        <p className="app-subtitle" title={subtitle}>
          {subtitle}
        </p>
        {version ? (
          <p className="app-version">
            <span>{versionLabel}</span>{" "}
            <span className="version-number" translate="no">
              {version}
            </span>
          </p>
        ) : null}
      </span>
    </header>
  );
}
