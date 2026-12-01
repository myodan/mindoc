import { resolve } from "node:path";

import convexPlugin from "@convex-dev/eslint-plugin";
import { tanstackConfig } from "@tanstack/oxlint-config";
import tailwindcss from "eslint-plugin-tailwindcss";
import { defineConfig } from "oxlint";

const tailwindRecommended = tailwindcss.configs.recommended;

if (Array.isArray(tailwindRecommended)) {
  throw new Error("Unexpected Tailwind CSS config array");
}

export default defineConfig({
  extends: [tanstackConfig],
  env: tanstackConfig.env,
  ignorePatterns: [
    ...tanstackConfig.ignorePatterns,
    ".agents/skills/**",
    ".claude/skills/**",
    "src/convex/_generated/**",
    "src/paraglide/**",
  ],
  jsPlugins: [
    "@convex-dev/eslint-plugin",
    "eslint-plugin-tailwindcss",
    { name: "paraglide", specifier: "@inlang/paraglide-js/eslint" },
  ],
  settings: {
    tailwindcss: {
      cssConfigPath: resolve(import.meta.dirname, "src/styles/app.css"),
    },
  },
  rules: {
    ...tailwindRecommended.rules,
    "tailwindcss/no-custom-classname": ["warn", { whitelist: ["^chat-markdown$"] }],
    "paraglide/no-dynamic-message-access": ["error", { messageModuleDirectories: ["paraglide"] }],
  },
  overrides: [
    {
      files: ["**/convex/**/*.ts"],
      rules: {
        ...convexPlugin.configs.recommended[0].rules,
      },
    },
  ],
});
