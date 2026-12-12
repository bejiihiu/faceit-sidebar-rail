import { createRoot } from "react-dom/client";

import { App } from "./App";
import { detectLocale } from "./i18n";

import "./popup.css";

const rootElement = document.getElementById("root");
if (!rootElement) throw new Error("Popup root element is missing");

const activeLocale = detectLocale(
  typeof navigator === "undefined" ? "en" : navigator.language,
);

document.documentElement.lang = activeLocale;

createRoot(rootElement).render(<App locale={activeLocale} />);
