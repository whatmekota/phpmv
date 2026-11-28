# Changelog

## Unreleased (1.0.0)

For playhound 2.2.8 and newer (plugin API 7), as before; making a PMV from your clips needs playhound 2.3.2 (plugin API 9).

- **A PMV from your clips.** playhound 2.3.2 keeps clips (A–B, Save as clip) and clip lists; the Clips step now has **Your clips**: all of them, or one list. Each clip lends only its own stretch: its strokes are read inside it, a piece never runs past it, and Another clip, Reshuffle, likes and bans stay inside your clips. Two clips of one video are two shots for variety. Short clips work: the cuts are kept short enough for most of them, and with few clips each comes back, the bit shown longest ago first. The step says how much video your clips add up to and warns when that's thin for the song. Saved with the project; Re-video can use your clips too. On an older playhound the step says what a newer one adds. Checked in playhound's dev server: plans from a 7-clip list and from 13 clips, reshuffled, painted, with more cuts and a pin, 100 to 228 pieces each, none outside its clip.
- **Steer the plan without editing cuts.** **Cuts** (fewer to more, under the pace cards) halves or doubles the cut lengths everywhere. **Advanced: by part of the song** sets the drops, builds, breakdowns and the rest each **Busier**, **Calmer** or **Hold**, and **Only clips tagged** some tags there (and **Keep these** for that part only). **Paint a stretch** on the strip at the foot of the timeline for its own rule. **Pin** a cut's piece to open every drop, build or breakdown. **Reshuffle this part** gives one part other clips and leaves the rest. All of it plans again at once with locked cuts kept, holds through Reshuffle, undoes with Ctrl + Z, and is saved with the project.
- **Timeline zoom.** Ctrl + wheel or a trackpad's pinch about the pointer, two fingers on a touch screen, buttons to zoom in and out and **Fit** the whole song; drag (or swipe) to move along, and **Follow** keeps the playhead in view while it plays. Zoomed in, it shows finer ticks, bar lines and beats over the cuts, your device's stroke bottoms and each clip's (so you can see them line up), each cut's clip, where in it and its speed, and captions at full width. Zooming moves everything by one number and only the part in view is drawn, so long songs stay smooth.
- The plugin contract (`src/types.ts`) is playhound's API 9 copy.

## 0.9.0

For playhound 2.2.8 and newer (plugin API 7), as before.

- **Clip sound up to 200%.** The clip slider beside the music volume, **Clip sound** under Style, and a clip's own volume (the slider by the cut, **[** and **]**) now go to 200%, for clips too quiet to hear even at full. Past 100% the clips' sound goes through WebAudio (a media element's own volume stops at 100%), with a limiter on it, so a loud clip turned up bends instead of crackling; under 100% the page plays them as before. Exported videos mix them the same, through the same limiter. Measured: a clip at −18 LUFS exported at 200% came out at −12 LUFS with its peaks held under −1.8 dBFS. The timeline marks a clip turned up.
- **Even out the clips' sound**, a switch under Clip sound. phpmv measures each clip over the bits of it the PMV uses (a rough LUFS: K-weighted, gated, the clip played unheard at 4×, so about a second for every 4 s of clip, two clips at a time) and brings each towards one level: quiet clips up, at most 4× (+12 dB), loud ones down, at most 12 dB. A clip that's near silence stays as it is, so it doesn't turn into hiss. Measurements are kept, so a reshuffle or reopening a project measures only new pieces. Your own volume for a clip still applies on top; the picked cut's bar shows what evening out gave its clip. Saved with the project; an export waits for the measuring, so every clip in the file is evened. Measured in playhound: two clips 20 dB apart came out of an export 12 dB apart.
- Settings, projects and clip volumes saved before this version read as they were: Even out off, every volume where you left it.

## 0.8.0

For playhound 2.2.8 and newer (plugin API 7). Exporting needs playhound's desktop app or a browser that records video.

- **Smoother exported videos.** A 1080p 60 fps export stuttered now and then: frames came unevenly spaced on a screen faster than 60 Hz, with holes where the page stalled as a clip opened, a clip shown a frame twice and then skipping one several times a second, and the new clip frozen for a few frames at nearly every cut. Where the app can (playhound's desktop app), the video and sound are now encoded with WebCodecs into an MP4 of phpmv's own: every frame stamped with its moment of the song, evenly spaced whatever the screen, each drawn at that moment, and every clip kept decoding while it waits out of sight. Measured on 70 s at 1080p60: no holes (97 before), runs of held frames at cuts 7 (106 before), a flash within a frame of its beat (83 ms late before), and the song at the very start of the file, so the funscript goes beside it as it is. Elsewhere it records as before, with the frozen clips at cuts fixed too. A clip with its sound in the mix plays at its fitted speed without keeping its pitch, so it may sound a touch higher or lower.
- **A new look.** The page is drawn the way playhound's own views are: raised cards, a segmented control with the picked option raised in it, switches instead of tick boxes, thin sliders filled to their value, ghost icon buttons that light up when on. Under the picture is a dock like playhound's player: a thin seek line, the time either side of a round play button with the cut before and after, and the mix on the right (the music, and the clips' own sound). The picked cut's bar shows its facts as chips (cut, time, length, on the beat, strokes a minute, speed) and its controls in groups: lock, another clip, play from here; more like this, never this bit; its clip's sound; caption and source.
- **A clip's own sound.** Pick a cut and press **M** to mute its clip, for that clip wherever it plays, in every PMV (kept by the video's fingerprint, like the likes); **[** and **]** turn it down or up, and there's a slider by the cut. A clip with music of its own no longer has to be dropped. The timeline marks a muted or turned-down clip, and **Advanced → Your likes, bans and clip sound** lists them to put back. Exported videos mix them the same. **Shift+M** now mutes the music (M does with no cut picked), and the clips' own sound has its own slider beside the music's volume.
- **Variation and depth on the music** (Make, your device on the music), as in playhound's own music motion: **Variation** now and then puts two quick strokes in the time of one, the way a fill does, and makes some strokes shorter, never past your speed ceiling (the halves of a doubled stroke must fit under it), the same strokes every time a PMV plays; the cuts stay where they are. **Depth**: as playhound's Motion settings have it (as before), or **Set here** for this PMV: the shallowest and deepest, whether depth follows the music, and strokes from the centre or the bottom.
- **Transitions on bar lines** (Subtle, Club, or On which cuts: Bar lines) skipped cuts that had moved onto a stroke bottom more than 10 ms off the beat, which in Re-video and with your device following the clips was most of them. A cut counts as on a bar line when its nearest beat is a downbeat now. When your system asks for less motion (which leaves out flashes, strobes and shakes), the transitions say so.
- **Export video.** A PMV becomes a video file to keep: **Export video…** (under Save project and Save funscript) records it in real time at 720p or 1080p, 30 or 60 fps, as MP4 (H.264 and AAC; WebM where MP4 can't be recorded). It has the cuts, split screens, speed ramps, every transition and the captions, drawn as the page plays them, with the song and the clip sound. Save the video and then its funscript under the same name: the funscript is moved by the moment the video starts before the song, measured as it records, so the pair plays as a scripted PMV in playhound or any other player, and playhound's overlays work on it. The card shows the size it will be, the progress, and, when done, any clip that came in late or had to be left out. Measured in the desktop app: every frame in, the song where the script expects it to within a few ms, the picture within a frame of the beat.
- **Clip sound.** Under Style: the clip on screen plays its own sound under the music, at this volume, off by default. Only the clip you see is heard (the decks waiting out of sight, parked before their cut or fading out stay silent; a split screen's panels share it), under the volume and mute beside the position. Saved with the project and mixed into an exported video.

## 0.7.0

For playhound 2.2.8 and newer (plugin API 7).

- **Achievements**, 6 of them, in Stats → Achievements: your first PMV, 10 and 25 PMVs each to a different song (a Re-video counts its PMV), a Re-video, a PMV played to the end with your device following (most of it heard, seeks don't count), and a saved project. Projects saved before this version count as made and saved.
- What playhound 2.2.4 added (a song's sections, cuts on the music script's own strokes, a big pool loading faster) is now always there, so the Advanced hint about sections no longer mentions an older playhound.
- The plugin contract (`src/types.ts`) is playhound's API 7 copy. A song's bar confidence and sections are always there in it: beats read off a script carry none, as for a song too even to tell.

## 0.6.1

- **The effects say what each control is.** Under Advanced: effects, every effect had a slider and a number box with nothing on them: the slider is its strength, the box how long it lasts in ms, and moving one never changed the other, which read as broken. Each effect is now its name with **Strength** (the slider, its percentage shown as you drag) and **Length** (the box, ms) under it, dimmed while the effect is off; they sit side by side or one under the other as the panel allows. **Chance** (On which cuts: By chance) shows its percentage too.
- **The kinks in playhound's Motion graph while a PMV plays** (a short flat step and a steeper bit, mostly on the way up, just after a cut) were in the drawing, not in the motion: measured in playhound with the device on the music, on the clips and in Re-video, what the device is sent stays within 1.5% of its travel of the script at the song's true time, and no stroke turned more than 24 ms late. The graph drew each position at the frame it read it on, and the page still misses a frame or two as a new clip starts decoding, which is just after a cut, so just after a stroke bottom. playhound 2.2.4 draws each position at the time it was worked out; nothing changed in phpmv for it.
- **A clip that failed to load isn't written off.** Any clip whose video stopped with an error was remembered as one that won't play and left out of every later plan, also when the error said nothing about the clip: the page closing or reloading mid-play (which takes the clip's link with it), a drive that was asleep. Only a clip that can't be decoded, or isn't a format that plays here, is remembered now; the rest are skipped for that cut and tried again next time. **Try them again**, beside the count of clips left out (the Clips step), forgets the list; one that still won't play is left out again.
- **The page follows the library.** Videos added, removed or newly scripted while the PMV page is open show in the clip count and the list of PMVs to re-video, without leaving the page and coming back.

## 0.6.0

Uses what playhound 2.2.4 (plugin API 5) knows, where it's there; on 2.2.3 everything works as in 0.5.1. phpmv looks for each piece rather than asking for the newer playhound.

- **The song's sections.** playhound now names a song's intro, builds, drops, breakdowns and outro, and phpmv goes by them instead of guessing drops from loudness: a cut lands where each drop starts; a drop cuts short (and gets its flash cuts in Every kick) whatever its loudness, a breakdown long, and a build shortens as it goes, to the drop's length over its last quarter. The clips follow: the hardest through a drop (hardest of all as it lands), calm ones in a breakdown, rising through a build. Speed ramps lean through the whole build. The timeline shades the builds; drops and breakdowns are the sections'. *Follow the song's sections* (Advanced → How long a cut lasts), on by default; off, the cut lengths go by loudness alone. A song too even to have sections, a PMV cut on its script, or an older playhound: as before.
- **Bar lines it isn't sure of.** Where playhound says the downbeat isn't clear, phpmv no longer trusts the guessed bar lines there: bars are counted in fours from where that stretch, or the song's section, starts, and the timeline calls those cuts beats, not bar lines.
- **Cuts on the music script's own strokes.** In Make (device on the music), the stroke bottoms that cuts and flash cuts land on are the ones playhound made the script from, not read back off the script.
- **A big pool loads faster.** playhound keeps every video's strokes after the first time, so phpmv no longer reads and parses a script per clip to plan: only the clips actually picked have their scripts read, and only when your device follows the clips.
- Half and double beat detection carry the sections and bar confidence over to the new grid.

## 0.5.1

- **Split screen: every panel on the beat.** Each panel's clip was fitted to the strokes, but arrived late by however long its decoder took to get going (a different time for every file) and was pulled back far too gently (at most 5%, at half the drift), so a panel could sit a tenth of a stroke or more off for its whole cut, each by its own amount. A clip is now pulled onto its cut while still hidden (up to ±50% speed, with a longer lead-in, 0.7 s) and held there once shown (up to ±12%, closing in about a third of a second). Measured on real video: a clip's median distance from where its cut wants it went from 37 ms to 8 ms, and from 52 ms to 13 ms over the first 0.3 s of a cut; the same for one clip and for three side by side.
- **Split screen: no panel off the beat.** With few portrait clips, a panel could get a clip that can't be brought to the tempo. It now takes any video that fits (the cut before's included) rather than one that doesn't; a panel still off the beat is left out and the others share the frame.
- **The stutter a moment after a clip change.** playhound moves the device once per drawn frame, and the page's frames stalled for a few tens of ms (one to three in a row) just after each cut, when the deck that had gone under loaded its next clip and painted its first frame: the staircase in the motion graph. A deck that isn't on top is no longer painted at all, which took the stalled frames from 4–10 to 1–4 over 18 cuts in the same measurement (and the time lost in them to about a quarter). The clock itself was never the cause: it is the song's audio element, which waits on no video.
- **Device follows the clips: no flat spot at a cut.** The join between two clips' scripts replaced 90 ms either side of every cut with a straight line, also where both clips were at their bottom there, which cut the bottom off the stroke (held around mid-stroke for 180 ms). Where the two scripts agree at the cut they now simply meet, bottom to bottom; where they don't, the join is only as wide as the jump needs at full speed.

## 0.5.0

The planning:

- **Cuts land on the stroke.** Every cut moves onto your device's nearest stroke bottom when one is within half a beat, so the picture changes as the stroke lands and not a moment before or after. It matters most in Re-video cut on the soundtrack's beats, where the beat tracker and the scripter rarely agree to the frame. *Land on the stroke*, on by default (Advanced → Where a cut lands).
- **Flash cuts on stroke bottoms.** Where your device strokes slower than the flash cuts would go (every other beat, say), the clip now changes on every bottom and never on the way up; a device stroking faster doesn't make them any faster. *Change clip on: Stroke bottoms / Beats* (Advanced → Flash cuts), stroke bottoms by default.
- **A cut on every drop.** Where the beat comes back in after a breakdown, the nearest cut moves onto it (within a beat or so), or the cut it falls in is split there: before, the cut sat on whatever bar line the beat tracker counted, up to a bar off.
- **The best stretch of a clip.** A clip's tempo drifts; a cut now starts where its next strokes run nearest the song's tempo rather than at a handful of random strokes, and a long clip is judged by the stretch that suits, not by its median. Clips need less speed nudge and stay on the beat through the whole cut.
- **A small pool repeats well.** Showing a piece again used to be forbidden until nothing else was left, which brought in clips that were plainly off the beat. Now a repeat costs: more the more of the piece was shown, the more recently and the more often, so the piece shown longest ago comes back first, and a clip whose strokes can't land on the beat stays out while one that can is to be had. *Fresh pieces* (Advanced → Which clip, 50% by default) sets it, from "repeat freely" to "always fresh". Variety no longer outweighs a clear tempo misfit either.

The page:

- **The timeline says why.** A row of marks over the cuts, one for each as shown (flash cuts too): a drop, a bar line, a beat, a held shot, with a dot when the cut lands on a stroke bottom. A clip wide enough shows its strokes a minute (½ and ×2 for half and double time); an amber edge marks one only loosely on the beat. The tooltip and the inspector say why the cut is there, its strokes a minute against the music's bpm there, and whether the piece was shown before. **?** has the legend.
- **The plan at a glance** beside the caption buttons: how many clips are on the beat, the mean speed change, videos used, repeats, cuts landing on a stroke.
- **Keeping it** is the last step under Make PMV: Save project and Save funscript (no longer only in the transport, which hid it in a narrow window).
- **Advanced: cut rules** is grouped and folded: How long a cut lasts, Where a cut lands, Flash cuts, Which clip, Speed ramps, Split screen, Your likes and bans; each says what it's for, more of the choices have tooltips.
- **Small windows and phone width**: one column down to about 360 px with nothing cut off. The header, transport and caption buttons wrap; button rows with too many choices wrap instead of being clipped (Split screen was, in a narrow sidebar); the popovers fit the width; the foot is one compact bar.
- Projects from 0.4 open as before (their cuts have no marks until made again); a locked cut is kept where a cut still starts.

## 0.4.2

- **Strokes per beat** on the song card (Make, when your device follows the music): ½ · 1 · 2, with the strokes a minute each makes (e.g. 92 · 185 · 370). One stroke a beat by default, what a PMV is expected to do: before, a fast song (185 bpm) fell outside playhound's music band and the device stroked every other beat. The clips follow the device's strokes as before. Held under your speed ceiling: when the choice is over it, the card says so (raise it in Device settings) and strokes at the nearest rate that fits.
- **Beat detection**: Half · As found · Double, for a song whose beats were heard an octave off. The cuts, bars, the clips' strokes, the device's script, the timeline and the song's facts all follow the new grid (downbeats kept aligned; no beats added inside gaps). Also in Re-video when it cuts on the soundtrack's beats.
- Both are saved with the project, plan again keeping locked cuts where they still fit, and Ctrl+Z undoes them.

## 0.4.1

- **The page fits the window**: the picture takes what height the transport, the timeline and the inspector leave, and shrinks first (sized by width and height), so the inspector is never cut off; a very short window scrolls. Checked at 1810×920, 1500×800 and 1280×700.
- The **inspector is one compact row**: the clip and a line about the cut, cut short with the whole of it in a tooltip; its buttons go down to icons (with tooltips) when the page is narrower.
- **One way of counting cuts**: the sidebar and the inspector agree ("54 cuts", and "· 95 clip changes" when flash cuts add more).
- **Captions are easier to manage**: a single click on the caption row no longer adds one (double-click does, or + Caption, or Caption on a cut); a new caption opens with its words to type, and one left empty goes when you leave it; Delete (the button, the Delete key, or right-click on a caption: Edit / Delete); **Remove all captions** next to Captions on every drop.
- **Undo** (Ctrl+Z) for caption and cut changes: adding, changing and removing captions, lock, another clip, never this bit, reshuffle and make again.
- Keys keep working after a change redraws the timeline.

## 0.4.0

- **Clip intensity follows the music**: each clip piece's own intensity (how fast and deep its strokes go) is weighed against the music's: calm clips in breakdowns, the hardest on the drops, rising through the build-up. A thin line on the timeline shows each cut's. Strength under Advanced (50% by default).
- **Match cuts**: the next clip picks up where the last left off, its stroke at the same place and moving the same way, and a similar picture (average colour, from the thumbnails, for pools up to 150 clips). Strength under Advanced (50%).
- Both only choose among pieces that land on the beat as well as the best one (above 50% they may give up a little of that): the stroke fit stays as tight as before.
- **Speed ramps** (Off / Subtle / Strong; on in Every kick): the picture at half speed over the last beat (two when strong) into each drop, snapping back on the first kick; through the build-up the clips lean to the fast end of the speed nudge. Half speed keeps the strokes on the beat (every other one), and the fit accounts for the ramp.
- **Split screen** for portrait clips: 2 or 3 side by side to fill the frame (Auto when most of the pool is portrait), each its own clip lined up on the beat; optionally only where the music is intense. Transitions move the whole frame. Up to 8 decks.
- **More like this / Never this bit** on a cut (U / D): liked videos and pieces come up more in later plans, banned pieces never again (that cut is swapped at once). Kept across projects by the video's fingerprint; listed under Advanced to remove or clear.
- **Captions**: words on the beat, PMV style. A caption row on the timeline (click it to add one on the nearest beat), **+ Caption**, **Captions on every drop**, and Caption here on a cut. Each has its text, look (impact, outline, glow), place, length (a beat, a few, until the next cut) and entrance (pop, shake, flash; Reduce flashing makes flash a pop). Saved with the project.

## 0.3.0

- **A clearer page**: three steps down the side (1 Song or PMV, 2 Clips, 3 Style), each marked done, and **Make PMV** always at the foot, saying what's missing until it can go. Reshuffle and Play beside it.
- Until there's a PMV, the picture shows **what to do**, then the song's facts once its beats are found (length, bpm, how clear the beats are, breakdowns and drops), and the progress while it works.
- **Song**: its name, facts and an energy strip with the drops marked; Change and Remove. **Re-video**: a searchable list of your scripted videos with thumbnails, likely PMVs first.
- **Clips**: tags as chips with suggestions from your library, Any/All, filters side by side, the pool's count with a few thumbnails, and a warning when it's small for the song.
- **Style**: the paces as cards with a line each; your device and the transitions as buttons; cut rules and effects under Advanced, with Reset to the preset.
- **Timeline**: taller, the cuts over the song's energy, breakdowns shaded and drops marked; a tooltip for each cut (clip, length, how well it's on the beat); Ctrl + wheel zooms. The picked cut gets an **inspector**: lock, another clip, play from here, and **Source** (its video in playhound's player, from that moment).
- **Volume** and mute for the PMV's sound, remembered; in full screen too, which now keeps the controls.
- **Projects** in the header: save, save as new, open, rename, delete; a dot when the PMV has unsaved changes.
- **Keys**: Space play/pause, R reshuffle, L lock, ← → the cut before or after, M mute, ↑ ↓ (or + −) volume, ? lists them.
- Narrower windows: the steps go above the picture.
- Asks for one more permission, **Play videos**, for Source.

## 0.2.0

- **Every kick in the drops, long in breakdowns** (a new pace): in intense, steady parts a clip change on every beat, held shots and long cuts where the beat stops, straight back into flash cuts at the drop. Also **Every beat** and **Every 2 beats** (wherever the beat is steady; normal cuts where it's uneven).
- **Flash cuts** play a few clips at once (decks) that keep running, each lined up so its strokes land on the beat with the same nudge limits as any cut, and take turns on top: no seek at the cuts, a deck changes clip only while hidden. The timeline shows them as a row per deck.
- **Custom cut rules**: how long cuts last when calm, in between and intense; where calm ends and intense starts; shortest and longest cut; never shorter than (seconds); bar lines or any beat; cut on the drop; hold or keep cutting where there's no beat; flash cuts (where, how often, how many clips take turns, how often each changes clip); speed nudge, half and double time, how soon a video may come back. Changing any makes the pace Custom. Saved with projects.
- **Transitions** at the cuts: flash, zoom punch, shake, RGB split, whip blur, quick crossfade, strobe (flash cuts), each with a strength and a length; on every cut, bar lines, the drop or by chance; mixed or together; stronger when louder. Presets None, Subtle, Club, Hard. Flashes are held to 3 a second; **Reduce flashing** (on by itself with reduced motion) leaves out flashes, strobes and shakes.
- **Skip strokes shorter than** (Re-video): a stroke travelling less than this share of the range isn't a beat; it becomes part of the stroke around it.
- Choppy PMV scripts read better: a big stroke on the kick with a small flick between counts as one beat, not two; the bar count no longer restarts at every small tempo change (only after a pause, or a short one with a clear change of tempo, like a drop coming in).
- Where a PMV's script strokes unevenly (single and double strokes mixed), clips may follow the beat under it instead.
- Projects from 0.1.0 open as before.

## 0.1.0

- **Make**: a PMV from a song and a pool of your scripted clips (by tags, playlist, folder, stars, shape). Cuts on the song's bar lines, shorter where it's louder, on the drop, held through breaks; each cut gets a piece of a clip whose own script strokes at the tempo, nudged (±15% by default) so its strokes bottom out on the beat.
- **Re-video**: a PMV's sound and script with new pictures, cut on its beats (its soundtrack's, or read off its script), each clip matched to the script's speed.
- Your device plays the music's script, the PMV's own, or the clips' own stitched together, through playhound (it follows phpmv's clock with all your safety settings).
- Timeline of the cuts with thumbnails; lock a cut, swap one clip, reshuffle the rest, play from any cut.
- A player of three stacked videos taking turns, each cut's clip ready before it comes: no black frames between cuts.
- Projects to play again; save the device script as a funscript.
