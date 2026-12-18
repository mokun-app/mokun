import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  {
    ignores: [
      "**/dist/**",
      "**/node_modules/**",
      "references/**",
      // Bundled/generated Swift resources (runtime JS, python, python site
      // packages) are build inputs, not product source.
      "packages/swift-gui/Mokun/Resources/**",
      "packages/swift-gui/build/**",
      "apps/tauri-gui/src-tauri/target/**",
      "apps/tauri-gui/src-tauri/gen/**",
      "apps/tauri-gui/src-tauri/resources/**",
      "**/*.d.ts"
    ]
  },
  {
    files: ["**/*.ts", "**/*.tsx"],
    extends: [js.configs.recommended, ...tseslint.configs.recommended],
    languageOptions: {
      parserOptions: {
        project: false
      }
    },
    rules: {
      "no-console": "off",
      "no-control-regex": "off",
      "no-empty": ["error", { allowEmptyCatch: false }],
      "@typescript-eslint/no-explicit-any": "off",
      "@typescript-eslint/no-unused-vars": [
        "error",
        {
          argsIgnorePattern: "^_",
          varsIgnorePattern: "^_",
          caughtErrorsIgnorePattern: "^_"
        }
      ]
    }
  },
  {
    // Vendored CodeGraph keeps its upstream style so its diff against the imported tag stays
    // readable; `tsc` (noUnusedLocals, strict) still gates it.
    files: ["packages/codegraph/**/*.ts"],
    linterOptions: { reportUnusedDisableDirectives: "off" },
    rules: {
      "@typescript-eslint/no-require-imports": "off",
      "@typescript-eslint/no-unused-vars": "off",
      "no-empty": "off",
      "no-regex-spaces": "off",
      "no-case-declarations": "off",
      "prefer-const": "off",
      "no-useless-escape": "off"
    }
  }
);
