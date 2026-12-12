import type { ReactElement } from "react";

import type { SidebarSide } from "../../shared/settings";

type SegmentedOption = {
  value: SidebarSide;
  label: string;
};

type SegmentedControlProps = {
  name: string;
  label: string;
  value: SidebarSide;
  options: readonly SegmentedOption[];
  onValueChange: (value: SidebarSide) => void;
  describedBy?: string;
  disabled?: boolean;
};

// native radios inside labels: arrow keys move within the group for free,
// and the group label lands on the radiogroup for assistive tech
export function SegmentedControl({
  name,
  label,
  value,
  options,
  onValueChange,
  describedBy,
  disabled = false,
}: SegmentedControlProps): ReactElement {
  return (
    <span
      aria-label={label}
      className="segmented"
      role="radiogroup"
    >
      {options.map((option) => (
        <label className="segmented-option" key={option.value}>
          <input
            aria-describedby={describedBy}
            checked={value === option.value}
            className="segmented-input"
            disabled={disabled}
            name={name}
            onChange={() => onValueChange(option.value)}
            type="radio"
            value={option.value}
          />
          <span className="segmented-text">{option.label}</span>
        </label>
      ))}
    </span>
  );
}
