export const LOCALES = ["en", "ru"] as const;

export type Locale = (typeof LOCALES)[number];

const en = {
  title: "FACEIT Sidebar Rail",
  subtitle: "Reveal the sidebar from the screen edge without taking page width.",
  version: "Version",
  sectionSidebar: "Sidebar",
  sectionHint: "Hint",
  enabledLabel: "Rail enabled",
  enabledDescription:
    "Keep FACEIT full width and reveal the sidebar from the screen edge.",
  sideLabel: "Sidebar side",
  sideDescription: "Which edge the rail slides from.",
  sideLeft: "Left",
  sideRight: "Right",
  hintLabel: "Edge hint shown",
  hintDescription: "Show a thin handle at the screen edge.",
  hideDelayLabel: "Delay before closing",
  hideDelayDescription:
    "How long the rail stays open after the pointer leaves.",
  hideDelayUnit: "ms",
  hideDelayRangeError: "Enter a value from 0 to 2000.",
  disabledCopy: "Turn on the rail to change these settings.",
  hintAriaLabel: "Open FACEIT sidebar",
  resetDefaults: "Reset to defaults",
  githubLabel: "GitHub repository",
  storageFailed: "Settings could not be read or saved. Try again.",
} as const;

export type MessageKey = keyof typeof en;

export const messages: Record<Locale, Record<MessageKey, string>> = {
  en,
  ru: {
    title: "FACEIT Sidebar Rail",
    subtitle:
      "Панель появляется у края экрана, а FACEIT остаётся на всю ширину.",
    version: "Версия",
    sectionSidebar: "Сайдбар",
    sectionHint: "Подсказка",
    enabledLabel: "Боковая панель включена",
    enabledDescription:
      "FACEIT остаётся на всю ширину; панель появляется у края экрана.",
    sideLabel: "Сторона панели",
    sideDescription: "С какого края появляется панель.",
    sideLeft: "Слева",
    sideRight: "Справа",
    hintLabel: "Подсказка у края экрана",
    hintDescription: "Показывать тонкую ручку у края экрана.",
    hideDelayLabel: "Задержка перед закрытием",
    hideDelayDescription:
      "Сколько панель остаётся открытой после ухода указателя.",
    hideDelayUnit: "мс",
    hideDelayRangeError: "Введите значение от 0 до 2000.",
    disabledCopy: "Включите панель, чтобы изменить эти настройки.",
    hintAriaLabel: "Открыть боковую панель FACEIT",
    resetDefaults: "Восстановить значения по умолчанию",
    githubLabel: "Репозиторий на GitHub",
    storageFailed:
      "Не удалось прочитать или сохранить настройки. Повторите попытку.",
  },
};

export function translate(locale: Locale, key: MessageKey): string {
  return messages[locale][key];
}

// accepts unknown on purpose: navigator.language can be missing in odd
// embeddings, and a missing locale should mean English, never a crash.
// translate() stays strict instead - keys are typed and locales are
// validated here, so an invalid locale there is a programming error.
export function detectLocale(language: unknown): Locale {
  return typeof language === "string" && language.toLowerCase().startsWith("ru")
    ? "ru"
    : "en";
}
