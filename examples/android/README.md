# ExoPlayer: silent first 3.5 seconds for S2 and S4

Videos from MovieLinkBD (S2) and MovieNestBD (S4) start with their own sound.
The CINEDOR web player keeps the first 3.5 seconds silent. These files do the
same in an Android app that plays links itself with Media3 ExoPlayer.

Pick one file: `CinedorIntroMute.kt` (Kotlin) or `CinedorIntroMute.java` (Java).
Change its first line, `package com.cinedor.player`, to your app's package.

## Use

```kotlin
val player = ExoPlayer.Builder(this).build()
val introMute = CinedorIntroMute(player)

// stream = one item of streamOptions from /u/resolve (or episode.streams from /u/episode)
fun play(src: String, url: String) {
    introMute.setStream(src, url)            // before every video
    player.setMediaItem(MediaItem.fromUri(url))
    player.prepare()
    player.play()
}

// Your own mute or volume button:
introMute.setUserVolume(0f)   // mute
introMute.setUserVolume(1f)   // sound on

override fun onDestroy() {
    introMute.release()
    player.release()
    super.onDestroy()
}
```

Java is the same: `new CinedorIntroMute(player)`, `introMute.setStream(src, url)`.

## What it does

- S2 and S4 videos, and any link on movielinkbd or movienestbd (also inside a
  CINEDOR `/stream` link), play with volume 0 until 3.5 s.
- Seeking back into the first 3.5 s makes it silent again.
- After 3.5 s the volume goes back to what the viewer chose.
- Other servers are not changed.

Needs Media3 (`androidx.media3:media3-exoplayer`) 1.0 or newer.
