import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { Pressable, StyleSheet, View } from "react-native";
import { Text } from "@/ui/Text";
import { attachFile, prepareImage } from "@/services/attach-files";
import type { Picked } from "@/services/uploads";
import { currentSessionKey } from "@/services/session-key";
import { useAttachments } from "@/stores/attachments";
import { Icon, type IconName } from "@/ui/Icon";
import { InChatFont, useTheme } from "@/ui/theme";
import { background } from "@/services/background";

/** The composer's paperclip: photos and screenshots, the camera, any file, or the clipboard; sent beside the agent with hc put. */
export function AttachSheet() {
  const t = useTheme();
  const { machine, address } = useLocalSearchParams<{ machine: string; address: string }>();
  const send = async (p: Picked) => {
    router.back();
    await attachFile(machine, address, p);
  };
  const photos = async () => {
    const r = await ImagePicker.launchImageLibraryAsync({ mediaTypes: ["images"], quality: 1 });
    const a = r.assets?.[0];
    if (a) await send(await prepareImage(a.uri, a.fileName ?? "photo.jpg", { bytes: a.fileSize ?? 0, width: a.width, height: a.height }));
  };
  const camera = async () => {
    if (!(await ImagePicker.requestCameraPermissionsAsync()).granted) return;
    const r = await ImagePicker.launchCameraAsync({ quality: 0.9 });
    const a = r.assets?.[0];
    if (a) await send(await prepareImage(a.uri, `photo-${Date.now()}.jpg`, { bytes: a.fileSize ?? 0, width: a.width, height: a.height }));
  };
  const files = async () => {
    const r = await DocumentPicker.getDocumentAsync({ copyToCacheDirectory: true });
    const a = r.assets?.[0];
    if (!a) return;
    const isImage = (a.mimeType ?? "").startsWith("image/");
    await send(isImage ? await prepareImage(a.uri, a.name, { bytes: a.size ?? 0 }) : { name: a.name, base64: await new File(a.uri).base64(), bytes: a.size ?? 0, isImage: false });
  };
  const clipboard = async () => {
    if (await Clipboard.hasImageAsync()) {
      const img = await Clipboard.getImageAsync({ format: "png" });
      if (img) await send({ name: `clipboard-${Date.now()}.png`, base64: img.data.replace(/^data:image\/\w+;base64,/, ""), bytes: Math.round(img.data.length * 0.75), isImage: true });
      return;
    }
    const text = await Clipboard.getStringAsync();
    const key = currentSessionKey(machine, address);
    if (text && key) useAttachments.getState().setPaste(key, text); // text goes into the message, not uploaded
    router.back();
  };
  const rows: { icon: IconName; label: string; onPress: () => void; hint?: string }[] = [
    { icon: "image", label: "Photos & screenshots", onPress: () => background(photos()) },
    { icon: "camera", label: "Camera", onPress: () => background(camera()) },
    { icon: "file", label: "Files", onPress: () => background(files()) },
    { icon: "clipboard", label: "Paste from clipboard", hint: "image or text", onPress: () => background(clipboard()) },
  ];
  return (
    // the chat's sheet, opened from its reply box: in the Chat font like the rest of it
    <InChatFont>
      <View style={[styles.sheet, { backgroundColor: t.c.raised }]} accessibilityLabel="Attach">
        <Text style={[styles.h, { color: t.c.idle }]}>Add to the message</Text>
        {rows.map((r) => (
          <Pressable key={r.label} onPress={r.onPress} accessibilityRole="button" accessibilityLabel={r.label} style={({ pressed }) => [styles.row, pressed && !t.eink && { backgroundColor: t.c.selected }]}>
            <Icon name={r.icon} size={20} />
            <Text style={{ color: t.c.foreground, fontSize: 15, flex: 1 }}>{r.label}</Text>
            {r.hint ? <Text style={{ color: t.c.idle, fontSize: 12 }}>{r.hint}</Text> : null}
          </Pressable>
        ))}
        <Text style={[styles.foot, { color: t.c.dim }]}>Sent to the agent's machine with hc put, beside the agent.</Text>
      </View>
    </InChatFont>
  );
}

const styles = StyleSheet.create({
  sheet: { paddingTop: 16, paddingBottom: 24 },
  h: { fontSize: 12, marginHorizontal: 20, marginBottom: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, height: 50, paddingHorizontal: 20 },
  foot: { fontSize: 12, marginHorizontal: 20, marginTop: 10 },
});
