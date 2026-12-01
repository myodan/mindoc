import { defineConfig } from "oxfmt";

export default defineConfig({
  sortImports: true,
  sortTailwindcss: { stylesheet: "src/styles/app.css" },
  ignorePatterns: [
    ".agents/skills/**",
    ".claude/skills/**",
    "src/convex/_generated/**",
    "src/route-tree.gen.ts",
    "src/paraglide/**",
  ],
});
