# phpmv

**18+ only.** A PMV maker plugin for [playhound](https://github.com/whatmekota/playhound). It makes PMVs from the videos you already have scripts for: cut on the music's beats, played inside playhound, with your device following.

What other auto-PMV tools can't know, phpmv reads from your scripts: where the action is in every clip, and how fast it strokes. So every cut lands on a bar line, and every clip in it strokes at the song's tempo, its strokes bottoming out on the beat.

> **It works best with steady scripts.** phpmv picks clips by their strokes: a stretch of a clip that strokes at one tempo, back to back, is something it can line up with the music. Scripts that are chaotic, jittery or full of tiny moves (a lot of hand-scripted action, vibration-style wiggles, irregular rhythm) give it little to work with: those clips get used rarely, or land visibly off the beat. Cock Hero and PMV-style scripts, rhythmic scenes and anything scripted to a beat work great. Build your pool from those (a tag, a folder or a playlist), and check the line over the timeline that sums up the plan ("100% on the beat · speed ±2% · …"): if much less than 90% is on the beat, the pool needs more steady clips.

## Install

- **From the store**: **Settings → Plugins → Discover → PMV maker**.
- **By hand**: download `phpmv-<version>.zip` from [Releases](https://github.com/whatmekota/phpmv/releases) and drop it on **Settings → Plugins**.

Needs playhound **2.2.8** or newer (plugin API 7). Making a PMV from **your clips** needs playhound **2.3.2** (plugin API 9); on an older one the Clips step says so and works as before.

It asks for four permissions:

- **Read your library**: the clips, their scripts and thumbnails, and their pictures for its own player; and the clips and clip lists you saved in playhound.
- **Follow a video playing in another app**: playhound plays the device script to phpmv's clock, with your latency, offsets, intensity, edges and panic.
- **Play videos**: for a cut's **Source** button, which plays that clip's video in playhound's player.
- **Show its own page**: where it all happens. Open it from the left nav (**PMV**) or the command palette (**Make a PMV**).

## Your first PMV in a minute

1. **Open PMV** from the left nav and stay on **Make**.
2. **Song**: pick an audio file (or a video to take the sound from). playhound finds its beats: a few seconds a minute of music the first time, instant after. Check the tempo it shows. If your device should stroke faster or slower than the beat, change **Strokes per beat** (½ · 1 · 2).
3. **Clips**: choose which scripted videos may appear, by tags, a playlist, a folder or stars, landscape or portrait. It shows how many match. **30 or more steady clips** make a good PMV; fewer still work, with more repeats. Or pick **Your clips**: only the stretches you saved in playhound (see [From your clips](#from-your-clips)).
4. **Style**: leave the pace at **Normal** for a start. **Your device follows** the music's script by default.
5. **Make PMV**, then **Play**.

Then make it yours:

- Not keen on a clip? Click its cut on the timeline → **Another clip**. Like one? **Lock** it.
- **Reshuffle** (R) picks other clips for everything that isn't locked.
- Try another **Pace**: Calm, Frantic, or **Every kick in the drops** for hard music.
- **Transitions** add a flash, a zoom through, a whip pan, a glitch, a light leak and more as a cut lands; **Smooth** and **Glitch** are new presets.
- **Camera moves** slowly zoom and pan over long shots, so a held shot doesn't sit still.
- **Frame: Portrait 9:16** makes a PMV that stands up, for a phone.
- **Save project** to play it again later; **Save funscript** to keep the device script.
- **Export video** makes it into a video file with its funscript beside it, so it plays like any scripted video, in playhound or any other player. In the desktop app it's drawn frame by frame, several times faster than real time.

**Esc** is playhound's panic, as everywhere: it stops the device and pauses the PMV.

## Re-video an existing PMV

Have a scripted PMV whose music and script you love, but you've seen the video a hundred times? Switch to **Re-video** and pick it from your library. phpmv keeps its sound and its script, and replaces the picture with your clips: cut on its beats, each clip matched to the script's speed at that moment. Your device plays the PMV's own script, as it always did. **Skip strokes shorter than** stops small flicks in its script from counting as beats.

## From your clips

playhound 2.3.2 keeps **clips**: loop a stretch of a video with A and B and **Save as clip** (Shift + A), and gather clips into clip lists in its Clips view. phpmv can make a PMV from just those stretches.

In the Clips step, switch to **Your clips** and pick **All clips** or one clip list. Each clip lends only its own stretch: the strokes are read inside it, a piece is cut from it and never runs past its end, and **Another clip**, Reshuffle, your likes and bans all stay inside your clips. Two clips of one video count as two shots for variety, so a long video you saved ten clips of doesn't crowd out the others. A clip whose video isn't in the library, has no script or won't play is left out, and the step says how many. **Use every clip** gives each of your clips at least one cut, as long as the song has room for them all.

Short clips are fine. With clips shorter than the cuts would be, phpmv keeps the cuts short enough for most of them (and the flash cuts' runs too), and with few clips each comes back now and then, the bit shown longest ago first. The step tells you how much video your clips add up to and warns when that's thin for the song ("Your clips add up to 1:14 for a 2:58 song: each bit will be shown about 2 times").

A project made from your clips is saved with which list it was, and opens again with it. Re-video can use your clips too: pick them in its Clips step the same way.

## Steer it

You never have to edit cuts by hand. These steer the plan instead, and each plans again at once (locked cuts stay); Reshuffle keeps all of it, the way it keeps locks, and Ctrl + Z undoes it.

- **Cuts** (under the pace cards): fewer, longer cuts or more, shorter ones than the pace sets, everywhere. A step halves or doubles them.
- **Advanced: by part of the song**: for the **drops**, **builds**, **breakdowns** and **the rest**, how the cuts go there (**As set**, **Busier**, **Calmer**, **Hold**: as long as a cut goes, no flash cuts) and **Only clips tagged** some tags there. **Keep these for the drops** (or wherever) keeps those clips out of everywhere else. A part where nothing fits the tags takes any clip.
- **Paint a stretch**: drag along the strip at the foot of the timeline, then pick how that stretch cuts or which clips it takes. It shows as a pill on the strip; click it to change it, **Reshuffle here** or **Clear** it. A painted stretch wins over its part's settings.
- **Pin** (on a picked cut): this piece opens every drop (or build, or breakdown), in every plan. Click Pin again to unpin it; pinned pieces are listed under Advanced: by part of the song. In a pool of your clips, a pin stays inside your clips.
- **Reshuffle this part** (on a picked cut): other clips for just the drop, build, breakdown or painted stretch it's in; the rest stays as it is.

Painted stretches and pins are saved with the project, like captions; a new song starts without them.

## Good to know

- **Fast songs and your speed ceiling.** A 185 bpm song at one stroke a beat is 185 strokes a minute. If that's above your speed ceiling (150 by default), the song card says so and your device strokes at the fastest rate that fits. Raise the ceiling in playhound's Device settings, or pick ½ under **Strokes per beat**.
- **A song heard at half or double speed?** **Beat detection** (Half · As found · Double) on the song card fixes it.
- **Your device can follow the clips instead.** Under Style, **Your device follows → The clips** stitches the clips' own scripts together, so the device does what the picture does. This is where steady scripts matter most.
- **Portrait clips** can be shown 2 or 3 side by side (**Advanced: cut rules → Split screen**). In a portrait frame it's the other way round: landscape clips stacked 2 or 3 high.
- **A PMV for a phone.** **Frame: Portrait 9:16** (Style) stands the picture up, on the page and in an export (720 × 1280 or 1080 × 1920). Portrait clips fill it; landscape ones are stacked 2 or 3 high where Split screen is on (three 16:9 clips fill a 9:16 frame almost exactly), else cropped to the middle. The funscript is the same either way.
- **Everything is tweakable** under the **Advanced** sections: cut lengths, where cuts land, flash cuts, which clips come back, speed ramps, effects. Changing any makes the preset Custom.
- **Hear the clips too.** **Clip sound** (under Style, or the clip slider beside the music volume) plays the clip on screen's own sound (moans and all) under the music, up to 200%. It's off by default. A clip with music of its own: pick its cut and press **M** to mute it, wherever it plays. **Even out the clips' sound** brings quiet clips up and loud ones down to one level.
- **A video file to keep.** **Export video** turns the PMV into an ordinary MP4 with its funscript, so playhound's overlays (the hypno overlay, the beat bar and the rest) work on it, and any other player plays it too. In the desktop app a 4-minute PMV takes well under a minute. See [Export a video](#export-a-video).
- **Achievements** of its own, in playhound's **Stats → Achievements**: your first PMV, 10 and 25 PMVs each to a different song, a Re-video, a PMV played to the end with your device following, and a saved project. Projects saved before 0.7.0 count.

## All of it, in detail

### Make

Three steps down the side, then **Make PMV** at the foot (it says what's missing until it can go):

1. **Song**: an audio file, or a video to take the sound from. playhound finds its beats (a few seconds a minute of music, kept after); the step shows its length, tempo, breakdowns and drops, with an energy strip. **Strokes per beat** (½ · 1 · 2) sets how fast your device strokes to it, one a beat by default, within your speed ceiling; **Beat detection** (half, as found, double) is for a song whose beats were heard an octave off.
2. **Clips**: which scripted videos may appear. Tags as chips (any or all), a playlist, a folder, starred only, landscape or portrait. It shows how many match, a few of them, and warns when that's few for the song. **Use every video** gives each of them at least one cut, as long as the song has room for them all: one that fits the music badly still gets its best piece, one with no steady action its liveliest bit, and with more videos than cuts it says which didn't fit.
3. **Style**: the pace, what your device follows, the frame (landscape or portrait), camera moves, the transitions, and **Clip sound**.

Then **Play**. Your device plays playhound's own script for the music (or the clips' own scripts, see below). Under the picture, as in playhound's player: the position, play with the cut before and after, the music's volume, and the clips' own sound beside it; they stay as you left them.

### Re-video

Pick a scripted PMV from your library. phpmv keeps its sound and its script, and replaces the picture with your clips: cut on its beats (from its soundtrack when they are clear, else read off its script), each clip matched to the script's speed at that moment. Your device plays the PMV's own script, as it always did.

### The cuts

- The timeline shows the cuts over the song's energy, breakdowns shaded and drops marked. A row of marks says why each cut is there (a drop, a bar line, a beat, a held shot), with a dot when it lands on one of your device's stroke bottoms; a clip wide enough shows its strokes a minute. Hover a cut for its clip, why it's there, its stroke rate against the music's and how well it's on the beat. Beside the caption buttons, the plan at a glance: how much of it is on the beat, the mean speed change, videos used, repeats.
- **Click** a cut to inspect it: which clip, where, how long, how well it's on the beat, at what speed. Its controls, grouped: **Lock** it to keep it, **Another clip** to swap just that one, **Play from here** (or click its picture); **More like this** and **Never this bit**; its clip's own sound (a mute and a volume); a **Caption**, and **Source** to watch that clip's video in playhound's player. Double-click a cut plays from it too.
- **A clip's own sound**: muted, turned down or up (to 200%), for that clip wherever it plays, in this PMV and every other (kept by the video's fingerprint, like the likes). Pick its cut and press **M**, or **[** and **]** for quieter and louder, or use the slider by the cut. The timeline marks a muted, turned-down or turned-up clip; **Advanced → Your likes, bans and clip sound** lists them to put back. It goes into an exported video too.
- **Keys** (with the page focused, not while typing): Space play/pause, R reshuffle, L lock, ← → the cut before or after, U more like this, D never this bit, M mute the picked cut's clip (the music with none picked), [ ] that clip quieter or louder, Shift+M mute the music, ↑ ↓ the music's volume, ? lists them.
- **Zoom**: Ctrl + wheel (or a trackpad's pinch) about the pointer, two fingers on a touch screen, or the buttons at the end of the row above the timeline; **Fit** shows the whole song. Drag the timeline (or swipe it, or Shift + wheel) to move along. **Follow** (on by default) keeps the playhead in view while it plays, turning the page as it nears the edge; moving the view yourself pauses it for a moment. Zoomed in, the timeline shows more: finer ticks, bar lines and beats over the cuts, a dot where your device's stroke bottoms out and a tick where each clip's does (on the beat, they line up), each cut's clip, where in it and at what speed, and captions as wide as there's room for. Only the part in view is drawn, so a long song stays smooth.
- **Reshuffle** picks other clips for the same cuts (a new seed); locked cuts stay. **Reshuffle this part** does it for one part only (see [Steer it](#steer-it)).
- **Pace**: Calm (2–4 bars a cut), Normal (1–4, by loudness, the default), Frantic (half a bar to 2), **Every kick in the drops** (flash cuts in intense steady parts, long cuts and held shots in breakdowns), **Every beat** or **Every 2 beats** (wherever the beat is steady).
- **Cut rules** (Advanced, under Pace, in groups) set every part of that by hand: lengths when calm, in between and intense, where those start, shortest and longest cut, bar lines or any beat, landing on the stroke, the drop, breaks, flash cuts (on beats or stroke bottoms), speed nudge (±15% by default), half and double time, how soon a video comes back, fresh pieces against repeats. Changing any makes the pace Custom.
- **Flash cuts**: a few clips play at once and take turns on top every beat or two, each lined up so its strokes bottom out on the beat; a clip changes only while it's hidden. Where your device strokes slower than that, the change comes on every stroke bottom, never mid-stroke. The timeline shows a row per clip.
- **Transitions**: an effect as a cut lands, on every cut, bar lines, the drop or by chance. Presets: **Subtle** (a small zoom on bar lines), **Smooth** (crossfades, luma wipes, zooms through, light leaks and dips, with a soft bounce on the beat), **Club** (flash, zoom or RGB split on bar lines), **Glitch** (glitches, RGB splits, whip pans and zooms, with a colour pulse on the beat) and **Hard**. **Advanced: effects** has each one, with its Strength and its Length in ms (50 to 800):
  - **Flash**, a bright flash as the cut lands; **Strobe**, two quick ones (flash cuts only).
  - **Zoom punch**: the new shot punches in and settles, with a zoom blur as it moves.
  - **Zoom through**: zooms into the old shot and out of the new one, fastest right on the cut.
  - **Shake**: a camera shake, motion blurred, zoomed in just enough that the frame's edges never show.
  - **RGB split**: the picture's colours split apart and come back together (the whole picture, not only its edges).
  - **Glitch**: slices of the picture jump sideways with their colours split, changing every 45 ms, like a broken signal.
  - **Whip pan**: the old shot flies out and the new one in after it, as one motion-blurred strip; the cut is the middle of the swish.
  - **Crossfade**, and **Luma wipe**: the new shot sweeps in through the old one's dark parts first.
  - **Dip to black**: a quick fade to black and back, black right on the beat.
  - **Light leak**: a warm glow of light (amber, rose or gold) washes over the cut.
  - On every beat, not only on cuts: **Beat bounce** (the picture bounces a little) and **RGB pulse on the beat**, both harder on the louder, punchier beats.

  Effects that straddle the cut (whip pan, zoom through, dip, light leak) start a moment before it, so the cut itself is their peak and still lands on the beat. No effect runs longer than the cuts around it leave room for: a crossfade on a flash cut is short. **Mix** plays one effect per cut, picked for the music there (soft ones in calm parts, hard ones on the loud parts and drops), now and then with a second that goes with it (a flash with a zoom through, a leak with a crossfade; never two that change the cut itself). Off, all the ones on play together. The page and an exported video draw them the same way, with WebGL (without it, more plainly: no blurs, splits or glitches). Flashes are held to 3 a second (a strobe counts twice, a light leak or a glitch once); **Reduce flashing** leaves out flashes, strobes, shakes, glitches and light leaks, as does your system asking for less motion (Windows: Settings, Accessibility, Visual effects, Animation effects), which then also leaves out the beat bounce and the camera moves; the page says so.
- **Camera moves** (Style): a slow zoom or pan over a long shot (2.2 s or more: held shots and the long cuts of breakdowns), Ken Burns style. A long cut moves in two-bar phrases, each going on from where the last left the camera (in, out, across, up or down, never the same twice running), slowing towards the bar lines between them; the same piece of a clip always moves the same way. **How far they move** sets how far in (up to about 18%) and across. It zooms into the picture, so it works the same with Fill the frame on or off, in each panel of a split screen, in a portrait frame and in an export.
- **Frame** (Style): **Landscape 16:9** or **Portrait 9:16**. The player shows the portrait frame standing in the middle, as the export will be. Portrait clips fill it. Landscape clips are stacked 2 or 3 high where **Split screen** is on (three 16:9 clips stacked fill 1080 × 1920 almost exactly, each 1080 × 640), else cropped to the middle of the picture (with camera moves, the pan may look a little either side). Changing the frame plans again when Split screen is on, since which clips go side by side or stacked depends on it.
- **Skip strokes shorter than** (Re-video): a stroke travelling less than this share of the range isn't a beat.
- **Your device**: the music's script (Make) or the PMV's own (Re-video); or **Follows the clips**, the clips' own scripts stitched together, so the device does what the picture does.
- **Variation and depth** (Make, your device on the music), as playhound's own music motion has them: **Variation** now and then puts two quick strokes in the time of one, the way a fill does, and makes some strokes shorter; never past your speed ceiling, and the cuts stay where they are. **Depth** is as playhound's Motion settings have it, or **Set here**: the shallowest and deepest, whether depth follows the music, and whether strokes start at the centre or the bottom.
- **Fill the frame** crops the clips to the picture; off, they show whole (a portrait clip in a portrait frame always fills it).
- **Clip sound** (Style): the clip on screen plays its own sound under the music, at this volume (off by default), up to 200%: past 100% the clips are turned up, with a limiter so a loud one bends instead of crackling. Only the clip you see is heard: the ones waiting out of sight, parked before their cut or fading out are silent, and a split screen's panels share the level. It follows the volume and mute beside the position, is saved with the project, and goes into an exported video.
- **Even out the clips' sound** (Style, under Clip sound): clips come at very different volumes, so some are hard to hear even at full. With this on, phpmv measures each clip over the bits of it the PMV uses (playing them unheard at 4×, so a few seconds a clip the first time; kept after, so a reshuffle measures only new pieces) and brings each towards one level: a quiet clip up, at most 4× (+12 dB), a loud one down. A clip that's near silence stays as it is, so hiss isn't blown up. A clip's own volume still applies on top, and the picked cut's bar says what evening out gave it (**100% · +6 dB**). Saved with the project; an export waits for the measuring to finish, so the file has every clip evened.

- **Captions**: double-click the caption row of the timeline to add one on the nearest beat, or **+ Caption**, **Captions on every drop**, or Caption on a cut. Pick a caption to change its words, look, place, length and entrance; one left without words goes. Delete it with its button, the Delete key or a right-click; **Remove all captions** clears them. **Ctrl+Z** undoes caption and cut changes.
- **More like this** (U) and **Never this bit** (D) on a cut teach phpmv your taste for later plans: liked videos and pieces come up more, banned pieces never again. They're kept across projects (by the video's fingerprint, so renaming doesn't lose them) and listed under Advanced.

Under **Advanced: cut rules** there's also how much a clip's own intensity should follow the music's, **match cuts** (the next clip's stroke picking up where the last left off), **speed ramps** (half speed into each drop, a little faster through the build-up), and **split screen** for clips of the other shape: portrait clips 2 or 3 side by side in a landscape frame, landscape clips stacked 2 or 3 high in a portrait one (each fitted to the strokes like any cut; a panel whose clip can't be brought onto the beat is left out and the others share the frame).

**Projects** (in the header) keep a PMV with what made it, to play again (a Make project asks for its song file again): save, save as new, open, rename, delete; a dot marks unsaved changes. **Save project** and **Save funscript** (the device script) are under Make PMV once there's a PMV.

Double-click the picture (or the button) for full screen, controls included. **Esc** is playhound's panic, as everywhere: it stops the device and pauses the PMV, and leaves full screen.

### Export a video

**Export video…** (under Save project and Save funscript) makes the PMV into a video file, so it becomes an ordinary library video: playhound's overlays work on it, and any player that takes a funscript plays it.

1. Pick the size (**720p** or **1080p**; in a portrait frame **720 × 1280** or **1080 × 1920**) and the frame rate (**30** or **60 fps**). The card shows the format and about how big the file gets (1080p at 30 fps is about 60 MB a minute; 60 fps half as much again).
2. **Start export**. Where phpmv can read every clip itself (playhound's desktop app, MP4 clips), it draws the video **frame by frame, faster than real time**: nothing plays, each clip is decoded straight to the frame each moment needs, and the sound is mixed on its own. The card shows how fast it's going (**6.6× real time**) and about how long is left. Measured in playhound's desktop app: a 4:45 PMV at 1080p 30 fps in 42 s (6.8× real time; recorded in real time it took 4:46), 70 s at 720p 60 fps in 18 s; a split screen draws several clips at once, so it goes slower (95 s at 1080 × 1920, clips stacked three high, in 27 s). Otherwise it plays the PMV once, off the page, and records it **in real time**, as before, and the card says why (which clip it couldn't read, and what about it). You can hide the card or leave the page meanwhile (the button shows how far it is), but keep playhound open. **Cancel export** stops it; nothing is kept. Your device stays still, and the PMV doesn't play on the page until the export is done. **Record in real time instead** does it the old way, for a fast export that came out wrong.
3. When it's ready, **Save video**, then **Save funscript**, under the same name in the same folder. playhound (or any other player) then plays the two together as a scripted PMV.

Save the funscript from the export card, not from under Make PMV: a video recorded in real time where the app has no encoder of its own starts a fraction of a second before the song (the recorder has to be running first), and the export's funscript is moved by exactly that, measured as it records, so the two line up. A fast export starts with the song, so its funscript is the device script as it is.

**What's in it**: the cuts as the page shows them (flash cuts, split screens, speed ramps, Fill the frame, the frame's shape), every transition and camera move as the page draws them (with Reduce flashing as set), the captions with their look and entrance, the song (or the PMV's own sound in Re-video) and the clip sound at its setting. The funscript beside it is the script your device plays: the music's, the PMV's, or the clips' stitched together.

**What's left out**: none of the effects; the page and the export draw them with the same code. Captions use playhound's font. Recorded in real time, a clip that streams from a site that won't let it be recorded is left out (the shot before stays on, and the card names it), as is one that won't play at all. Only the stroke script (L0) is saved beside the video, as with Save funscript.

**When it's recorded in real time**: a clip that isn't an MP4 (MKV, WebM), whose picture this computer can't decode that way (HEVC without the graphics card decoding it), that streams as HLS or from a site that won't let it be read in pieces; a song (or a Re-video's PMV) whose sound can't be decoded that way; a browser without WebCodecs. One such clip is enough: the whole export goes in real time.

**The format**: MP4 (H.264 video, AAC sound) where playhound can make it, as the desktop app does. Elsewhere (an older browser) it falls back to WebM (VP9 or VP8, Opus), recorded in real time, which plays in playhound and most players, though some can't seek in it.

**If the computer can't keep up** while recording in real time, a clip may come in late at a cut and the shot before stays on a moment longer; the card says how much of that there was. 720p, or 30 fps, gives it more time. A fast export just takes longer: nothing comes in late.

## How it decides

**Where the cuts go.** On the song's downbeats. How long a cut lasts follows how hard the music goes there (its loudness within the track's own range, and its punch), looking a bar ahead: loud parts get 1-bar cuts, calm ones 2 or 4. A cut keeps to the phrase (a 2-bar cut starts on an even bar, a 4-bar one on a multiple of four, counted from where the music last started), and a stretch with no rhythm is one held shot. No cut is shorter than 0.35 s or longer than 9 s.

The song's sections, as playhound names them, say more than loudness does: a drop cuts at the intense length whatever its loudness, a breakdown at the calm one, and a build shortens as it goes (calm, in between, then the drop's length over its last quarter); the drops are where the drop sections start. Where playhound isn't sure of the bar lines, bars are counted in fours from where that stretch or section starts. **Follow the song's sections** turns the first part off.

Then the cuts are put right by what else is known. A cut lands right on every drop (where the beat comes back in after a breakdown): the nearest one moves there, or the cut it falls in is split. And every cut moves onto your device's nearest stroke bottom when one is within half a beat (the music's script in Make, the PMV's in Re-video), so the picture changes as the stroke lands; a cut with no bottom that near stays on its bar line. Flash cuts follow the stroke bottoms the same way, never faster than the beats would have them.

**Which clip.** Every cut has targets, the times its clip's strokes should bottom out: the device's strokes (the music's script, or the PMV's), or the beats when the device follows the clips. One clip stroke per target is best; half or double time is second best, double only when it wouldn't be a blur. For every steady stretch of every clip (its strokes back to back at about one tempo, from its own script, or from the strokes playhound keeps for every video), phpmv works out the speed that stretches its strokes onto the targets, holds it to the nudge range, starts the clip so a stroke bottoms out on the first target, and scores how far its strokes land from the rest. Deeper strokes suit louder music. The best few dozen stretches get a close look: within each, the cut starts where the clip's next strokes run nearest the wanted tempo (a clip drifts, and the stretch that needs the least nudge is the one to show). The best fit wins. Strokes that would land plainly off the beat (a fifth of a period or more) cost a lot extra, so nothing below brings such a clip in while one on the beat is to be had.

**Choppy scripts.** A PMV's script that strokes big on the kick with a small flick between reads as one beat per big stroke (a bottom clearly shallower than both neighbours is an off-beat). The bar count restarts only after a pause, or a short one where the tempo clearly changes.

**Flash cuts.** Each clip taking turns plays a run of a few bars, fitted over the whole run like any cut, so whichever is on top shows a stroke bottoming out on the beat. The runs change at staggered times and at tempo changes; a clip is shown again only after a moment hidden if it changed. Flash cuts happen only where the beat is steady, since one clip at one speed can't follow an uneven one.

**Taste.** Besides the beat, a clip piece is weighed for its own intensity (how fast and deep its strokes go, against the pool) against the music's at that cut (calm in breakdowns, hardest on the drops, rising through the build-up; by the song's sections when playhound names them), for how it joins the cut before (stroke at the same place, moving the same way, a similar colour), and for your likes and bans. Taste only chooses among pieces that land on the beat about as well as the best one, so the fit stays as tight.

**Speed ramps.** Into a drop the picture goes half speed for a beat or two: a clip stroking on every beat then strokes on every other one, still on the beat, and snaps back on the kick. Through the build-up the clips lean to the fast end of the speed nudge rather than being sped up by a ramp, so their strokes stay on the beat there too.

**Variety.** Never the same video twice in a row; a video shown in the last few cuts, or more than its share, costs a little more (never as much as a clear tempo misfit). A piece of a video already shown costs too: more the more of it was shown, the more recently and the more often. With enough clips no piece is shown twice; with a small pool the piece shown longest ago comes back, on the beat, rather than a fresh one that isn't (**Fresh pieces** moves that balance). Close calls are decided by the seed, which is what Reshuffle changes.

**The picture.** Three or four stacked players take turns (twice the panels for a split screen), out of sight: every frame the one on top (and, during a crossfade, a wipe or a whip pan, the one before or after) is drawn onto the player's canvas with WebGL, with its camera move and the transitions, by the same code an export draws with. Each follows its next cut all the time: where that cut's clip would be at this moment of the song. A player that has to change clip does it while hidden, parks just before its cut and starts moving underneath a moment early (0.7 s), so a cut is only a change of which one is on top: no black frames, and no seek at all between flash cuts. The music (the song's audio) is the clock, and waits on no video. A clip off its cut is pulled onto it: hard while it's still hidden, so it is there when it shows, gently once on screen, and sought if it's far off; a split screen's panels each the same way. A player that isn't on top isn't painted, so getting its next clip ready doesn't hold up the page's frames (playhound moves your device once a frame). Only the clips of the next few cuts are open at any time.

## Limits

- A fast export needs every clip to be an MP4 this computer decodes with WebCodecs (H.264 nearly always; HEVC, VP9 and AV1 where the graphics card does them), read in pieces; otherwise it records in real time, as long as the PMV, with playhound open. On Android the video goes out through the share sheet, which may not take a long one: 720p at 30 fps keeps the file smallest.
- Recorded in real time, an export draws what the page plays: a clip streamed from a site that won't let it be recorded is left out of it.
- Camera moves are gentle and go a different way for each piece of a clip, but they don't know where the action is: in a portrait frame, a landscape clip cropped to the middle may leave the action at its side.
- Clips that stream as HLS (from some library sources) are skipped, as are clips that won't play; a clip that can't be decoded is left out of later plans (**Try them again**, in the Clips step, forgets which), one that only failed to load is tried again next time.
- Picking a clip's piece needs its stroke script (L0); other axes aren't used for choosing. "Follows the clips" stitches the stroke axis only.
- A pool over 400 clips is sampled (differently for each seed).
- Your clips need playhound 2.3.2. A project made from your clips, opened on an older playhound, plays as saved; making it again there takes the library's videos.
- Painting and Hold steer where the cuts go; flash cuts still come only where the pace has them (and never in a held stretch).

## Developing

To run it from source:

```sh
npm install
npm run build        # dist/index.js and phpmv.zip
```

In playhound, **Settings → Plugins → Load from folder…** and pick this folder (it runs `dist/index.js` and reloads when you build again), or drop `phpmv.zip` on that page.

Tests and checks:

```sh
npm test             # the planning (strokes, cut placement, fitting, variety, script beats, stitching, your clips, steering), the timeline's zoom, the transitions, camera moves, portrait framing, the fast export's schedule, the clip sound and evening it out
npm run typecheck
npm run build        # dist/index.js and phpmv.zip
```

The planning is pure and tested: `src/strokes.ts` (strokes and steady runs in a script), `src/rules.ts` (the cut rules and presets), `src/cuts.ts` (where cuts go, onto the drops and the strokes, and the flash decks' runs), `src/lanes.ts` (which deck shows each cut), `src/fx.ts` (transitions), `src/facts.ts` (song facts, the plan at a glance, pool advice, keys), `src/taste.ts` (intensity, match cuts, likes and bans), `src/ramps.ts` (speed ramps), `src/captions.ts`, `src/tempo.ts` (strokes per beat, half or double beats, sections carried over), `src/targets.ts` and `src/fit.ts` (what a cut asks of a clip, and how well a piece fits), `src/planner.ts` (choosing, with variety), `src/scriptBeats.ts` (beats read off a PMV's script), `src/stitch.ts` (the device script from the clips), `src/clipPool.ts` (a pool of your clips: each video cut down to its clips' stretches, the longest cut for their lengths, the advice), `src/steer.ts` (the parts of the song, painted stretches, pins, busier and calmer, which clips where) and `src/zoom.ts` (the timeline's zoom: fitting, zooming about a point, ticks, following). `src/render.ts` (the export's format and sizes, what's on screen at a moment, framing, portrait panels, captions as drawn), `src/look.ts` (how each transition looks at a moment, its motion and zoom blur), `src/camera.ts` (camera moves), `src/scene.ts` (which shots are on screen at a moment, with the ones a transition needs, and the frame to draw), `src/offline.ts` (the fast export's schedule: frames, the cuts to get ready, the clip sound's stretches), `src/demux.ts` (an MP4's samples and codecs), `src/mix.ts` (which clip is heard, and how loud) and `src/loudness.ts` (a stretch's loudness, the gain that evens it out, the limiter's numbers) are pure and tested too. `src/meter.ts` measures a clip's stretch, `src/bus.ts` takes the clips' sound past 100% through WebAudio with a limiter, `src/compose.ts` draws the picture (WebGL, or 2D without it) for the page and the export, `src/player.ts` is the stacked player, `src/fast.ts` reads, decodes and mixes for the fast export, `src/exporter.ts` makes the video file (fast, or recording a player of its own), `src/app.ts` wires it all to playhound, `src/page.ts` is the page, with `src/tlZoom.ts` (the timeline's zoom, what's drawn for the part in view, painting), `src/steerUi.ts` (steering in the Style step), `src/clipsUi.ts` (your clips in the Clips step), `src/dom.ts` (their small DOM helpers) and `src/stylePlan.ts` (their look). `src/types.ts` is a copy of playhound's `src/plugins/types.ts`.

## License

MIT
