import type { Settings } from "../shared/settings";
import { getSettings, onSettingsChanged } from "../shared/settings";
import { createRailEngine } from "./rail-engine";

import "./content.css";

const railEngine = createRailEngine(document);

async function init(): Promise<void> {
  let sawChange = false;

  onSettingsChanged((settings: Settings) => {
    sawChange = true;
    railEngine.setSettings(settings);
  });

  const initialSettings = await getSettings();
  if (!sawChange) railEngine.setSettings(initialSettings);
}

void init().catch(() => {
  // Leave FACEIT untouched if extension storage cannot be read.
});
