package com.cinedor.player

import android.os.Handler
import android.os.Looper
import androidx.media3.common.MediaItem
import androidx.media3.common.Player
import java.net.URLDecoder

/**
 * Keeps the first 3.5 seconds silent for videos from MovieLinkBD (S2) and MovieNestBD (S4),
 * the same way the CINEDOR web player does. Works with Media3 ExoPlayer.
 *
 * Use:
 *   val introMute = CinedorIntroMute(player)
 *   introMute.setStream(stream.src, stream.url)   // every time you load a video
 *   player.setMediaItem(MediaItem.fromUri(stream.url)); player.prepare(); player.play()
 *   // your own mute or volume button: introMute.setUserVolume(0f or 1f)
 *   // onDestroy: introMute.release(); player.release()
 */
class CinedorIntroMute(private val player: Player, private val muteMs: Long = 3500L) {
    private val handler = Handler(Looper.getMainLooper())
    private var active = false     // this video needs the silent start
    private var forcing = false    // the volume is 0 because of us, not the viewer
    private var userVolume = 1f    // the volume the viewer chose

    private val tick = object : Runnable {
        override fun run() {
            apply()
            if (active && player.isPlaying) handler.postDelayed(this, 100L)
        }
    }

    private val listener = object : Player.Listener {
        override fun onIsPlayingChanged(isPlaying: Boolean) {
            apply()
            handler.removeCallbacks(tick)
            if (isPlaying && active) handler.post(tick)
        }
        override fun onPositionDiscontinuity(oldPosition: Player.PositionInfo, newPosition: Player.PositionInfo, reason: Int) = apply()
        override fun onMediaItemTransition(mediaItem: MediaItem?, reason: Int) = apply()
    }

    init { player.addListener(listener) }

    /** Call before playing each video, with the stream's src and url from the CINEDOR API. */
    fun setStream(src: String?, url: String?) {
        active = needsIntroMute(src, url)
        if (active) {
            if (!forcing) { userVolume = player.volume; forcing = true }
            player.volume = 0f
        } else if (forcing) {
            forcing = false
            player.volume = userVolume
        }
    }

    /** Use this instead of player.volume = x for your own mute or volume button. */
    fun setUserVolume(volume: Float) {
        userVolume = volume.coerceIn(0f, 1f)
        if (active && player.currentPosition < muteMs) { forcing = true; player.volume = 0f } else player.volume = userVolume
    }

    private fun apply() {
        if (!active) return
        if (player.currentPosition < muteMs) {
            if (!forcing) { userVolume = player.volume; forcing = true }
            player.volume = 0f
        } else if (forcing) {
            forcing = false
            player.volume = userVolume
        }
    }

    fun release() {
        handler.removeCallbacksAndMessages(null)
        player.removeListener(listener)
    }

    companion object {
        private val HOSTS = Regex("movielinkbd|movienestbd", RegexOption.IGNORE_CASE)
        private val PROXIED = Regex("[?&]src=(s2|s4)(&|$)", RegexOption.IGNORE_CASE)

        /** True for S2 and S4, and for any link on their hosts (also inside a /stream link). */
        @JvmStatic
        fun needsIntroMute(src: String?, url: String?): Boolean {
            val s = (src ?: "").trim().lowercase()
            if (s == "s2" || s == "s4") return true
            val raw = url ?: ""
            val u = try { URLDecoder.decode(raw, "UTF-8") } catch (e: Exception) { raw }
            return HOSTS.containsMatchIn(u) || PROXIED.containsMatchIn(raw)
        }
    }
}
