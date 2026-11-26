import { defineConfig } from "oxfmt";

export default defineConfig({
  sortImports: true,
  sortTailwindcss: true,
  ignorePatterns: [
    ".agents/skills/**",
    ".claude/skills/**",
    "convex/_generated/**",
    "src/route-tree.gen.ts",
    "src/paraglide/**",
  ],
});
