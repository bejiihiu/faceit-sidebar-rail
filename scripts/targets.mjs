// One place that knows the build targets and the published update locations.
// The URLs below are real on purpose: Pages serves updates/ from this repo and
// GitHub Releases (bejiihiu/faceit-sidebar-rail) carries the .crx/.xpi assets
// the update manifests point at. Nothing here is fetched by shipped code.

// email-style gecko id (<= 80 chars, MDN format): anchored on the Pages domain
// the project actually controls, stable per add-on, not a real mailbox.
export const GECKO_ID = "faceit-sidebar-rail@bejiihiu.github.io";
// data_collection_permissions only exists from Firefox 140 (desktop) / 142
// (Android); the floor keeps older Firefox from installing a manifest it
// would half-understand. Verified against MDN + Extension Workshop docs.
export const FIREFOX_STRICT_MIN_VERSION = "140.0";
export const FIREFOX_ANDROID_STRICT_MIN_VERSION = "142.0";
// matches the vite build target ("chrome120"): the emitted JS assumes it.
export const CHROMIUM_MIN_VERSION = "120";

export const GITHUB_REPOSITORY = "bejiihiu/faceit-sidebar-rail";
export const PAGES_BASE_URL = "https://bejiihiu.github.io/faceit-sidebar-rail";
export const CHROME_UPDATE_URL = `${PAGES_BASE_URL}/updates/chrome/updates.xml`;
export const FIREFOX_UPDATE_URL = `${PAGES_BASE_URL}/updates/firefox/update.json`;

// Omaha namespace string Chrome expects in updates.xml. It is an identifier
// the parser matches on, never a URL anything fetches.
export const CHROME_UPDATE_XMLNS = "http://www.google.com/update2/response";

export function releaseAssetUrl(version, fileName) {
  return `https://github.com/${GITHUB_REPOSITORY}/releases/download/v${version}/${fileName}`;
}

export const TARGETS = {
  edge: {
    outDir: "dist",
    firefox: false,
    selfHosted: false,
    zipSuffixes: ["", "-edge"],
    xpiSuffix: null,
    crxSuffix: null,
  },
  chrome: {
    outDir: "dist-chrome",
    firefox: false,
    selfHosted: false,
    zipSuffixes: ["-chrome"],
    xpiSuffix: null,
    crxSuffix: null,
  },
  firefox: {
    outDir: "dist-firefox",
    firefox: true,
    selfHosted: false,
    zipSuffixes: ["-firefox"],
    xpiSuffix: "-firefox",
    crxSuffix: null,
  },
  "chrome-selfhosted": {
    outDir: "dist-chrome-selfhosted",
    firefox: false,
    selfHosted: true,
    zipSuffixes: ["-chrome-selfhosted"],
    xpiSuffix: null,
    crxSuffix: "-chrome",
  },
  "firefox-selfhosted": {
    outDir: "dist-firefox-selfhosted",
    firefox: true,
    selfHosted: true,
    zipSuffixes: ["-firefox-selfhosted"],
    xpiSuffix: "-firefox-selfhosted",
    crxSuffix: null,
  },
};

export function parseTargetArg(argv) {
  let target = "edge";
  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    let value;
    if (arg === "--target") {
      value = argv[i + 1];
      i += 1;
      if (!value) throw new Error("--target needs a value");
    } else if (arg.startsWith("--target=")) {
      value = arg.slice("--target=".length);
    } else {
      throw new Error(`unknown argument: ${arg}`);
    }
    if (!Object.prototype.hasOwnProperty.call(TARGETS, value)) {
      throw new Error(
        `unknown target: ${value} (expected one of: ${Object.keys(TARGETS).join(", ")})`,
      );
    }
    target = value;
  }
  return target;
}
