package xyz.naheel.quran;

import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.io.ByteArrayOutputStream;
import java.io.FileInputStream;
import java.security.MessageDigest;

/**
 * App-private storage for downloaded editions, under filesDir/offline/.
 * Every path comes from the web layer, so each one is resolved and checked
 * to stay inside that directory before it is used.
 */
final class OfflineStore {

    /** Receives the bytes written so far and the expected total (-1 if unknown). */
    interface Progress { void onProgress(long written, long total); }

    private final File root;

    OfflineStore(File filesDir) {
        this.root = new File(filesDir, "offline");
    }

    /** Resolves a relative path, or returns null if it would leave the store. */
    private File resolve(String rel) {
        if (rel == null || rel.isEmpty() || rel.startsWith("/") || rel.contains("\\")) return null;
        try {
            File f = new File(root, rel).getCanonicalFile();
            String base = root.getCanonicalPath() + File.separator;
            return f.getPath().startsWith(base) ? f : null;
        } catch (IOException e) {
            return null;
        }
    }

    boolean exists(String rel) {
        File f = resolve(rel);
        return f != null && f.exists();
    }

    boolean write(String rel, String text) {
        File f = resolve(rel);
        if (f == null) return false;
        try {
            File dir = f.getParentFile();
            if (dir != null && !dir.isDirectory() && !dir.mkdirs()) return false;
            try (OutputStream out = new FileOutputStream(f)) {
                out.write(text.getBytes(StandardCharsets.UTF_8));
            }
            return true;
        } catch (IOException e) {
            return false;
        }
    }

    /** Returns the file's text, or null when it is missing or unreadable. */
    String read(String rel) {
        File f = resolve(rel);
        if (f == null || !f.isFile()) return null;
        try {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream((int) Math.min(f.length(), 1 << 26));
            try (InputStream in = new FileInputStream(f)) {
                byte[] buf = new byte[32768];
                int n;
                while ((n = in.read(buf)) != -1) bytes.write(buf, 0, n);
            }
            return new String(bytes.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException | OutOfMemoryError e) {
            return null;
        }
    }

    /** Total bytes of a file, or of everything below a directory. */
    long size(String rel) {
        File f = resolve(rel);
        return f == null ? 0 : sizeOf(f);
    }

    private static long sizeOf(File f) {
        if (f.isFile()) return f.length();
        long total = 0;
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) total += sizeOf(k);
        return total;
    }

    boolean delete(String rel) {
        File f = resolve(rel);
        if (f == null) return false;
        return !f.exists() || deleteTree(f);
    }

    private static boolean deleteTree(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        return f.delete();
    }

    /**
     * Downloads url to rel via a ".part" file that is renamed only after a
     * complete response whose first non-blank byte is '[' or '{' (an HTML
     * error page served with status 200 must not be kept as a JSON file).
     * Returns the HTTP status on success, or a negative number on failure
     * (-1 network error, -2 bad path, -3 unexpected content, -4 disk error).
     */
    int download(String url, String rel) {
        return fetch(url, rel, true, 0, "", null);
    }

    /**
     * Same as download() for binary files (audio). The content is not
     * inspected; the byte count must equal expectedBytes when that is
     * positive, and the SHA-256 must equal sha256Hex when that is not empty.
     * -3 is returned when either check fails.
     */
    int downloadBinary(String url, String rel, long expectedBytes, String sha256Hex, Progress progress) {
        return fetch(url, rel, false, expectedBytes, sha256Hex, progress);
    }

    /** Absolute path of a stored file, or "" when rel is not inside the store. */
    String path(String rel) {
        File f = resolve(rel);
        return f == null ? "" : f.getPath();
    }

    private int fetch(String url, String rel, boolean json, long expectedBytes, String sha256Hex, Progress progress) {
        File dest = resolve(rel);
        if (dest == null) return -2;
        File dir = dest.getParentFile();
        if (dir != null && !dir.isDirectory() && !dir.mkdirs()) return -4;
        File part = new File(dest.getPath() + ".part");
        HttpURLConnection conn = null;
        try {
            conn = (HttpURLConnection) new URL(url).openConnection();
            conn.setConnectTimeout(15000);
            conn.setReadTimeout(30000);
            int status = conn.getResponseCode();
            if (status < 200 || status >= 300) return status;
            long expected = conn.getContentLength();
            long written = 0;
            int first = -1;
            MessageDigest digest = null;
            if (!json && sha256Hex != null && !sha256Hex.isEmpty()) {
                try { digest = MessageDigest.getInstance("SHA-256"); }
                catch (java.security.NoSuchAlgorithmException e) { return -4; }
            }
            try (InputStream in = new BufferedInputStream(conn.getInputStream());
                 OutputStream out = new FileOutputStream(part)) {
                byte[] buf = new byte[32768];
                int n;
                while ((n = in.read(buf)) != -1) {
                    for (int i = 0; first < 0 && i < n; i++) {
                        byte b = buf[i];
                        if (b != ' ' && b != '\n' && b != '\r' && b != '\t') first = b;
                    }
                    out.write(buf, 0, n);
                    if (digest != null) digest.update(buf, 0, n);
                    written += n;
                    if (progress != null) progress.onProgress(written, expected > 0 ? expected : expectedBytes > 0 ? expectedBytes : -1);
                }
            }
            // Content-Length is -1 for chunked or compressed bodies; only check when known.
            if (expected >= 0 && written != expected) { part.delete(); return -1; }
            if (json && first != '[' && first != '{') { part.delete(); return -3; }
            if (!json) {
                boolean bad = written == 0 || (expectedBytes > 0 && written != expectedBytes);
                if (!bad && digest != null) {
                    StringBuilder hex = new StringBuilder();
                    for (byte b : digest.digest()) hex.append(String.format("%02x", b & 0xff));
                    bad = !hex.toString().equalsIgnoreCase(sha256Hex.trim());
                }
                if (bad) { part.delete(); return -3; }
            }
            if (dest.exists() && !dest.delete()) { part.delete(); return -4; }
            return part.renameTo(dest) ? status : -4;
        } catch (IOException e) {
            part.delete();
            return -1;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }
}
