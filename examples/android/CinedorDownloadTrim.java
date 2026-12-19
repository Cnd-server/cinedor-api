package com.cinedor.player;

import java.io.File;
import java.io.IOException;
import java.io.RandomAccessFile;
import java.net.URLDecoder;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Cuts the first 3.5 seconds from MP4 files downloaded from MovieLinkBD (S2) and MovieNestBD (S4).
 * Works in Java and Kotlin apps. Needs no library and no internet.
 *
 * Nothing is re-encoded, so it takes well under a second even for a 2 GB movie.
 * Only the file's index (the "moov" box) is changed: every track gets an edit list
 * that starts playback at 3.5 s. The new index is written at the end of the file and
 * the old one is turned into empty space, so the video data is never copied.
 *
 * Use it after the download has finished, on a background thread:
 *
 *   if (CinedorDownloadTrim.needsTrim(src, url)) {
 *       boolean cut = CinedorDownloadTrim.trim(file);   // false = left as it was (MKV etc.)
 *   }
 *
 * Files that are not a plain MP4 (MKV, WebM, fragmented MP4, broken files) are left as they are.
 * A file cut once (by this class or by the CINEDOR worker) is never cut again.
 */
public final class CinedorDownloadTrim {
    public static final double TRIM_SEC = 3.5;
    private static final Pattern HOSTS = Pattern.compile("movielinkbd|movienestbd", Pattern.CASE_INSENSITIVE);
    private static final Pattern PROXIED = Pattern.compile("[?&]src=(s2|s4)(&|$)", Pattern.CASE_INSENSITIVE);
    private static final byte[] MARK = "CINEDOR-TRIM".getBytes(StandardCharsets.US_ASCII);
    private static final long MAX_MOOV = 64L * 1024 * 1024;

    private CinedorDownloadTrim() {}

    /** True for S2 and S4, and for any link on movielinkbd or movienestbd (also inside a CINEDOR /stream link). */
    public static boolean needsTrim(String src, String url) {
        String s = src == null ? "" : src.trim().toLowerCase(Locale.ROOT);
        if (s.equals("s2") || s.equals("s4")) return true;
        String u = url == null ? "" : url;
        if (PROXIED.matcher(u).find()) return true;
        try { u = URLDecoder.decode(u, "UTF-8"); } catch (Exception ignored) {}
        return HOSTS.matcher(u).find();
    }

    /** Cuts the first 3.5 s. Returns true if the file was changed, false if it was left as it was. */
    public static boolean trim(File file) throws IOException {
        try (RandomAccessFile raf = new RandomAccessFile(file, "rw")) {
            long total = raf.length();
            if (total < 16) return false;
            byte[] h = new byte[16];
            raf.seek(0);
            raf.readFully(h, 0, 8);
            if (!type(h, 4).equals("ftyp")) return false; // not an MP4
            // Walk the top-level boxes to find moov.
            long p = 0, moovStart = -1, moovEnd = -1;
            int guard = 0;
            while (p + 8 <= total && guard++ < 1000) {
                raf.seek(p);
                raf.readFully(h, 0, 8);
                long size = u32(h, 0);
                String t = type(h, 4);
                if (size == 1) {
                    if (p + 16 > total) return false;
                    raf.readFully(h, 8, 8);
                    size = ByteBuffer.wrap(h, 8, 8).getLong();
                } else if (size == 0) size = total - p;
                if (size < 8 || p + size > total) return false; // broken or still downloading
                if (t.equals("moof")) return false;              // fragmented MP4
                if (t.equals("moov")) {
                    if (moovStart >= 0) return false; // two moov boxes: leave it
                    moovStart = p; moovEnd = p + size;
                }
                p += size;
            }
            if (p != total) return false; // the whole file must be there (download finished)
            if (moovStart < 0 || moovEnd - moovStart > MAX_MOOV) return false;
            byte[] moov = new byte[(int) (moovEnd - moovStart)];
            raf.seek(moovStart);
            raf.readFully(moov);
            if (u32(moov, 0) == 1) return false; // 64-bit moov header, leave it
            if (indexOf(moov, MARK) >= 0) return false; // already cut
            byte[] out = trimMoov(moov);
            if (out == null) return false;
            // Chunk offsets point at the video data, which does not move, so they stay valid.
            if (moovEnd == total) {
                // moov is last: replace it.
                raf.setLength(moovStart);
                raf.seek(moovStart);
                raf.write(out);
            } else {
                // moov is in front: write the new one at the end, then turn the old one into empty space.
                raf.seek(total);
                raf.write(out);
                raf.getFD().sync();
                raf.seek(moovStart + 4);
                raf.write("free".getBytes(StandardCharsets.US_ASCII));
            }
            raf.getFD().sync();
            return true;
        }
    }

    // ---------- moov rewrite (same logic as the CINEDOR worker) ----------

    private static final class Box {
        final String type; final int start, hdr, end;
        Box(String type, int start, int hdr, int end) { this.type = type; this.start = start; this.hdr = hdr; this.end = end; }
    }

    private static List<Box> boxes(byte[] b, int from, int to) {
        List<Box> out = new ArrayList<>();
        int p = from;
        while (p + 8 <= to) {
            long size = u32(b, p);
            int hdr = 8;
            if (size == 1) {
                if (p + 16 > to) return null;
                size = ByteBuffer.wrap(b, p + 8, 8).getLong();
                hdr = 16;
            } else if (size == 0) size = to - p;
            if (size < hdr || p + size > to) return null;
            out.add(new Box(type(b, p + 4), p, hdr, (int) (p + size)));
            p += (int) size;
        }
        return p == to ? out : null;
    }

    private static Box find(List<Box> list, String t) {
        if (list == null) return null;
        for (Box x : list) if (x.type.equals(t)) return x;
        return null;
    }

    private static byte[] trimMoov(byte[] moov) {
        List<Box> top = boxes(moov, 8, moov.length);
        if (top == null || find(top, "mvex") != null) return null; // fragmented
        Box mvhdB = find(top, "mvhd");
        if (mvhdB == null) return null;
        byte[] mv = slice(moov, mvhdB.start, mvhdB.end);
        boolean mv1 = mv[8] == 1;
        long movieTs = u32(mv, mv1 ? 28 : 20);
        if (movieTs == 0) return null;
        double trimMovie = TRIM_SEC * movieTs;
        int durOff = mv1 ? 32 : 24;
        long movieDur = getT(mv, durOff, mv1);
        if (movieDur != 0 && movieDur <= trimMovie * 2) return null; // too short
        setT(mv, durOff, mv1, Math.round(movieDur - trimMovie));

        List<byte[]> parts = new ArrayList<>();
        int traks = 0;
        for (Box b : top) {
            if (b.type.equals("mvhd")) { parts.add(mv); continue; }
            if (!b.type.equals("trak")) { parts.add(slice(moov, b.start, b.end)); continue; }
            List<Box> kids = boxes(moov, b.start + b.hdr, b.end);
            Box tkhdB = find(kids, "tkhd"), mdiaB = find(kids, "mdia");
            if (tkhdB == null || mdiaB == null) return null;
            Box mdhdB = find(boxes(moov, mdiaB.start + mdiaB.hdr, mdiaB.end), "mdhd");
            if (mdhdB == null) return null;
            boolean md1 = moov[mdhdB.start + 8] == 1;
            long mediaTs = u32(moov, mdhdB.start + (md1 ? 28 : 20));
            if (mediaTs == 0) return null;
            // Start offset already in the file (for example audio priming).
            long baseMedia = 0;
            Box edtsB = find(kids, "edts");
            if (edtsB != null) {
                Box elst = find(boxes(moov, edtsB.start + edtsB.hdr, edtsB.end), "elst");
                if (elst != null) {
                    boolean e1 = moov[elst.start + 8] == 1;
                    long n = u32(moov, elst.start + 12);
                    int sz = e1 ? 20 : 12;
                    for (int i = 0; i < n; i++) {
                        int o = elst.start + 16 + i * sz;
                        if (o + sz > elst.end) break;
                        long mt = e1 ? ByteBuffer.wrap(moov, o + 8, 8).getLong() : ByteBuffer.wrap(moov, o + 4, 4).getInt();
                        if (mt >= 0) { baseMedia = mt; break; }
                    }
                }
            }
            byte[] tk = slice(moov, tkhdB.start, tkhdB.end);
            boolean tk1 = tk[8] == 1;
            int tdOff = tk1 ? 36 : 28;
            long newDur = Math.max(0, Math.round(getT(tk, tdOff, tk1) - trimMovie));
            setT(tk, tdOff, tk1, newDur);
            // New edit list: one entry that starts 3.5 s into the media.
            ByteBuffer el = ByteBuffer.allocate(28);
            el.put((byte) 1).put(new byte[3]);  // version 1, flags
            el.putInt(1);                       // one entry
            el.putLong(newDur);                 // how long to play (movie timescale)
            el.putLong(baseMedia + Math.round(TRIM_SEC * mediaTs)); // where to start (media timescale)
            el.putShort((short) 1).putShort((short) 0); // normal speed
            byte[] edts = box("edts", box("elst", el.array()));

            List<byte[]> tparts = new ArrayList<>();
            tparts.add(tk);
            tparts.add(edts);
            for (Box k : kids) {
                if (k.type.equals("tkhd") || k.type.equals("edts")) continue;
                tparts.add(slice(moov, k.start, k.end));
            }
            parts.add(box("trak", join(tparts)));
            traks++;
        }
        if (traks == 0) return null;
        parts.add(markBox());
        return box("moov", join(parts));
    }

    // ---------- small helpers ----------

    private static byte[] markBox() {
        byte[] b = new byte[8 + MARK.length];
        ByteBuffer.wrap(b).putInt(b.length).put("free".getBytes(StandardCharsets.US_ASCII)).put(MARK);
        return b;
    }

    private static byte[] box(String t, byte[] payload) {
        ByteBuffer b = ByteBuffer.allocate(8 + payload.length);
        b.putInt(8 + payload.length).put(t.getBytes(StandardCharsets.US_ASCII)).put(payload);
        return b.array();
    }

    private static byte[] join(List<byte[]> parts) {
        int n = 0;
        for (byte[] x : parts) n += x.length;
        ByteBuffer b = ByteBuffer.allocate(n);
        for (byte[] x : parts) b.put(x);
        return b.array();
    }

    private static byte[] slice(byte[] b, int from, int to) {
        byte[] out = new byte[to - from];
        System.arraycopy(b, from, out, 0, out.length);
        return out;
    }

    private static long u32(byte[] b, int off) {
        return ((b[off] & 0xffL) << 24) | ((b[off + 1] & 0xffL) << 16) | ((b[off + 2] & 0xffL) << 8) | (b[off + 3] & 0xffL);
    }

    private static String type(byte[] b, int off) {
        return new String(b, off, 4, StandardCharsets.ISO_8859_1);
    }

    private static long getT(byte[] b, int off, boolean v1) {
        return v1 ? ByteBuffer.wrap(b, off, 8).getLong() : u32(b, off);
    }

    private static void setT(byte[] b, int off, boolean v1, long val) {
        val = Math.max(0, val);
        if (v1) ByteBuffer.wrap(b, off, 8).putLong(val);
        else ByteBuffer.wrap(b, off, 4).putInt((int) Math.min(val, 0xffffffffL));
    }

    private static int indexOf(byte[] hay, byte[] needle) {
        outer:
        for (int i = 0; i + needle.length <= hay.length; i++) {
            for (int j = 0; j < needle.length; j++) if (hay[i + j] != needle[j]) continue outer;
            return i;
        }
        return -1;
    }
}
