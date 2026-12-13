import type { ReactElement } from "react";

import { Icon } from "./Icon";

type FooterProps = {
  githubLabel: string;
  resetLabel: string;
  onReset: () => void;
};

export function Footer({
  githubLabel,
  resetLabel,
  onReset,
}: FooterProps): ReactElement {
  return (
    <footer className="app-footer">
      <button
        className="popup-button reset-button"
        onClick={onReset}
        type="button"
      >
        <Icon className="shrink-0" name="reset" size={16} />
        <span className="min-w-0 text-center">{resetLabel}</span>
      </button>
      <a
        aria-label={githubLabel}
        className="popup-button github-button"
        href="https://github.com/bejiihiu/faceit-sidebar-rail"
        rel="noreferrer noopener"
        target="_blank"
      >
        <Icon name="github" size={20} />
      </a>
    </footer>
  );
}
