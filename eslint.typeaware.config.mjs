/**
 * Type-aware ESLint overlay for Phase 3 high-risk rules.
 * Keep the default `eslint.config.mjs` non-type-aware for speed; this file is
 * the canonical type-aware path (`npm run lint:type-aware`).
 */
import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "references/**",
      "packages/swift-gui/Mokun/Resources/runtime/**",
      "**/*.d.ts",
      "**/*.test.ts",
      "**/*.inventory.test.ts"
    ]
  },
  {
    files: [
      "packages/runtime/src/**/*.ts",
      "packages/host/src/**/*.ts",
      "packages/core/src/**/*.ts"
    ],
    extends: [js.configs.recommended, ...tseslint.configs.recommendedTypeChecked],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname
      }
    },
    rules: {
      "no-console": "off",
      "no-control-regex": "off",
      "no-empty": ["error", { allowEmptyCatch: false }],
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": "error",
      "@typescript-eslint/no-unsafe-argument": "warn",
      "@typescript-eslint/no-unsafe-assignment": "warn",
      "@typescript-eslint/no-unsafe-member-access": "warn",
      "@typescript-eslint/no-unnecessary-type-assertion": "warn",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_"
        }
      ]
    }
  }
);
