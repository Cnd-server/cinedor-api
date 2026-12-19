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

---

# Downloads: cut the first 3.5 seconds for S2 and S4

`CinedorDownloadTrim.java` cuts the first 3.5 s from a finished MP4 download from
MovieLinkBD (S2) or MovieNestBD (S4). It works in Java and Kotlin apps, needs no
library, and takes under a second even for a 2 GB file (nothing is re-encoded).
Change its first line, `package com.cinedor.player`, to your app's package.

If the app downloads through the CINEDOR worker (the `/d/...` download page or a
`/stream?...&dl=1` link), the worker has already cut the file. That is fine: a file
that is already cut is marked inside, and this class leaves it alone, so nothing is
cut twice.

## Use (Kotlin)

Call it when the download has finished, on a background thread:

```kotlin
// src = "s2", "s4", ... and url = the link you downloaded
suspend fun afterDownload(file: File, src: String, url: String) = withContext(Dispatchers.IO) {
    if (CinedorDownloadTrim.needsTrim(src, url)) {
        val cut = CinedorDownloadTrim.trim(file)   // false = left as it was (MKV, etc.)
    }
}
```

With Android's `DownloadManager`, run it in your `ACTION_DOWNLOAD_COMPLETE`
receiver, with the file you saved the download to (start a coroutine or thread
there, not on the main thread).

## Use (Java)

```java
new Thread(() -> {
    try {
        if (CinedorDownloadTrim.needsTrim(src, url)) CinedorDownloadTrim.trim(file);
    } catch (IOException e) { /* the file stays as it was */ }
}).start();
```

## What it does

- Only plain MP4 files are cut. MKV, WebM, fragmented MP4, a download that has not
  finished, and broken files are left exactly as they are (`trim` returns false).
- The video and sound both start 3.5 s later. ExoPlayer, VLC, MX Player, the
  phone's gallery and Chrome all follow it. A very old player might still show
  the first 3.5 s.
- The file has to be one your app can write (its own folder, or a file it created).
