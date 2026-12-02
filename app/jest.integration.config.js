// Integration tests: run against real hc on HC_TEST_HOST (e.g. homelab-compute) and the dev/test-sshd container.
// `npm run test:integration -w app`. Without HC_TEST_HOST every integration test is skipped.
module.exports = {
  preset: "jest-expo",
  testMatch: ["**/*.integration.test.ts", "**/*.integration.test.tsx"],
  moduleNameMapper: { "^@/(.*)$": "<rootDir>/src/$1" },
  testTimeout: 60000,
};
