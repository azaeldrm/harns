import { workers } from "../scripts/guard.mjs";

export default {
  preset: "jest-expo",
  testTimeout: 20000,
  testPathIgnorePatterns: [
    "/node_modules/",
    "\\.integration\\.test\\.",
    "/e2e/",
    "/scripts/",
    "/\\.cxx/"
  ],
  modulePathIgnorePatterns: [
    "<rootDir>/modules/[^/]+/android/(\\.cxx|build)/"
  ],
  modulePaths: ["<rootDir>/../node_modules"],
  moduleNameMapper: {
    "^react$": "<rootDir>/../node_modules/react",
    "^@/(.*)$": "<rootDir>/src/$1",
    "^harns-bridge$": "<rootDir>/src/testing/harns-bridge-mock.ts",
    "^harns-keys$": "<rootDir>/src/testing/harns-keys-mock.ts",
    "^harns-phone$": "<rootDir>/src/testing/harns-phone-mock.ts",
    "^harns-share$": "<rootDir>/src/testing/harns-share-mock.ts",
    "^harns-ssh$": "<rootDir>/src/testing/harns-ssh-mock.ts",
    "^harns-terminal$": "<rootDir>/src/testing/harns-terminal-mock.tsx"
  },
  setupFiles: [
    "<rootDir>/jest.setup.js"
  ],
  resolver: "react-native-reanimated/jest/resolver.js",
  transformIgnorePatterns: [
    "/node_modules/(?!(.pnpm|react-native|@react-native|@react-native-community|expo|@expo|@expo-google-fonts|react-navigation|@react-navigation|@sentry/react-native|native-base|standard-navigation|pele))",
    "/node_modules/react-native-reanimated/plugin/",
    "/node_modules/@react-native/babel-preset/"
  ],
  maxWorkers: workers(),
};
