import { useEffect, useState } from "react";

import {
  DEFAULT_SETTINGS,
  HIDE_DELAY_RANGE,
  OPEN_DELAY_RANGE,
  getSettings,
  onSettingsChanged,
  updateSettings,
  type Settings,
} from "../shared/settings";

import { Card } from "./components/Card";
import { Footer } from "./components/Footer";
import { Header } from "./components/Header";
import { NumberField } from "./components/NumberField";
import { SectionTitle } from "./components/SectionTitle";
import { SegmentedControl } from "./components/SegmentedControl";
import { Switch } from "./components/Switch";
import { detectLocale, translate, type Locale, type MessageKey } from "./i18n";

type SettingsPatch = Partial<Omit<Settings, "version">>;

type AppProps = {
  locale?: Locale;
};

function ids(...values: Array<string | undefined>): string {
  return values
    .filter((value) => value !== undefined && value !== "")
    .join(" ");
}

export function App({ locale }: AppProps): React.JSX.Element {
  const [settings, setSettings] = useState<Settings>(DEFAULT_SETTINGS);
  const [storageFailed, setStorageFailed] = useState(false);

  const activeLocale =
    locale ??
    detectLocale(typeof navigator === "undefined" ? "en" : navigator.language);
  const t = (key: MessageKey): string => translate(activeLocale, key);

  const applyLoadedSettings = (loaded: Settings): void => {
    setSettings(loaded);
  };

  useEffect(() => {
    let active = true;
    // same guard as the content script: a change that arrives while the
    // initial read is pending is newer than whatever that read returns
    let sawChange = false;

    const unsubscribe = onSettingsChanged((changed) => {
      sawChange = true;
      applyLoadedSettings(changed);
      setStorageFailed(false);
    });

    void getSettings()
      .then((loaded) => {
        if (active && !sawChange) applyLoadedSettings(loaded);
      })
      .catch(() => {
        if (active && !sawChange) setStorageFailed(true);
      });

    return () => {
      active = false;
      unsubscribe();
    };
  }, []);

  useEffect(() => {
    document.documentElement.lang = activeLocale;
    document.title = translate(activeLocale, "title");
  }, [activeLocale]);

  async function persist(patch: SettingsPatch): Promise<void> {
    try {
      applyLoadedSettings(await updateSettings(patch));
      setStorageFailed(false);
    } catch {
      setStorageFailed(true);
    }
  }

  async function resetToDefaults(): Promise<void> {
    // reset everything except the schema version; shared runtime stamps it
    const resetPatch: SettingsPatch = {
      enabled: DEFAULT_SETTINGS.enabled,
      hint: DEFAULT_SETTINGS.hint,
      hideDelay: DEFAULT_SETTINGS.hideDelay,
      openDelay: DEFAULT_SETTINGS.openDelay,
      side: DEFAULT_SETTINGS.side,
    };

    await persist(resetPatch);
  }

  const railDisabled = !settings.enabled;
  const disabledCopyId = railDisabled ? "disabled-copy" : undefined;
  // the runtime helpers are always present in a real extension page, but
  // rendering must not crash where they are absent (plain web preview,
  // tests without a runtime stub). Fall back to a relative icon path +
  // empty version there; Edge behaviour is unchanged because the runtime
  // branch always wins.
  let version = "";
  let iconSrc = "icons/icon-32.png";
  if (
    typeof chrome !== "undefined" &&
    typeof chrome.runtime.getManifest === "function" &&
    typeof chrome.runtime.getURL === "function"
  ) {
    version = chrome.runtime.getManifest()?.version ?? "";
    iconSrc = chrome.runtime.getURL("icons/icon-32.png");
  }

  return (
    <main className="popup-shell">
      <Header
        iconSrc={iconSrc}
        subtitle={t("subtitle")}
        title={t("title")}
        version={version}
        versionLabel={t("version")}
      />

      <form
        className="popup-form"
        onSubmit={(event) => {
          event.preventDefault();
        }}
      >
        <Card labelledBy="section-sidebar-title">
          <SectionTitle id="section-sidebar-title">
            {t("sectionSidebar")}
          </SectionTitle>

          <div className="section-content">
            <div className="setting-row">
              <label className="setting-copy" htmlFor="rail-enabled">
                <span className="setting-title">{t("enabledLabel")}</span>
                <span className="setting-description" id="enabled-description">
                  {t("enabledDescription")}
                </span>
              </label>
              <Switch
                checked={settings.enabled}
                describedBy="enabled-description"
                id="rail-enabled"
                label={t("enabledLabel")}
                onCheckedChange={(enabled) => {
                  void persist({ enabled });
                }}
              />
            </div>

            <div className="setting-row">
              <span className="setting-copy">
                <span className="setting-title" id="side-label">
                  {t("sideLabel")}
                </span>
                <span className="setting-description" id="side-description">
                  {t("sideDescription")}
                </span>
              </span>
              <SegmentedControl
                describedBy={ids("side-description", disabledCopyId)}
                disabled={railDisabled}
                label={t("sideLabel")}
                name="rail-side"
                onValueChange={(side) => {
                  void persist({ side });
                }}
                options={[
                  { value: "left", label: t("sideLeft") },
                  { value: "right", label: t("sideRight") },
                ]}
                value={settings.side}
              />
            </div>

            <NumberField
              additionalDescribedBy={disabledCopyId}
              ariaLabel={t("hideDelayLabel")}
              description={t("hideDelayDescription")}
              disabled={railDisabled}
              errorMessage={t("hideDelayRangeError")}
              id="hide-delay"
              label={t("hideDelayLabel")}
              max={HIDE_DELAY_RANGE.max}
              min={HIDE_DELAY_RANGE.min}
              name="hideDelay"
              onValueChange={(hideDelay) => {
                void persist({ hideDelay });
              }}
              step={50}
              unit={t("hideDelayUnit")}
              value={settings.hideDelay}
            />

            <NumberField
              additionalDescribedBy={disabledCopyId}
              ariaLabel={t("openDelayLabel")}
              description={t("openDelayDescription")}
              disabled={railDisabled}
              errorMessage={t("openDelayRangeError")}
              id="open-delay"
              label={t("openDelayLabel")}
              max={OPEN_DELAY_RANGE.max}
              min={OPEN_DELAY_RANGE.min}
              name="openDelay"
              onValueChange={(openDelay) => {
                void persist({ openDelay });
              }}
              step={50}
              unit={t("hideDelayUnit")}
              value={settings.openDelay}
            />
          </div>
        </Card>

        <Card labelledBy="section-hint-title">
          <SectionTitle id="section-hint-title">
            {t("sectionHint")}
          </SectionTitle>

          <div className="section-content">
            <div className="setting-row">
              <label className="setting-copy" htmlFor="rail-hint">
                <span className="setting-title">{t("hintLabel")}</span>
                <span className="setting-description" id="hint-description">
                  {t("hintDescription")}
                </span>
              </label>
              <Switch
                checked={settings.hint}
                describedBy={ids("hint-description", disabledCopyId)}
                disabled={railDisabled}
                id="rail-hint"
                label={t("hintLabel")}
                onCheckedChange={(hint) => {
                  void persist({ hint });
                }}
              />
            </div>
          </div>
        </Card>

        {railDisabled ? (
          <p className="disabled-note" id="disabled-copy">
            {t("disabledCopy")}
          </p>
        ) : null}
      </form>

      <Footer
        githubLabel={t("githubLabel")}
        onReset={() => {
          void resetToDefaults();
        }}
        resetLabel={t("resetDefaults")}
      />

      {storageFailed ? (
        <p className="storage-error" id="storage-error" role="alert">
          {t("storageFailed")}
        </p>
      ) : null}
    </main>
  );
}
