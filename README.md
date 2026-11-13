# phpmv

**18+ only.** A PMV maker plugin for [playhound](https://github.com/whatmekota/playhound): PMVs made from the videos you already have scripts for, cut on the music's beats, played inside playhound with your device following.

What other auto-PMV tools can't know, phpmv reads from your scripts: where the action is in every clip, and how fast it strokes. So every cut lands on a bar line, and every clip in it strokes at the song's tempo, with its strokes bottoming out on the beat.

Needs playhound **2.2.3** or newer (plugin API 4). Not published: load it from this folder or install the zip by hand.

## Load it

```sh
npm install
npm run build        # dist/index.js and phpmv.zip
```

In playhound: **Settings → Plugins → Load from folder…** and pick this folder (it runs `dist/index.js` and reloads when you build again), or drop `phpmv.zip` on that page. It asks for three permissions:

- **Read your library**: the clips, their scripts and thumbnails, and their pictures for its own player.
- **Follow a video playing in another app**: playhound plays the device script to phpmv's clock, with your latency, offsets, intensity, edges and panic.
- **Show its own page**: where it all happens. It opens from the left nav (**PMV**) or the command palette (**Make a PMV**).

## Using it

### Make

1. **Pick a song**: an audio file, or a video to take the sound from. playhound finds its beats (a few seconds a minute of music, kept after).
2. **Clips**: which scripted videos may appear. Tags (any or all), a playlist, a folder, starred only, landscape or portrait.
3. **Plan.** The timeline shows the cuts, each a clip's thumbnail with its own colour along the bottom.
4. **Play.** Your device plays playhound's own script for the music (or the clips' own scripts, see below).

### Re-video

Pick a scripted PMV from your library. phpmv keeps its sound and its script, and replaces the picture with your clips: cut on its beats (from its soundtrack when they are clear, else read off its script), each clip matched to the script's speed at that moment. Your device plays the PMV's own script, as it always did.

### The cuts

- **Click** a cut to see it: which clip, from where, at what speed, how its strokes line up. **Lock** it to keep it, **Another clip** to swap just that one, **Play from here**. Double-click plays from it too.
- **Reshuffle** picks other clips for the same cuts (a new seed); locked cuts stay.
- **Pace**: Calm (2–4 bars a cut), Normal (1–4, by loudness, the default), Frantic (half a bar to 2), **Every kick in the drops** (flash cuts in intense steady parts, long cuts and held shots in breakdowns), **Every beat** or **Every 2 beats** (wherever the beat is steady).
- **Cut rules** (under Pace) set every part of that by hand: lengths when calm, in between and intense, where those start, shortest and longest cut, bar lines or any beat, the drop, breaks, flash cuts, speed nudge (±15% by default), half and double time, how soon a video comes back. Changing any makes the pace Custom.
- **Flash cuts**: a few clips play at once and take turns on top every beat or two, each lined up so its strokes bottom out on the beat; a clip changes only while it's hidden. The timeline shows a row per clip.
- **Transitions**: an effect as a cut lands (flash, zoom punch, shake, RGB split, whip blur, quick crossfade, strobe), on every cut, bar lines, the drop or by chance. Flashes are held to 3 a second; **Reduce flashing** leaves out flashes, strobes and shakes.
- **Skip strokes shorter than** (Re-video): a stroke travelling less than this share of the range isn't a beat.
- **Your device**: the music's script (Make) or the PMV's own (Re-video); or **Follows the clips**, the clips' own scripts stitched together, so the device does what the picture does.
- **Fill the frame** crops the clips to the picture; off, they show whole.

**Save project** keeps the cut list with what made it, to play again (a Make project asks for its song file again). **Save funscript** saves the device script.

Double-click the picture (or the button) for full screen. **Esc** is playhound's panic, as everywhere: it stops the device and pauses the PMV, and leaves full screen.

## How it decides

**Where the cuts go.** On the song's downbeats. How long a cut lasts follows how hard the music goes there (its loudness within the track's own range, and its punch), looking a bar ahead: loud parts get 1-bar cuts, calm ones 2 or 4. A cut keeps to the phrase (a 2-bar cut starts on an even bar, a 4-bar one on a multiple of four, counted from where the music last started), a cut lands right on a drop, and a stretch with no rhythm is one held shot. No cut is shorter than 0.35 s or longer than 9 s.

**Which clip.** Every cut has targets, the times its clip's strokes should bottom out: the device's strokes (the music's script, or the PMV's), or the beats when the device follows the clips. One clip stroke per target is best; half or double time is second best, double only when it wouldn't be a blur. For every steady stretch of every clip (its strokes back to back at about one tempo, from its own script), phpmv works out the speed that stretches its strokes onto the targets, holds it to the nudge range, starts the clip so a stroke bottoms out on the first target, and scores how far its strokes land from the rest. Deeper strokes suit louder music. The best few dozen stretches get a close look, and the best fit wins.

**Choppy scripts.** A PMV's script that strokes big on the kick with a small flick between reads as one beat per big stroke (a bottom clearly shallower than both neighbours is an off-beat). The bar count restarts only after a pause, or a short one where the tempo clearly changes.

**Flash cuts.** Each clip taking turns plays a run of a few bars, fitted over the whole run like any cut, so whichever is on top shows a stroke bottoming out on the beat. The runs change at staggered times and at tempo changes; a clip is shown again only after a moment hidden if it changed. Flash cuts happen only where the beat is steady, since one clip at one speed can't follow an uneven one.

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

The planning is pure and tested: `src/strokes.ts` (strokes and steady runs in a script), `src/rules.ts` (the cut rules and presets), `src/cuts.ts` (where cuts go, and the flash decks' runs), `src/lanes.ts` (which deck shows each cut), `src/fx.ts` (transitions), `src/targets.ts` and `src/fit.ts` (what a cut asks of a clip, and how well a piece fits), `src/planner.ts` (choosing, with variety), `src/scriptBeats.ts` (beats read off a PMV's script), `src/stitch.ts` (the device script from the clips). `src/player.ts` is the stacked player, `src/app.ts` wires it all to playhound, `src/page.ts` is the page. `src/types.ts` is a copy of playhound's `src/plugins/types.ts`.

## License

MIT
