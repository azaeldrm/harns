import { requireNativeView } from "expo";
import { requireNativeModule, type EventSubscription } from "expo-modules-core";
import type { ComponentType } from "react";
import type { ViewProps } from "react-native";

/** One shortcut: `key` is told as `chord` is pressed, `up` as it's let go (src/services/key-table.ts). */
export type Binding = {
  /**
   * "ctrl-", "alt-" and "shift-", in that order, then a letter or enter, escape, tab, space, up, down,
   * left or right; or "right-ctrl", tapped alone.
   */
  chord: string;
  key: string;
  up?: string;
  /** Taken only while all of these are (`take`), and the views' own otherwise. "box" also needs a text field focused. */
  needs?: readonly string[];
  /** Taken in a focused terminal too, which otherwise gets every key. */
  terminal?: boolean;
  /** Only while the clipboard holds an image and no text. */
  image?: boolean;
};

type Native = {
  /**
   * From now on these shortcuts (the first that fits a press), and a touchpad's two fingers swiped left to right
   * ("swipe"), arrive as onKey instead of reaching the app's views.
   */
  start(table: readonly Binding[]): void;
  /** Says that one of the table's `needs` is met, or no longer. */
  take(what: string, on: boolean): void;
  /** Whether a hardware keyboard is connected and open. */
  hasKeyboard(): boolean;
  /** Android's own Back, as its button or gesture does it. */
  back(): void;
  addListener(event: "onKey", fn: (e: { key: string }) => void): EventSubscription;
  /** A hardware keyboard was connected or opened. */
  addListener(event: "onKeyboard", fn: () => void): EventSubscription;
};

/** A hardware keyboard's keys and a touchpad's swipe. The on-screen keyboard never comes through here. */
export const HarnsKeys = requireNativeModule<Native>("HarnsKeys");

/** Fills a Modal, whose window HarnsKeys doesn't see: the swipe there asks it to close, as Back does (Esc already does). */
export const SwipeToClose = requireNativeView("HarnsKeys") as ComponentType<ViewProps>;
