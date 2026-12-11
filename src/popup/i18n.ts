export const LOCALES = ["en", "ru"] as const;

export type Locale = (typeof LOCALES)[number];

const en = {
  title: "FACEIT Sidebar Rail",
  subtitle: "Tune hover reveal without taking width away from FACEIT.",
  enabledLabel: "Rail enabled",
  enabledDescription:
    "Keep FACEIT full width and reveal the sidebar from the left edge.",
  hintLabel: "Edge hint shown",
  hintDescription: "Show a thin handle at the left edge.",
  hideDelayLabel: "Delay before closing",
  hideDelayDescription:
    "How long the rail stays open after the pointer leaves.",
  hideDelayUnit: "ms",
  storageFailed: "Settings could not be read or saved. Try again.",
} as const;

export type MessageKey = keyof typeof en;

export const messages: Record<Locale, Record<MessageKey, string>> = {
  en,
  ru: {
    title: "FACEIT: боковая панель",
    subtitle: "Настройте появление панели без потери ширины страницы.",
    enabledLabel: "Боковая панель включена",
    enabledDescription:
      "FACEIT остаётся на всю ширину; панель появляется у левого края.",
    hintLabel: "Подсказка у левого края",
    hintDescription: "Показывать тонкую ручку у левого края.",
    hideDelayLabel: "Задержка перед закрытием",
    hideDelayDescription:
      "Сколько панель остаётся открытой после ухода указателя.",
    hideDelayUnit: "мс",
    storageFailed:
      "Не удалось прочитать или сохранить настройки. Повторите попытку.",
  },
};

export function translate(locale: Locale, key: MessageKey): string {
  return messages[locale][key];
}

export function detectLocale(language: string): Locale {
  return language.toLowerCase().startsWith("ru") ? "ru" : "en";
}
