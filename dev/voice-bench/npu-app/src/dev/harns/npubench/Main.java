package dev.harns.npubench;

import android.app.Activity;
import android.os.Bundle;
import android.view.WindowManager;
import android.widget.TextView;

/** Runs voice-bench once as a normal app: am start -n dev.harns.npubench/.Main --es args "--model ... --npu ..." --es out name */
public class Main extends Activity {
    static { System.loadLibrary("voicebench"); }
    static native int run(String libDir, String out, String[] args);
    private static boolean started;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        TextView view = new TextView(this);
        view.setPadding(48, 160, 48, 48);
        view.setText("harns NPU test: running. Nothing is recorded or sent.");
        setContentView(view);
        String args = getIntent().getStringExtra("args"), out = getIntent().getStringExtra("out");
        if (args == null || out == null || started) return;
        started = true;  // one run per process: stdout is redirected for good
        String libs = getApplicationInfo().nativeLibraryDir;
        String[] list = args.replace("{libs}", libs).replace("{files}", getFilesDir().getPath()).trim().split(" +");
        new Thread(() -> {
            int code = run(libs, getFilesDir() + "/" + out, list);
            runOnUiThread(() -> view.setText("harns NPU test: finished, code " + code));
        }).start();
    }
}
