import { router, useFocusEffect, useLocalSearchParams, useNavigation } from "expo-router";
import { useCallback, useEffect } from "react";
import { BackHandler } from "react-native";
import { useKeys } from "@/services/keys";
import { useUi } from "@/stores";
import { usePanes } from "@/ui/panes";
import { parseSettingsSection } from "@/ui/screens/settings-sections";
import { SettingsSectionScreen } from "@/ui/screens/SettingsScreen";

export default function SettingsSectionRoute() {
  const { section } = useLocalSearchParams<{ section?: string | string[] }>();
  const id = parseSettingsSection(section);
  const tablet = usePanes() !== null;
  const navigation = useNavigation();

  const goBackToList = useCallback(() => {
    if ((navigation.getState()?.index ?? 0) > 0) navigation.goBack();
    else router.replace("/settings");
  }, [navigation]);

  useFocusEffect(useCallback(() => {
    if (tablet) {
      const ui = useUi.getState();
      if (id) ui.setSettingsSection(id);
      ui.setMiddle("settings");
      router.navigate("/");
      return;
    }
    if (!id) {
      goBackToList();
      return;
    }
    const sub = BackHandler.addEventListener("hardwareBackPress", () => {
      goBackToList();
      return true;
    });
    return () => sub.remove();
  }, [tablet, id, goBackToList]));

  useEffect(() => {
    if (!tablet && id) useUi.getState().setSettingsSection(id);
  }, [tablet, id]);

  useKeys((key) => {
    if (tablet || !id || (key !== "escape" && key !== "swipe")) return false;
    goBackToList();
    return true;
  });

  if (tablet || !id) return null;
  return <SettingsSectionScreen section={id} mode="phone" onBack={goBackToList} />;
}
