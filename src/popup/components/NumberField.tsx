import { useEffect, useRef, useState, type ReactElement } from "react";

const HIDE_DELAY_STEP = 50;

type NumberFieldProps = {
  id: string;
  label: string;
  description: string;
  value: number;
  onValueChange: (value: number) => void;
  min: number;
  max: number;
  step?: number;
  unit: string;
  errorMessage: string;
  disabled?: boolean;
  ariaLabel: string;
  name?: string;
  additionalDescribedBy?: string;
};

type DraftStatus = "empty" | "invalid" | "out-of-range" | "ok";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function normalize(value: number, min: number, max: number): number {
  return clamp(Math.round(value), min, max);
}

function draftStatus(
  rawValue: string,
  min: number,
  max: number,
  badInput: boolean,
): DraftStatus {
  if (badInput) return "invalid";
  const trimmed = rawValue.trim();
  if (trimmed === "") return "empty";

  const numeric = Number(trimmed);
  if (!Number.isFinite(numeric)) return "invalid";
  if (numeric < min || numeric > max) return "out-of-range";
  return "ok";
}

function joinIds(...ids: Array<string | undefined>): string {
  return ids.filter((id) => id !== undefined && id !== "").join(" ");
}

export function NumberField({
  id,
  label,
  description,
  value,
  onValueChange,
  min,
  max,
  step = HIDE_DELAY_STEP,
  unit,
  errorMessage,
  disabled = false,
  ariaLabel,
  name = id,
  additionalDescribedBy,
}: NumberFieldProps): ReactElement {
  const [draft, setDraft] = useState(String(value));
  const [badInput, setBadInput] = useState(false);
  const editingRef = useRef(false);

  const descriptionId = `${id}-description`;
  const unitId = `${id}-unit`;
  const errorId = `${id}-error`;

  useEffect(() => {
    if (!editingRef.current) setDraft(String(value));
  }, [value]);

  const status = draftStatus(draft, min, max, badInput);
  const hasError =
    !disabled &&
    (status === "invalid" || status === "out-of-range" || badInput);
  const describedBy = joinIds(
    descriptionId,
    unitId,
    additionalDescribedBy,
    hasError ? errorId : undefined,
  );

  function emitValue(nextValue: number): void {
    onValueChange(normalize(nextValue, min, max));
  }

  function restorePersisted(): void {
    setDraft(String(value));
    setBadInput(false);
  }

  function commitRaw(rawValue: string, inputBadInput: boolean): void {
    const trimmed = rawValue.trim();
    if (trimmed === "") {
      restorePersisted();
      return;
    }

    const numeric = Number(trimmed);
    if (!Number.isFinite(numeric) || inputBadInput) {
      restorePersisted();
      return;
    }

    const nextValue = normalize(numeric, min, max);
    setDraft(String(nextValue));
    setBadInput(false);
    emitValue(nextValue);
  }

  function adjust(direction: 1 | -1): void {
    if (disabled) return;

    const trimmed = draft.trim();
    const parsed = Number(trimmed);
    const current = trimmed !== "" && Number.isFinite(parsed) ? parsed : value;
    const base = clamp(current, min, max);
    const nextValue = normalize(base + direction * step, min, max);

    setDraft(String(nextValue));
    setBadInput(false);
    emitValue(nextValue);
  }

  return (
    <div className="number-field">
      <label className="field-label" htmlFor={id}>
        <span className="truncate">{label}</span>
      </label>
      <p className="field-description" id={descriptionId}>
        {description}
      </p>

      <div className="number-input-row">
        <span className="number-input-wrap">
          <input
            aria-describedby={describedBy}
            aria-errormessage={hasError ? errorId : undefined}
            aria-invalid={hasError ? true : undefined}
            aria-label={ariaLabel}
            aria-valuemax={max}
            aria-valuemin={min}
            aria-valuenow={value}
            aria-valuetext={`${value} ${unit}`}
            autoComplete="off"
            className="number-input"
            disabled={disabled}
            id={id}
            inputMode="numeric"
            max={max}
            min={min}
            name={name}
            onBlur={(event) => {
              editingRef.current = false;
              commitRaw(
                event.currentTarget.value,
                event.currentTarget.validity.badInput,
              );
            }}
            onChange={(event) => {
              const rawValue = event.target.value;
              const trimmed = rawValue.trim();
              const numeric = trimmed === "" ? Number.NaN : Number(trimmed);

              setDraft(rawValue);
              setBadInput(event.target.validity.badInput);

              if (
                trimmed !== "" &&
                Number.isFinite(numeric) &&
                numeric >= min &&
                numeric <= max
              ) {
                emitValue(numeric);
              }
            }}
            onFocus={() => {
              editingRef.current = true;
            }}
            onKeyDown={(event) => {
              if (event.key === "ArrowUp") {
                event.preventDefault();
                adjust(1);
              } else if (event.key === "ArrowDown") {
                event.preventDefault();
                adjust(-1);
              } else if (event.key === "Enter") {
                event.preventDefault();
                commitRaw(
                  event.currentTarget.value,
                  event.currentTarget.validity.badInput,
                );
              }
            }}
            role="spinbutton"
            spellCheck={false}
            step={step}
            type="number"
            value={draft}
          />
          <span className="unit-suffix" id={unitId}>
            {unit}
          </span>
        </span>
      </div>

      {hasError ? (
        <p className="field-error" id={errorId} role="alert">
          {errorMessage}
        </p>
      ) : null}
    </div>
  );
}
