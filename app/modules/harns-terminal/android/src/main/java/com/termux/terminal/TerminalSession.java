// Modified for harns: Termux's TerminalSession (terminal-emulator, Apache-2.0) kept its name and the API TerminalView
// uses, but runs no local process. Bytes of a remote terminal (herdr-core's terminal.attach stream) arrive through
// append(); keystrokes and size changes leave through a RemoteIO. See ../../../../../../../NOTICE.
package com.termux.terminal;

import java.nio.charset.StandardCharsets;
import java.util.UUID;

public final class TerminalSession extends TerminalOutput {

    /** Where a remote terminal's input and size go (harns sends them to hc as DATA and RESIZE frames). */
    public interface RemoteIO {
        void send(byte[] data);
        void resize(int columns, int rows);
    }

    public final String mHandle = UUID.randomUUID().toString();
    TerminalEmulator mEmulator;
    TerminalSessionClient mClient;
    public String mSessionName;
    private final Integer mTranscriptRows;
    private final RemoteIO mIo;
    private final byte[] mUtf8InputBuffer = new byte[5];

    public TerminalSession(Integer transcriptRows, TerminalSessionClient client, RemoteIO io) {
        mTranscriptRows = transcriptRows;
        mClient = client;
        mIo = io;
    }

    public void updateTerminalSessionClient(TerminalSessionClient client) {
        mClient = client;
        if (mEmulator != null) mEmulator.updateTerminalSessionClient(client);
    }

    /** The view's size changed: resize the emulator and tell the remote side. */
    public void updateSize(int columns, int rows, int cellWidthPixels, int cellHeightPixels) {
        if (mEmulator == null) initializeEmulator(columns, rows, cellWidthPixels, cellHeightPixels);
        else mEmulator.resize(columns, rows, cellWidthPixels, cellHeightPixels);
        mIo.resize(columns, rows);
    }

    public String getTitle() {
        return (mEmulator == null) ? null : mEmulator.getTitle();
    }

    public void initializeEmulator(int columns, int rows, int cellWidthPixels, int cellHeightPixels) {
        mEmulator = new TerminalEmulator(this, columns, rows, cellWidthPixels, cellHeightPixels, mTranscriptRows, mClient);
    }

    /** Bytes from the remote terminal (call on the main thread). */
    public void append(byte[] data, int length) {
        if (mEmulator == null) return;
        mEmulator.append(data, length);
        notifyScreenUpdate();
    }

    /** Input from the view (keys, IME, the emulator's own replies) goes to the remote side. */
    @Override
    public void write(byte[] data, int offset, int count) {
        byte[] out = new byte[count];
        System.arraycopy(data, offset, out, 0, count);
        mIo.send(out);
    }

    public void writeCodePoint(boolean prependEscape, int codePoint) {
        if (codePoint > 1114111 || (codePoint >= 0xD800 && codePoint <= 0xDFFF)) {
            throw new IllegalArgumentException("Invalid code point: " + codePoint);
        }
        int bufferPosition = 0;
        if (prependEscape) mUtf8InputBuffer[bufferPosition++] = 27;
        if (codePoint <= 0b1111111) {
            mUtf8InputBuffer[bufferPosition++] = (byte) codePoint;
        } else if (codePoint <= 0b11111111111) {
            mUtf8InputBuffer[bufferPosition++] = (byte) (0b11000000 | (codePoint >> 6));
            mUtf8InputBuffer[bufferPosition++] = (byte) (0b10000000 | (codePoint & 0b111111));
        } else if (codePoint <= 0b1111111111111111) {
            mUtf8InputBuffer[bufferPosition++] = (byte) (0b11100000 | (codePoint >> 12));
            mUtf8InputBuffer[bufferPosition++] = (byte) (0b10000000 | ((codePoint >> 6) & 0b111111));
            mUtf8InputBuffer[bufferPosition++] = (byte) (0b10000000 | (codePoint & 0b111111));
        } else {
            mUtf8InputBuffer[bufferPosition++] = (byte) (0b11110000 | (codePoint >> 18));
            mUtf8InputBuffer[bufferPosition++] = (byte) (0b10000000 | ((codePoint >> 12) & 0b111111));
            mUtf8InputBuffer[bufferPosition++] = (byte) (0b10000000 | ((codePoint >> 6) & 0b111111));
            mUtf8InputBuffer[bufferPosition++] = (byte) (0b10000000 | (codePoint & 0b111111));
        }
        write(mUtf8InputBuffer, 0, bufferPosition);
    }

    public TerminalEmulator getEmulator() { return mEmulator; }

    protected void notifyScreenUpdate() { if (mClient != null) mClient.onTextChanged(this); }

    public void reset() {
        if (mEmulator == null) return;
        mEmulator.reset();
        notifyScreenUpdate();
    }

    public void finishIfRunning() { }

    public synchronized boolean isRunning() { return true; }

    public synchronized int getExitStatus() { return 0; }

    @Override public void titleChanged(String oldTitle, String newTitle) { if (mClient != null) mClient.onTitleChanged(this); }
    @Override public void onCopyTextToClipboard(String text) { if (mClient != null) mClient.onCopyTextToClipboard(this, text); }
    @Override public void onPasteTextFromClipboard() { if (mClient != null) mClient.onPasteTextFromClipboard(this); }
    @Override public void onBell() { if (mClient != null) mClient.onBell(this); }
    @Override public void onColorsChanged() { if (mClient != null) mClient.onColorsChanged(this); }

    public int getPid() { return 0; }

    public String getCwd() { return null; }

    /** Text pasted (from the clipboard): through the emulator, so bracketed paste and newline handling apply. */
    public void paste(String text) {
        if (mEmulator != null) { mEmulator.paste(text); return; }
        byte[] bytes = text.getBytes(StandardCharsets.UTF_8);
        write(bytes, 0, bytes.length);
    }
}
