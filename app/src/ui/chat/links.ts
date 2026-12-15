/**
 * Links in chat, as the desktop opens them (core/model/chat/links.js, shared with agent-chat): web and mail addresses
 * in the phone's browser or mail app; anything else a reply links to (`/srv/x/STORY.md:12`, `<…/A B.md>`, `file:///…`,
 * `web/main.js`) as a file of the session, opened in Files (which places a relative path in the session's folder).
 */
import { linkTarget as coreTarget } from "@harns/core/model/chat/links.js";

export { fileLink, fileLinks, isImagePath, linkPath, splitUrls } from "@harns/core/model/chat/links.js";
export type LinkTarget = { kind: "web"; url: string } | { kind: "file"; path: string };
export const linkTarget = (raw: string): LinkTarget | null => coreTarget(raw) as LinkTarget | null;
