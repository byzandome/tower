import StyleDictionary from "style-dictionary";

// One source (tokens.json) for every client; see ADR 0011. Output is committed and checked for drift in CI.
const sd = new StyleDictionary({
  source: ["tokens.json"],
  platforms: {
    css: {
      transformGroup: "css",
      buildPath: "generated/css/",
      files: [
        { destination: "tokens.css", format: "css/variables", options: { outputReferences: true } },
      ],
    },
    // Keycloak serves its theme from its own folder, so it needs a copy of the variables.
    keycloak: {
      transformGroup: "css",
      buildPath: "../../infra/keycloak/themes/tower/login/resources/css/",
      files: [
        { destination: "tokens.css", format: "css/variables", options: { outputReferences: true } },
      ],
    },
    ios: {
      transformGroup: "ios-swift",
      buildPath: "generated/swift/",
      files: [
        {
          destination: "TowerTokens.swift",
          format: "ios-swift/class.swift",
          options: { className: "TowerTokens" },
        },
      ],
    },
    android: {
      transformGroup: "compose",
      buildPath: "generated/kotlin/",
      files: [
        {
          destination: "TowerTokens.kt",
          format: "compose/object",
          options: { className: "TowerTokens", packageName: "dev.zandome.tower.tokens" },
        },
      ],
    },
  },
});

await sd.buildAllPlatforms();
