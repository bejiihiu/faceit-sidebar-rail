import type { Settings } from "../shared/settings";
import { getSettings, onSettingsChanged } from "../shared/settings";
import {
  RAIL_HINT_ATTR,
  RAIL_OFF,
  RAIL_ON,
  RAIL_ROOT_ATTR,
  RAIL_WIDTH_PX,
  RAIL_WIDTH_VAR,
} from "../shared/rail";

import "./content.css";

function applyRailState(settings: Settings): void {
  const root = document.documentElement;
  if (!root) {
    document.addEventListener(
      "DOMContentLoaded",
      () => applyRailState(settings),
      { once: true },
    );
    return;
  }

  root.setAttribute(RAIL_ROOT_ATTR, settings.enabled ? RAIL_ON : RAIL_OFF);
  root.setAttribute(RAIL_HINT_ATTR, settings.hint ? RAIL_ON : RAIL_OFF);
  root.style.setProperty(RAIL_WIDTH_VAR, `${RAIL_WIDTH_PX}px`);
}

async function init(): Promise<void> {
  applyRailState(await getSettings());
}

onSettingsChanged(applyRailState);
void init().catch(() => {
  // Leave FACEIT untouched if extension storage cannot be read.
});
