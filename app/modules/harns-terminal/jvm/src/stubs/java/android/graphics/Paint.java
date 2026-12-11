package android.graphics;
/** Test stand-in for android.graphics.Paint: a monospace font 10 wide and 20 high. */
public class Paint {
    public enum Style { FILL, STROKE }
    int color;
    boolean bold, underline;
    Style style = Style.FILL;
    public void setTypeface(Typeface t) {}
    public void setAntiAlias(boolean on) {}
    public void setTextSize(float size) {}
    public float getFontSpacing() { return 20; }
    public float ascent() { return -15; }
    public float measureText(String text) { return 10 * text.length(); }
    public float measureText(CharSequence text, int start, int end) { return 10 * (end - start); }
    public float measureText(char[] text, int index, int count) { return 10 * count; }
    public void setColor(int c) { color = c; }
    public void setStyle(Style s) { style = s; }
    public void setStrokeWidth(float w) {}
    public void setFakeBoldText(boolean on) { bold = on; }
    public void setUnderlineText(boolean on) { underline = on; }
    public void setTextSkewX(float skew) {}
    public void setStrikeThruText(boolean on) {}
}
