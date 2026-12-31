package starcrew.server;

import java.io.ByteArrayOutputStream;
import java.io.EOFException;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.Socket;
import java.nio.charset.StandardCharsets;

/** A minimal server-side WebSocket (RFC 6455): text messages, ping/pong, close. */
final class WebSocket {
    private static final int MAX_MESSAGE = 1 << 16;

    private final Socket socket;
    private final InputStream in;
    private final OutputStream out;

    WebSocket(Socket socket, InputStream in, OutputStream out) {
        this.socket = socket;
        this.in = in;
        this.out = out;
    }

    /** Reads the next text message; returns null when the browser closes the connection. */
    String readText() throws IOException {
        ByteArrayOutputStream message = new ByteArrayOutputStream();
        while (true) {
            int b0 = read(), b1 = read();
            boolean fin = (b0 & 0x80) != 0;
            int opcode = b0 & 0x0F;
            boolean masked = (b1 & 0x80) != 0;
            long len = b1 & 0x7F;
            if (len == 126) len = ((long) read() << 8) | read();
            else if (len == 127) {
                len = 0;
                for (int i = 0; i < 8; i++) len = (len << 8) | read();
            }
            if (len > MAX_MESSAGE || message.size() + len > MAX_MESSAGE) throw new IOException("message too large");
            byte[] mask = new byte[4];
            if (masked) readFully(mask);
            byte[] payload = new byte[(int) len];
            readFully(payload);
            if (masked) for (int i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];

            switch (opcode) {
                case 0x8 -> { // close
                    try {
                        sendFrame(0x8, new byte[0]);
                    } catch (IOException ignored) {
                    }
                    return null;
                }
                case 0x9 -> sendFrame(0xA, payload); // ping -> pong
                case 0xA -> {
                }
                case 0x0, 0x1, 0x2 -> {
                    message.write(payload);
                    if (fin) return message.toString(StandardCharsets.UTF_8);
                }
                default -> throw new IOException("bad opcode " + opcode);
            }
        }
    }

    void sendText(String text) throws IOException {
        sendFrame(0x1, text.getBytes(StandardCharsets.UTF_8));
    }

    private synchronized void sendFrame(int opcode, byte[] payload) throws IOException {
        int n = payload.length;
        byte[] header;
        if (n < 126) header = new byte[]{(byte) (0x80 | opcode), (byte) n};
        else if (n < 65536) header = new byte[]{(byte) (0x80 | opcode), 126, (byte) (n >> 8), (byte) n};
        else {
            header = new byte[10];
            header[0] = (byte) (0x80 | opcode);
            header[1] = 127;
            for (int i = 0; i < 8; i++) header[9 - i] = (byte) ((long) n >> (8 * i));
        }
        out.write(header);
        out.write(payload);
        out.flush();
    }

    private int read() throws IOException {
        int b = in.read();
        if (b < 0) throw new EOFException();
        return b;
    }

    private void readFully(byte[] buf) throws IOException {
        int off = 0;
        while (off < buf.length) {
            int r = in.read(buf, off, buf.length - off);
            if (r < 0) throw new EOFException();
            off += r;
        }
    }

    void close() {
        try {
            socket.close();
        } catch (IOException ignored) {
        }
    }
}
