/**
 * How a message reaches an agent, shared by the desktop chat (agent-chat) and the phone: whether it goes through the
 * harness's daemon instead of being typed, and how attached images are named in it.
 */

/**
 * Whether a message goes through the harness's daemon rather than typed into its terminal. Answers to a waiting prompt,
 * commands, shell lines and skills stay typed, since the terminal handles those.
 */
export function viaDaemon(h, status, typed) {
  if (!h?.daemon || status === "blocked" || /^[/!]/.test(typed)) return false;
  const invoke = h.skills?.invoke ?? "";
  return !(invoke && typed.split(/\s+/).some(w => w.length > 1 && w.startsWith(invoke)));
}

/** An image path as an @-mention, quoted when it has spaces. */
export function mention(path) { return /\s/.test(path) ? `@"${path}"` : `@${path}`; }

/**
 * The message as sent: images named the harness's way ahead of the text (pasted ones went first). `style` is how this
 * place gets images to the harness: "mention", "path", or "paste" (sent separately, so the text goes alone).
 */
export function withImages(h, paths, text, style = h?.images ?? "path") {
  if (!paths.length) return text;
  if (style === "paste") return text;
  const refs = paths.map(p => style === "mention" ? mention(p) : p);
  return [refs.join(" "), text].filter(Boolean).join(" ");
}

/**
 * How an agent starts with its first message: { run, task }, `run` being its command and `task` what herdr adds as its
 * last argument. Images are named in the text as in any message, or given to the harness's own option (`first.image`:
 * nothing can be pasted before it runs); the message goes in an option too (`first.message`) for a harness that reads a
 * plain argument as something else. `h` is null for an agent without an adapter, which gets the images' paths.
 */
export function firstMessage(h, run, text, paths) {
  const { image, message } = h?.first ?? {};
  const command = image ? [...run, ...paths.map(p => `${image}=${p}`)] : run;
  const said = image ? text : withImages(h, paths, text, h?.images === "mention" ? "mention" : "path");
  return said && message ? { run: [...command, `${message}=${said}`], task: "" } : { run: command, task: said };
}
