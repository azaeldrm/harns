package android.util;
/** Test stand-in for android.util.Base64 (the emulator decodes OSC 52 clipboard data with it). */
public final class Base64 {
    public static final int DEFAULT = 0;
    public static byte[] decode(String s, int flags) { return java.util.Base64.getMimeDecoder().decode(s); }
    public static String encodeToString(byte[] b, int flags) { return java.util.Base64.getEncoder().encodeToString(b); }
}
