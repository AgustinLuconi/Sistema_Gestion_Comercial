import js from "@eslint/js"
import globals from "globals"
import reactHooks from "eslint-plugin-react-hooks"
import reactRefresh from "eslint-plugin-react-refresh"
import tseslint from "typescript-eslint"
import { defineConfig, globalIgnores } from "eslint/config"

export default defineConfig([
  // routeTree.gen.ts lo genera TanStack Router: no se lintea.
  globalIgnores(["dist", "src/routeTree.gen.ts"]),
  {
    files: ["**/*.{ts,tsx}"],
    extends: [js.configs.recommended, tseslint.configs.recommended, reactHooks.configs.flat.recommended, reactRefresh.configs.vite],
    languageOptions: {
      ecmaVersion: 2023,
      globals: globals.browser,
    },
  },
  {
    // shadcn exporta variantes de cva junto a sus componentes y TanStack Router exporta `Route`:
    // ambos patrones son intencionales y solo implican recarga completa del archivo en Fast Refresh.
    files: ["src/components/ui/**", "src/routes/**"],
    rules: { "react-refresh/only-export-components": "off" },
  },
])
