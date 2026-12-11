import { useEffect, useState } from "react";

import {
  DEFAULT_SETTINGS,
  HIDE_DELAY_RANGE,
  getSettings,
  onSettingsChanged,
  updateSettings,
  type Settings,
} from "../shared/settings";

import { detectLocale, translate, type Locale, type MessageKey } from "./i18n";

type SettingsPatch = Partial<Omit<Settings, "version">>;

type AppProps = {
  locale?: Locale;
};

export function App({ locale }: AppProps): React.JSX.Element {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [hideDelayDraft, setHideDelayDraft] = useState(
    String(DEFAULT_SETTINGS.hideDelay),
  );
  const [storageFailed, setStorageFailed] = useState(false);

  const activeLocale =
    locale ??
    detectLocale(typeof navigator === "undefined" ? "en" : navigator.language);
  const t = (key: MessageKey): string => translate(activeLocale, key);

  const applyLoadedSettings = (loaded: Settings): void => {
    setSettings(loaded);
    setHideDelayDraft(String(loaded.hideDelay));
  };

  useEffect(() => {
    let active = true;

    void getSettings()
      .then((loaded) => {
        if (active) applyLoadedSettings(loaded);
      })
      .catch(() => {
        if (active) setStorageFailed(true);
      });

    const unsubscribe = onSettingsChanged((changed) => {
      applyLoadedSettings(changed);
      setStorageFailed(false);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  async function persist(patch: SettingsPatch): Promise<void> {
    try {
      applyLoadedSettings(await updateSettings(patch));
      setStorageFailed(false);
    } catch {
      setStorageFailed(true);
    }
  }

  return (
    <main className="min-w-[300px] max-w-[360px] bg-surface p-4 text-ink">
      <header className="mb-4">
        <h1 className="text-base font-semibold leading-tight">{t("title")}</h1>
        <p className="mt-1 text-sm leading-5 text-ink-muted">{t("subtitle")}</p>
      </header>

      <form
        className="space-y-3"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <label className="flex cursor-pointer items-start gap-3 rounded-token border border-line bg-surface-raised p-3 transition-colors hover:bg-surface-hover">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
            checked={settings.enabled}
            aria-label={t("enabledLabel")}
            aria-describedby="enabled-description"
            onChange={(event) => {
              void persist({ enabled: event.target.checked });
            }}
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium">
              {t("enabledLabel")}
            </span>
            <span
              id="enabled-description"
              className="mt-1 block text-xs leading-4 text-ink-muted"
            >
              {t("enabledDescription")}
            </span>
          </span>
        </label>

        <label className="flex cursor-pointer items-start gap-3 rounded-token border border-line bg-surface-raised p-3 transition-colors hover:bg-surface-hover">
          <input
            type="checkbox"
            className="mt-0.5 h-4 w-4 shrink-0 accent-accent"
            checked={settings.hint}
            aria-label={t("hintLabel")}
            aria-describedby="hint-description"
            onChange={(event) => {
              void persist({ hint: event.target.checked });
            }}
          />
          <span className="min-w-0">
            <span className="block text-sm font-medium">{t("hintLabel")}</span>
            <span
              id="hint-description"
              className="mt-1 block text-xs leading-4 text-ink-muted"
            >
              {t("hintDescription")}
            </span>
          </span>
        </label>

        <div className="rounded-token border border-line bg-surface-raised p-3">
          <label htmlFor="hide-delay" className="block text-sm font-medium">
            {t("hideDelayLabel")}
          </label>
          <p
            id="hide-delay-description"
            className="mt-1 text-xs leading-4 text-ink-muted"
          >
            {t("hideDelayDescription")}
          </p>
          <div className="mt-3 flex items-center gap-2">
            <input
              id="hide-delay"
              type="number"
              className="w-24 rounded-token-sm border border-line bg-surface px-2 py-1.5 text-sm text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent"
              min={HIDE_DELAY_RANGE.min}
              max={HIDE_DELAY_RANGE.max}
              step={50}
              inputMode="numeric"
              value={hideDelayDraft}
              aria-describedby="hide-delay-description hide-delay-unit"
              onChange={(event) => {
                const rawValue = event.target.value;
                setHideDelayDraft(rawValue);
                if (rawValue === "") return;

                const value = event.target.valueAsNumber;
                if (!Number.isFinite(value)) return;
                void persist({ hideDelay: value });
              }}
              onBlur={() => setHideDelayDraft(String(settings.hideDelay))}
            />
            <span id="hide-delay-unit" className="text-xs text-ink-muted">
              {t("hideDelayUnit")}
            </span>
          </div>
        </div>
      </form>

      {storageFailed ? (
        <p role="alert" className="mt-3 text-xs leading-4 text-accent">
          {t("storageFailed")}
        </p>
      ) : null}
    </main>
  );
}
