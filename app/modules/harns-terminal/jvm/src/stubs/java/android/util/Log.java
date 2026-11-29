package android.util;
/** Test stand-in for android.util.Log. */
public final class Log {
    public static int e(String t, String m) { return 0; } public static int e(String t, String m, Throwable e) { return 0; }
    public static int w(String t, String m) { return 0; } public static int w(String t, String m, Throwable e) { return 0; }
    public static int i(String t, String m) { return 0; } public static int d(String t, String m) { return 0; }
    public static int v(String t, String m) { return 0; } public static String getStackTraceString(Throwable e) { return ""; }
}
