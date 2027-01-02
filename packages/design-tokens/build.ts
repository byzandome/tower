import StyleDictionary from "style-dictionary";

// One source (tokens.json) for every client; see ADR 0011. Output is committed and checked for drift in CI.
// The web uses the names shadcn/ui expects (ADR 0029). An installation changes a theme by setting
// these variables, so everything else points at them.

// `--color-*` are the names the CSS modules and the sign-in theme still use.
StyleDictionary.registerFormat({
  name: "css/shadcn",
  format: ({ dictionary }) => {
    const lines = dictionary.allTokens.flatMap((token) => {
      const [group, ...rest] = token.path;
      const reference = /^\{color\.(.+)\}$/.exec(String(token.original.$value))?.[1];
      const value = reference ? `var(--${reference})` : token.$value;
      if (group === "color") {
        const name = rest.join("-");
        return [`--${name}: ${value};`, `--color-${name}: var(--${name});`];
      }
      // One variable rounds every corner; the others follow it.
      if (token.name === "size-radius-s") return [`--${token.name}: calc(var(--radius) - 2px);`];
      if (token.name === "size-radius-m")
        return [`--radius: ${value};`, `--${token.name}: var(--radius);`];
      if (token.name === "size-radius-l") return [`--${token.name}: calc(var(--radius) + 4px);`];
      return [`--${token.name}: ${value};`];
    });
    return `/* Do not edit: generated from tokens.json. */\n\n:root {\n  ${lines.join("\n  ")}\n}\n`;
  },
});

// What Tailwind may use: our colours and corners, and none of its palette.
StyleDictionary.registerFormat({
  name: "css/tailwind-theme",
  format: ({ dictionary }) => {
    const colors = dictionary.allTokens
      .filter((token) => token.path[0] === "color")
      .map((token) => token.path.slice(1).join("-"));
    const lines = [
      "--color-*: initial;",
      "--color-black: #000000;",
      "--color-white: #ffffff;",
      ...colors.map((name) => `--color-${name}: var(--${name});`),
      "--radius-sm: var(--size-radius-s);",
      "--radius-md: var(--size-radius-m);",
      "--radius-lg: var(--size-radius-l);",
    ];
    return `/* Do not edit: generated from tokens.json. */\n\n@theme inline {\n  ${lines.join("\n  ")}\n}\n`;
  },
});

const sd = new StyleDictionary({
  source: ["tokens.json"],
  platforms: {
    css: {
      transformGroup: "css",
      buildPath: "generated/css/",
      files: [
        { destination: "tokens.css", format: "css/shadcn" },
        { destination: "theme.css", format: "css/tailwind-theme" },
      ],
    },
    // Keycloak serves its theme from its own folder, so it needs a copy of the variables.
    keycloak: {
      transformGroup: "css",
      buildPath: "../../infra/keycloak/themes/tower/login/resources/css/",
      files: [{ destination: "tokens.css", format: "css/shadcn" }],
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
