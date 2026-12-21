import { defineConfig, globalIgnores } from "eslint/config";
import stylistic from "@stylistic/eslint-plugin";
import tseslint from "typescript-eslint";

const exportedFunctions = [
  ":matches(ExportNamedDeclaration, ExportDefaultDeclaration) > :matches(FunctionDeclaration, ArrowFunctionExpression, FunctionExpression)",
  "ExportNamedDeclaration > VariableDeclaration > VariableDeclarator > :matches(ArrowFunctionExpression, FunctionExpression)",
];

export default defineConfig(
  globalIgnores([
    "**/dist/**",
    "dist-bundles/**",
    "src/desktop/{resources/runtime,release}/**",
    "src/generated/**",
    "src/vscode/{runtime,out,media}/**",
    "src/core/skills/built-in/**",
    "docs/.astro/**",
  ]),
  {
    files: ["{src,tests,docs/src}/**/*.{ts,tsx}"],
    extends: [tseslint.configs.recommended],
    plugins: { "@stylistic": stylistic },
    rules: {
      "@typescript-eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_" },
      ],
      "@stylistic/padding-line-between-statements": [
        "error",
        { blankLine: "always", prev: "import", next: "*" },
        { blankLine: "any", prev: "import", next: "import" },
      ],
      // Public parameters appear in IntelliSense. Keep local callbacks and loop counters concise.
      "no-restricted-syntax": [
        "error",
        ...exportedFunctions.map((fn) => ({
          selector: [
            "Identifier.params",
            "AssignmentPattern.params > Identifier.left",
            "RestElement.params > Identifier.argument",
          ]
            .map((param) => fn + " > " + param + "[name=/^[a-zA-Z]$/]")
            .join(", "),
          message: "Use a descriptive parameter name in an exported function.",
        })),
      ],
    },
  },
);
