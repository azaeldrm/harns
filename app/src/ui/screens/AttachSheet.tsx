import * as Clipboard from "expo-clipboard";
import * as DocumentPicker from "expo-document-picker";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import * as ImagePicker from "expo-image-picker";
import { router, useLocalSearchParams } from "expo-router";
import { Pressable, StyleSheet, Text, View } from "react-native";
import { links } from "@/services/links";
import { shrinkPlan, upload, type Picked } from "@/services/uploads";
import { useAttachments } from "@/stores/attachments";
import { Icon, type IconName } from "@/ui/Icon";
import { useTheme } from "@/ui/theme";

/** Shrinks an image over 250 KB (JPEG), else reads it as is; returns it as Base64. */
async function prepareImage(uri: string, name: string, size: { bytes: number; width?: number; height?: number }): Promise<Picked> {
  const plan = shrinkPlan(size);
  if (plan) {
    const ref = await ImageManipulator.manipulate(uri).resize({ width: plan.width }).renderAsync();
    const out = await ref.saveAsync({ compress: plan.quality, format: SaveFormat.JPEG, base64: true });
    const base64 = out.base64 ?? "";
    return { name: name.replace(/\.\w+$/, "") + ".jpg", base64, bytes: Math.round((base64.length * 3) / 4), isImage: true };
  }
  const base64 = await new File(uri).base64();
  return { name, base64, bytes: size.bytes, isImage: true };
}

/** The composer's paperclip: photos and screenshots, the camera, any file, or the clipboard; sent beside the agent with hc put. */
export function AttachSheet() {
  const t = useTheme();
  const { machine, address } = useLocalSearchParams<{ machine: string; address: string }>();
  const key = `${machine}/${address}`;
  const send = async (p: Picked) => {
    const { add, update } = useAttachments.getState();
    add(key, { name: p.name, uploading: true, bytes: p.bytes });
    router.back();
    try {
      const conn = links.service(machine)?.conn;
      if (!conn) throw new Error("not connected");
      const r = await upload(conn, address, p);
      update(key, p.name, { uploading: false, path: r.path, bytes: r.bytes });
    } catch (e) {
      update(key, p.name, { uploading: false, error: (e as Error).message });
    }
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
    if (text) useAttachments.getState().setPaste(key, text); // text goes into the message, not uploaded
    router.back();
  };
  const rows: { icon: IconName; label: string; onPress: () => void; hint?: string }[] = [
    { icon: "image", label: "Photos & screenshots", onPress: () => void photos() },
    { icon: "camera", label: "Camera", onPress: () => void camera() },
    { icon: "file", label: "Files", onPress: () => void files() },
    { icon: "clipboard", label: "Paste from clipboard", hint: "image or text", onPress: () => void clipboard() },
  ];
  return (
    <View style={[styles.sheet, { backgroundColor: t.c.raised }]} accessibilityLabel="Attach">
      <Text style={[styles.h, { color: t.c.idle }]}>Add to the message</Text>
      {rows.map((r) => (
        <Pressable key={r.label} onPress={r.onPress} accessibilityRole="button" accessibilityLabel={r.label} style={({ pressed }) => [styles.row, pressed && { backgroundColor: t.c.selected }]}>
          <Icon name={r.icon} size={20} />
          <Text style={{ color: t.c.foreground, fontSize: 15, flex: 1 }}>{r.label}</Text>
          {r.hint ? <Text style={{ color: t.c.idle, fontSize: 12 }}>{r.hint}</Text> : null}
        </Pressable>
      ))}
      <Text style={[styles.foot, { color: t.c.dim }]}>Sent to the agent's machine with hc put, beside the agent.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  sheet: { flex: 1, paddingTop: 16 },
  h: { fontSize: 12, marginHorizontal: 20, marginBottom: 6 },
  row: { flexDirection: "row", alignItems: "center", gap: 14, height: 50, paddingHorizontal: 20 },
  foot: { fontSize: 12, marginHorizontal: 20, marginTop: 10 },
});
