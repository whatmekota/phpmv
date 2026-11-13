# Changelog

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
