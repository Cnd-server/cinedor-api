package com.cinedor.player;

import android.os.Handler;
import android.os.Looper;
import androidx.annotation.Nullable;
import androidx.media3.common.MediaItem;
import androidx.media3.common.Player;
import java.net.URLDecoder;
import java.util.Locale;
import java.util.regex.Pattern;

/**
 * Keeps the first 3.5 seconds silent for videos from MovieLinkBD (S2) and MovieNestBD (S4).
 * Java version of CinedorIntroMute.kt, for Media3 ExoPlayer.
 *
 * Use:
 *   CinedorIntroMute introMute = new CinedorIntroMute(player);
 *   introMute.setStream(src, url);   // every time you load a video
 *   player.setMediaItem(MediaItem.fromUri(url)); player.prepare(); player.play();
 *   // your own mute or volume button: introMute.setUserVolume(0f or 1f);
 *   // onDestroy: introMute.release(); player.release();
 */
public class CinedorIntroMute {
    private static final Pattern HOSTS = Pattern.compile("movielinkbd|movienestbd", Pattern.CASE_INSENSITIVE);
    private static final Pattern PROXIED = Pattern.compile("[?&]src=(s2|s4)(&|$)", Pattern.CASE_INSENSITIVE);

    private final Player player;
    private final long muteMs;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean active = false;   // this video needs the silent start
    private boolean forcing = false;  // the volume is 0 because of us, not the viewer
    private float userVolume = 1f;    // the volume the viewer chose

    private final Runnable tick = new Runnable() {
        @Override public void run() {
            apply();
            if (active && player.isPlaying()) handler.postDelayed(this, 100L);
        }
    };

    private final Player.Listener listener = new Player.Listener() {
        @Override public void onIsPlayingChanged(boolean isPlaying) {
            apply();
            handler.removeCallbacks(tick);
            if (isPlaying && active) handler.post(tick);
        }
        @Override public void onPositionDiscontinuity(Player.PositionInfo oldPosition, Player.PositionInfo newPosition, int reason) { apply(); }
        @Override public void onMediaItemTransition(@Nullable MediaItem mediaItem, int reason) { apply(); }
    };

    public CinedorIntroMute(Player player) { this(player, 3500L); }

    public CinedorIntroMute(Player player, long muteMs) {
        this.player = player;
        this.muteMs = muteMs;
        player.addListener(listener);
    }

    /** Call before playing each video, with the stream's src and url from the CINEDOR API. */
    public void setStream(@Nullable String src, @Nullable String url) {
        active = needsIntroMute(src, url);
        if (active) {
            if (!forcing) { userVolume = player.getVolume(); forcing = true; }
            player.setVolume(0f);
        } else if (forcing) {
            forcing = false;
            player.setVolume(userVolume);
        }
    }

    /** Use this instead of player.setVolume(x) for your own mute or volume button. */
    public void setUserVolume(float volume) {
        userVolume = Math.max(0f, Math.min(1f, volume));
        if (active && player.getCurrentPosition() < muteMs) { forcing = true; player.setVolume(0f); }
        else player.setVolume(userVolume);
    }

    private void apply() {
        if (!active) return;
        if (player.getCurrentPosition() < muteMs) {
            if (!forcing) { userVolume = player.getVolume(); forcing = true; }
            player.setVolume(0f);
        } else if (forcing) {
            forcing = false;
            player.setVolume(userVolume);
        }
    }

    public void release() {
        handler.removeCallbacksAndMessages(null);
        player.removeListener(listener);
    }

    /** True for S2 and S4, and for any link on their hosts (also inside a /stream link). */
    public static boolean needsIntroMute(@Nullable String src, @Nullable String url) {
        String s = src == null ? "" : src.trim().toLowerCase(Locale.ROOT);
        if (s.equals("s2") || s.equals("s4")) return true;
        String raw = url == null ? "" : url;
        String u;
        try { u = URLDecoder.decode(raw, "UTF-8"); } catch (Exception e) { u = raw; }
        return HOSTS.matcher(u).find() || PROXIED.matcher(raw).find();
    }
}
