package android.graphics;
import java.util.ArrayList;
import java.util.List;
/** Test stand-in for android.graphics.Canvas: records what the renderer draws, and with which paint. */
public class Canvas {
    public static final class Draw {
        public final String text; // null for a fill or a rectangle
        public final int color;
        public final float left, top, right, bottom;
        public final boolean bold, underline, stroked;
        Draw(String text, int color, float left, float top, float right, float bottom, Paint p) {
            this.text = text; this.color = color; this.left = left; this.top = top; this.right = right; this.bottom = bottom;
            bold = p != null && p.bold; underline = p != null && p.underline; stroked = p != null && p.style == Paint.Style.STROKE;
        }
    }
    public final List<Draw> draws = new ArrayList<>();
    public void drawColor(int color, PorterDuff.Mode mode) { draws.add(new Draw(null, color, 0, 0, Float.MAX_VALUE, Float.MAX_VALUE, null)); }
    public void drawRect(float left, float top, float right, float bottom, Paint p) { draws.add(new Draw(null, p.color, left, top, right, bottom, p)); }
    public void drawTextRun(char[] text, int index, int count, int contextIndex, int contextCount, float x, float y, boolean rtl, Paint p) {
        draws.add(new Draw(new String(text, index, count), p.color, x, y, x, y, p));
    }
    public int save() { return 0; }
    public void restore() {}
    public void scale(float x, float y) {}
}
