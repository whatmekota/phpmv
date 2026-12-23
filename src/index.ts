import type { PluginContext } from './types'
import { createApp } from './app'
import { mountPage } from './page'
import { CSS } from './style'
import { PLAN_CSS } from './stylePlan'

/**
 * phpmv: PMVs made from your own scripted library.
 *
 * Make: pick a song and a pool of clips; phpmv cuts on the song's bar lines
 * (shorter cuts where it's louder) and picks, for each cut, a piece of a clip
 * whose own script strokes at the music's tempo, nudging its speed a little
 * so the strokes land on the beat. Re-video: the same over an existing PMV's
 * soundtrack and script, with new pictures.
 *
 * It plays on its own page: the music on an <audio>, the clips on three
 * stacked <video>s taking turns. playhound follows that clock
 * (playback.external) and plays the device script with all the user's
 * safety settings: the music's script, the PMV's own, or the clips' own
 * stitched together.
 *
 * Plugin API 7 (playhound 2.2.8): library.open / scripts / strokes,
 * music.analyse / script / plan, files.save, and achievements of its own
 * (src/achievements). The planning is pure and tested (src/cuts, fit, planner, scriptBeats,
 * stitch); this file only wires it to playhound.
 */

const ICON = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="1.5" y="3" width="13" height="10" rx="2"/><path d="M5.5 3v10M10.5 3v10"/><path d="M7.4 6.6v2.9a1 1 0 1 1-.6-.9"/></svg>'

export default function activate(ctx: PluginContext) {
  ctx.ui.style(CSS + PLAN_CSS)
  const app = createApp(ctx)

  ctx.ui.page({
    title: 'PMV',
    icon: ICON,
    mount(el) {
      const unmount = mountPage(el, {
        app,
        thumbnail: id => ctx.library.thumbnail(id),
        onTheme: typeof ctx.ui.onThemeChange === 'function' ? fn => ctx.ui.onThemeChange(fn) : undefined,
      })
      return () => {
        // The picture lives on this page: without it, nothing to watch.
        app.stop()
        unmount()
      }
    },
  })

  ctx.commands.register({
    id: 'open',
    title: 'Make a PMV',
    hint: 'Cut your scripted clips to a song, on its beats',
    icon: ICON,
    run: () => ctx.ui.openPage(),
  })

  return () => app.destroy()
}
