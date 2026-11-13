# phpmv

**18+ only.** A PMV maker plugin for [playhound](https://github.com/whatmekota/playhound): PMVs made from the videos you already have scripts for, cut on the music's beats, played inside playhound with your device following.

What other auto-PMV tools can't know, phpmv reads from your scripts: where the action is in every clip, and how fast it strokes. So every cut lands on a bar line, and every clip in it strokes at the song's tempo, with its strokes bottoming out on the beat.

Needs playhound **2.2.3** or newer (plugin API 4). Not published: load it from this folder or install the zip by hand.

## Load it

```sh
npm install
npm run build        # dist/index.js and phpmv.zip
```

In playhound: **Settings → Plugins → Load from folder…** and pick this folder (it runs `dist/index.js` and reloads when you build again), or drop `phpmv.zip` on that page. It asks for four permissions:

- **Read your library**: the clips, their scripts and thumbnails, and their pictures for its own player.
- **Follow a video playing in another app**: playhound plays the device script to phpmv's clock, with your latency, offsets, intensity, edges and panic.
- **Play videos**: for a cut's Source button, which plays that clip's video in playhound's player.
- **Show its own page**: where it all happens. It opens from the left nav (**PMV**) or the command palette (**Make a PMV**).

## Using it

### Make

Three steps down the side, then **Make PMV** at the foot (it says what's missing until it can go):

1. **Song**: an audio file, or a video to take the sound from. playhound finds its beats (a few seconds a minute of music, kept after); the step shows its length, tempo, breakdowns and drops, with an energy strip. **Strokes per beat** (½ · 1 · 2) sets how fast your device strokes to it, one a beat by default, within your speed ceiling; **Beat detection** (half, as found, double) is for a song whose beats were heard an octave off.
2. **Clips**: which scripted videos may appear. Tags as chips (any or all), a playlist, a folder, starred only, landscape or portrait. It shows how many match, a few of them, and warns when that's few for the song.
3. **Style**: the pace, what your device follows, the transitions.

Then **Play**. Your device plays playhound's own script for the music (or the clips' own scripts, see below). Volume and mute are beside the position, and stay as you left them.

### Re-video

Pick a scripted PMV from your library. phpmv keeps its sound and its script, and replaces the picture with your clips: cut on its beats (from its soundtrack when they are clear, else read off its script), each clip matched to the script's speed at that moment. Your device plays the PMV's own script, as it always did.

### The cuts

- The timeline shows the cuts over the song's energy, breakdowns shaded and drops marked; hover a cut for its clip and how well it's on the beat, Ctrl + wheel to zoom.
- **Click** a cut to inspect it: which clip, from where, at what speed, how its strokes line up. **Lock** it to keep it, **Another clip** to swap just that one, **Play from here**, or **Source** to watch that clip's video in playhound's player. Double-click plays from it too.
- **Keys** (with the page focused, not while typing): Space play/pause, R reshuffle, L lock, ← → the cut before or after, M mute, ↑ ↓ volume, ? lists them.
- **Reshuffle** picks other clips for the same cuts (a new seed); locked cuts stay.
- **Pace**: Calm (2–4 bars a cut), Normal (1–4, by loudness, the default), Frantic (half a bar to 2), **Every kick in the drops** (flash cuts in intense steady parts, long cuts and held shots in breakdowns), **Every beat** or **Every 2 beats** (wherever the beat is steady).
- **Cut rules** (under Pace) set every part of that by hand: lengths when calm, in between and intense, where those start, shortest and longest cut, bar lines or any beat, the drop, breaks, flash cuts, speed nudge (±15% by default), half and double time, how soon a video comes back. Changing any makes the pace Custom.
- **Flash cuts**: a few clips play at once and take turns on top every beat or two, each lined up so its strokes bottom out on the beat; a clip changes only while it's hidden. The timeline shows a row per clip.
- **Transitions**: an effect as a cut lands (flash, zoom punch, shake, RGB split, whip blur, quick crossfade, strobe), on every cut, bar lines, the drop or by chance. Flashes are held to 3 a second; **Reduce flashing** leaves out flashes, strobes and shakes.
- **Skip strokes shorter than** (Re-video): a stroke travelling less than this share of the range isn't a beat.
- **Your device**: the music's script (Make) or the PMV's own (Re-video); or **Follows the clips**, the clips' own scripts stitched together, so the device does what the picture does.
- **Fill the frame** crops the clips to the picture; off, they show whole.

- **Captions**: double-click the caption row of the timeline to add one on the nearest beat, or **+ Caption**, **Captions on every drop**, or Caption on a cut. Pick a caption to change its words, look, place, length and entrance; one left without words goes. Delete it with its button, the Delete key or a right-click; **Remove all captions** clears them. **Ctrl+Z** undoes caption and cut changes.
- **More like this** (U) and **Never this bit** (D) on a cut teach phpmv your taste for later plans: liked videos and pieces come up more, banned pieces never again. They're kept across projects (by the video's fingerprint, so renaming doesn't lose them) and listed under Advanced.

Under **Advanced: cut rules** there's also how much a clip's own intensity should follow the music's, **match cuts** (the next clip's stroke picking up where the last left off), **speed ramps** (half speed into each drop, a little faster through the build-up), and **split screen** for portrait clips (2 or 3 side by side).

**Projects** (in the header) keep a PMV with what made it, to play again (a Make project asks for its song file again): save, save as new, open, rename, delete; a dot marks unsaved changes. **Save funscript** saves the device script.

Double-click the picture (or the button) for full screen, controls included. **Esc** is playhound's panic, as everywhere: it stops the device and pauses the PMV, and leaves full screen.

## How it decides

**Where the cuts go.** On the song's downbeats. How long a cut lasts follows how hard the music goes there (its loudness within the track's own range, and its punch), looking a bar ahead: loud parts get 1-bar cuts, calm ones 2 or 4. A cut keeps to the phrase (a 2-bar cut starts on an even bar, a 4-bar one on a multiple of four, counted from where the music last started), a cut lands right on a drop, and a stretch with no rhythm is one held shot. No cut is shorter than 0.35 s or longer than 9 s.

**Which clip.** Every cut has targets, the times its clip's strokes should bottom out: the device's strokes (the music's script, or the PMV's), or the beats when the device follows the clips. One clip stroke per target is best; half or double time is second best, double only when it wouldn't be a blur. For every steady stretch of every clip (its strokes back to back at about one tempo, from its own script), phpmv works out the speed that stretches its strokes onto the targets, holds it to the nudge range, starts the clip so a stroke bottoms out on the first target, and scores how far its strokes land from the rest. Deeper strokes suit louder music. The best few dozen stretches get a close look, and the best fit wins.

**Choppy scripts.** A PMV's script that strokes big on the kick with a small flick between reads as one beat per big stroke (a bottom clearly shallower than both neighbours is an off-beat). The bar count restarts only after a pause, or a short one where the tempo clearly changes.

**Flash cuts.** Each clip taking turns plays a run of a few bars, fitted over the whole run like any cut, so whichever is on top shows a stroke bottoming out on the beat. The runs change at staggered times and at tempo changes; a clip is shown again only after a moment hidden if it changed. Flash cuts happen only where the beat is steady, since one clip at one speed can't follow an uneven one.

**Taste.** Besides the beat, a clip piece is weighed for its own intensity (how fast and deep its strokes go, against the pool) against the music's at that cut (calm in breakdowns, hardest on the drops, rising through the build-up), for how it joins the cut before (stroke at the same place, moving the same way, a similar colour), and for your likes and bans. Taste only chooses among pieces that land on the beat about as well as the best one, so the fit stays as tight.

**Speed ramps.** Into a drop the picture goes half speed for a beat or two: a clip stroking on every beat then strokes on every other one, still on the beat, and snaps back on the kick. Through the build-up the clips lean to the fast end of the speed nudge rather than being sped up by a ramp, so their strokes stay on the beat there too.

**Variety.** Never the same video twice in a row; a video shown in the last few cuts, or more than its share, costs a little more; a piece of a video is never shown twice unless nothing else fits (a small pool). Close calls are decided by the seed, which is what Reshuffle changes.

**The picture.** Three or four stacked players take turns. Each follows its next cut all the time: where that cut's clip would be at this moment of the song. A player that has to change clip does it while hidden, parks just before its cut and starts moving underneath a moment early, so a cut is only a change of which one is on top: no black frames, and no seek at all between flash cuts. The music is the clock; a clip that drifts is gently sped up or slowed down, and sought if it's far off. Only the clips of the next few cuts are open at any time.

## Limits

- Plays inside playhound only: nothing is rendered to a video file.
- Clips that stream as HLS (from some library sources) are skipped, as are clips that won't play; they're left out of later plans.
- Picking a clip's piece needs its stroke script (L0); other axes aren't used for choosing. "Follows the clips" stitches the stroke axis only.
- A pool over 400 clips is sampled (differently for each seed).

## Developing

```sh
npm test             # the planning: strokes, cut placement, fitting, variety, script beats, stitching
npm run typecheck
npm run build        # dist/index.js and phpmv.zip
```

The planning is pure and tested: `src/strokes.ts` (strokes and steady runs in a script), `src/rules.ts` (the cut rules and presets), `src/cuts.ts` (where cuts go, and the flash decks' runs), `src/lanes.ts` (which deck shows each cut), `src/fx.ts` (transitions), `src/facts.ts` (song facts, pool advice, keys), `src/taste.ts` (intensity, match cuts, likes and bans), `src/ramps.ts` (speed ramps), `src/captions.ts`, `src/tempo.ts` (strokes per beat, half or double beats), `src/targets.ts` and `src/fit.ts` (what a cut asks of a clip, and how well a piece fits), `src/planner.ts` (choosing, with variety), `src/scriptBeats.ts` (beats read off a PMV's script), `src/stitch.ts` (the device script from the clips). `src/player.ts` is the stacked player, `src/app.ts` wires it all to playhound, `src/page.ts` is the page. `src/types.ts` is a copy of playhound's `src/plugins/types.ts`.

## License

MIT
