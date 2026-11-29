/**
 * Debug-only switches for validating on the Expo cloud emulator. On in a dev client (__DEV__) or a build made with
 * EXPO_PUBLIC_HARNS_DEV=1 (the EAS `development` profile); off — and stripped by the minifier — in release builds,
 * where both are false at build time.
 */
export const DEV_ENABLED: boolean = __DEV__ || process.env.EXPO_PUBLIC_HARNS_DEV === "1";
