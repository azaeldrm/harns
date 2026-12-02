package android.graphics;
/** Test stand-in for android.graphics.Color (the parts TerminalColors uses). */
public final class Color {
    public static int rgb(int r, int g, int b) { return 0xff000000 | (r << 16) | (g << 8) | b; }
    public static int argb(int a, int r, int g, int b) { return (a << 24) | (r << 16) | (g << 8) | b; }
    public static int red(int c) { return (c >> 16) & 0xff; }
    public static int green(int c) { return (c >> 8) & 0xff; }
    public static int blue(int c) { return c & 0xff; }
    public static int parseColor(String s) { return (int) (0xff000000L | Long.parseLong(s.substring(1), 16)); }
}
