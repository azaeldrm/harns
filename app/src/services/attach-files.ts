import * as Clipboard from "expo-clipboard";
import { File } from "expo-file-system";
import { ImageManipulator, SaveFormat } from "expo-image-manipulator";
import { links } from "@/services/links";
import { shrinkPlan, upload, MAX_IMAGE_BYTES, type Picked } from "@/services/uploads";
import { keepSent } from "@/services/sent-images";
import { currentSessionKey } from "@/services/session-key";
import { useAttachments } from "@/stores/attachments";
import { background } from "@/services/background";

/** Shrinks an image over 250 KB (JPEG), else reads it as is; returns it as Base64. Without a width, it's measured first. */
export async function prepareImage(uri: string, name: string, size: { bytes: number; width?: number; height?: number }): Promise<Picked> {
  let plan = shrinkPlan(size);
  if (!plan && !size.width && size.bytes > MAX_IMAGE_BYTES) {
    const probe = await ImageManipulator.manipulate(uri).renderAsync();
    plan = shrinkPlan({ ...size, width: probe.width, height: probe.height });
  }
  if (plan) {
    const ref = await ImageManipulator.manipulate(uri).resize({ width: plan.width }).renderAsync();
    const out = await ref.saveAsync({ compress: plan.quality, format: SaveFormat.JPEG, base64: true });
    const base64 = out.base64 ?? "";
    return { name: name.replace(/\.\w+$/, "") + ".jpg", base64, bytes: Math.round((base64.length * 3) / 4), isImage: true };
  }
  const base64 = await new File(uri).base64();
  return { name, base64, bytes: size.bytes, isImage: true };
}

/** Sends `p` beside the agent with hc put, shown above its composer while it goes (and where it landed, or why not). */
export async function attachFile(machine: string, address: string, p: Picked): Promise<void> {
  const key = currentSessionKey(machine, address);
  if (!key) return; // the agent isn't listed (gone): nothing to attach beside
  const { add, update } = useAttachments.getState();
  add(key, { name: p.name, uploading: true, bytes: p.bytes });
  try {
    const conn = links.service(machine)?.conn;
    if (!conn) throw new Error("not connected");
    const r = await upload(conn, address, p);
    update(key, p.name, { uploading: false, path: r.path, bytes: r.bytes });
    if (p.isImage) background(keepSent(machine, r.path, p.base64)); // its message shows it without fetching it back
  } catch (e) {
    update(key, p.name, { uploading: false, error: (e as Error).message });
  }
}

/** The clipboard's image, or null when it holds none. */
export async function clipboardImage(): Promise<Picked | null> {
  if (!(await Clipboard.hasImageAsync())) return null;
  const img = await Clipboard.getImageAsync({ format: "png" });
  return img && { name: `clipboard-${Date.now()}.png`, base64: img.data.replace(/^data:image\/\w+;base64,/, ""), bytes: Math.round(img.data.length * 0.75), isImage: true };
}
