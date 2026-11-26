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
  ],
  jsPlugins: ["@convex-dev/eslint-plugin"],
  overrides: [
    {
      files: ["**/convex/**/*.ts"],
      rules: {
        ...convexPlugin.configs.recommended[0].rules,
      },
    },
  ],
});
