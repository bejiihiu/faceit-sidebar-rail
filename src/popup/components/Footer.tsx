import type { ReactElement } from "react";

import { Icon } from "./Icon";

type FooterProps = {
  resetLabel: string;
  onReset: () => void;
};

export function Footer({ resetLabel, onReset }: FooterProps): ReactElement {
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
    </footer>
  );
}
