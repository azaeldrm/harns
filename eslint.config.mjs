import js from "@eslint/js";
import expo from "eslint-config-expo/flat.js";
import { defineConfig, globalIgnores } from "eslint/config";
import globals from "globals";
import tseslint from "typescript-eslint";
import { withoutRoar } from "./scripts/roar.mjs";

const unused = ["error", { args: "after-used", caughtErrors: "none", ignoreRestSiblings: true, varsIgnorePattern: "^_", argsIgnorePattern: "^_", destructuredArrayIgnorePattern: "^_" }];

// `no-restricted-syntax` options replace each other when two blocks match a file, so each folder gets one whole list.
const hcRules = [
  { selector: "Literal[value='doc.set']", message: "hc documents belong to the desktop apps (herdr-app, ovis-layout): writing one overwrites the person's layout on every machine." },
  { selector: "CallExpression[arguments.0.value='terminal.run'] > ObjectExpression > Property[key.name=/^(argv|cwd)$/]", message: "Start programs with startIn (services/launch.ts): hc runs argv without the login PATH, so ~/.local/bin isn't found, and doesn't expand ~ in cwd." },
];
const devRules = [
  { selector: "CallExpression[callee.name='trace']:not(IfStatement:has(MemberExpression[property.name='EXPO_PUBLIC_HARNS_DEV']) CallExpression)", message: 'Guard it here with if (__DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1"): Metro drops the call from a release only where the check is written out.' },
];
const herdrRules = [
  { selector: "CallExpression[callee.property.name='toString'][arguments.0.value=/^base64(url)?$/]", message: "herdr's Buffer encodes base64 as an empty string: use toBase64 (src/markdown-files/bytes.js)." },
];

/** Rules that find bugs, for every hand-written JS and TS file. Layout is left to the author: there is no formatter. */
export default defineConfig([
  globalIgnores([
    ".claude/", "**/.local/", "**/.expo/", "app/android/", "app/ios/", "app/expo-env.d.ts", "app/modules/*/android/", "app/modules/*/jvm/",
    // built from harns-layout/src and core by harns-layout/scripts/package.py
    "harns-layout/layouts/*/mods/", "harns-layout/mods/*/mods/",
    // third-party code: Pele (scripts/vendor-pele.mjs), thinking-orbs (scripts/vendor-orbs.mjs), ascii-sharks
    "harns-layout/src/*/vendor/", "harns-layout/scripts/backdrop/vendor/", "core/orbs/thinking-orbs/",
    // written by core/scripts/bundle-readers.mjs and core/scripts/gen-hc-types.mjs
    "core/bundles/*.generated.js", "core/hc/*.generated.d.ts",
  ]),
  { linterOptions: { reportUnusedDisableDirectives: "error" } },
  js.configs.recommended,
  { rules: { "no-empty": ["error", { allowEmptyCatch: true }], "no-unused-vars": unused } },

  { files: ["**/*.mjs", "app/*.js", "app/plugins/**/*.js"], languageOptions: { globals: globals.node } },
  { files: ["app/*.js", "app/plugins/**/*.js"], languageOptions: { sourceType: "commonjs" } },
  { files: ["core/**/*.js"], languageOptions: { globals: globals["shared-node-browser"] } },
  // herdr's mod runtime
  { files: ["harns-layout/src/**/*.js"], languageOptions: { globals: { ...globals["shared-node-browser"], localStorage: "readonly", window: "readonly" } } },
  { files: ["app/src/**/*.{ts,tsx}", "core/**/*.js"], ignores: ["**/*.test.*"], rules: { "no-restricted-syntax": ["error", ...hcRules, ...devRules] } },
  { files: ["harns-layout/src/**/*.js"], rules: { "no-restricted-syntax": ["error", ...herdrRules] } },
  {
    // replaces the block above's no-restricted-syntax for the app, so it carries those rules too
    files: ["app/src/**/*.{ts,tsx}"],
    ignores: ["**/*.test.*", "app/src/services/hc.ts"],
    rules: {
      "no-restricted-syntax": ["error", ...hcRules, ...devRules,
        { selector: "TSMethodSignature[key.name=/^(call|open)$/]", message: "Type hc's connection with HcConn or HcStreams (app/src/services/hc.ts): hc's schema checks the method, params and result." }],
    },
  },
  {
    files: ["app/src/**/*.{ts,tsx}"],
    ignores: ["**/*.test.*", "app/src/services/base64.ts"],
    rules: {
      "no-restricted-globals": ["error", ...["atob", "btoa"].map((name) => ({ name, message: "Use app/src/services/base64.ts: one Base64 for hc's bytes and UTF-8 text." })),
        ...["escape", "unescape"].map((name) => ({ name, message: "Use app/src/services/base64.ts: escape/unescape throw on a character split across two chunks." }))],
    },
  },
  { files: ["harns-layout/demo/**/*.js"], languageOptions: { globals: globals.browser } },

  {
    files: ["app/**/*.{js,ts,tsx}"],
    extends: [expo],
    settings: { "import/resolver": { typescript: { project: "app/tsconfig.json" } } },
    rules: {
      // imports after jest.mock, and style
      "import/first": "off",
      "react/no-unescaped-entities": "off",
      // a component written inside another is a new type on each render: React remounts it and all it holds (an Svg
      // redrawn on every poll, a child's state lost)
      "react/no-unstable-nested-components": ["error", { allowAsProps: true }],
      // what the React Compiler needs, which the app doesn't use: they report latest-value refs and Reanimated's
      // shared values, which are correct without it
      "react-hooks/immutability": "off",
      "react-hooks/purity": "off",
      "react-hooks/refs": "off",
      "react-hooks/set-state-in-effect": "off",
    },
  },
  { files: ["app/jest.setup.js"], languageOptions: { globals: globals.jest } },
  {
    files: ["app/**/*.{ts,tsx}"],
    extends: [tseslint.configs.recommendedTypeCheckedOnly],
    languageOptions: { parserOptions: { project: "app/tsconfig.json", tsconfigRootDir: import.meta.dirname } },
    rules: {
      "no-unused-vars": "off",
      "@typescript-eslint/no-unused-vars": unused,
      // require inside jest.mock, and style
      "@typescript-eslint/array-type": "off",
      "@typescript-eslint/no-require-imports": "off",
      "@typescript-eslint/prefer-promise-reject-errors": ["error", { allowThrowingAny: true, allowThrowingUnknown: true }],
      // a promise is awaited, caught, or started with background() (app/src/services/background.ts), which reports its
      // failure: `void` would drop it without a word in a release build
      "@typescript-eslint/no-floating-promises": ["error", { ignoreVoid: false }],
      // hc's replies and the shared JS model are `any` on purpose: over 1,300 reports, none a bug
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      // `act(async () => {})`, fakes of async functions, and expect(module.method)
      "@typescript-eslint/no-unnecessary-type-assertion": "off",
      "@typescript-eslint/require-await": "off",
      "@typescript-eslint/unbound-method": "off",
    },
  },
  // CI has no Roar: its imports don't resolve there and its types read as any
  ...(withoutRoar() ? [{
    files: ["app/src/**/*.{ts,tsx}"],
    rules: { "import/no-unresolved": ["error", { ignore: ["^roar(/|$)"] }], "@typescript-eslint/no-redundant-type-constituents": "off" },
  }] : []),
]);
