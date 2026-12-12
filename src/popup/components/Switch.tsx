import type { ReactElement } from "react";

type SwitchProps = {
  id: string;
  checked: boolean;
  onCheckedChange: (checked: boolean) => void;
  label: string;
  describedBy?: string;
  disabled?: boolean;
};

export function Switch({
  id,
  checked,
  onCheckedChange,
  label,
  describedBy,
  disabled = false,
}: SwitchProps): ReactElement {
  return (
    <span
      className={["switch", checked ? "is-checked" : ""]
        .filter(Boolean)
        .join(" ")}
    >
      <input
        aria-describedby={describedBy}
        aria-label={label}
        checked={checked}
        className="switch-input"
        disabled={disabled}
        id={id}
        name={id}
        onChange={(event) => onCheckedChange(event.target.checked)}
        type="checkbox"
      />
      <span aria-hidden="true" className="switch-track">
        <span className="switch-thumb" />
      </span>
    </span>
  );
}
