import convexPlugin from "@convex-dev/eslint-plugin";
import { tanstackConfig } from "@tanstack/oxlint-config";
import { defineConfig } from "oxlint";

export default defineConfig({
  extends: [tanstackConfig],
  env: tanstackConfig.env,
  ignorePatterns: [
    ...tanstackConfig.ignorePatterns,
    ".agents/skills/**",
    ".claude/skills/**",
    "convex/_generated/**",
    "src/paraglide/**",
  ],
  jsPlugins: [
    "@convex-dev/eslint-plugin",
    { name: "paraglide", specifier: "@inlang/paraglide-js/eslint" },
  ],
  rules: {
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
