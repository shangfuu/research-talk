// Hyperframes clips (<video> / <audio> with data-start) are played by the Hyperframes runtime, not by the scene's GSAP
// timeline, so a scene loaded on its own (the editor preview, wait.mjs screenshots) has to place them itself.
// data-start / data-duration are seconds in the scene, data-media-start is the trim into the file, data-playback-rate
// the speed. Self-contained so wait.mjs can pass its source to page.evaluate.
//
// t: seconds into the scene; live: playing (let the media run, correct only real drift) or paused (frame-exact).
// Returns a promise that settles when every seek has landed (at most ~2 s).
export function syncMedia(doc, t, live) {
  const waits = [];
  for (const m of doc.querySelectorAll("video[data-start], audio[data-start]")) {
    const st = parseFloat(m.dataset.start);
    if (isNaN(st)) continue;
    const dur = parseFloat(m.dataset.duration), rate = parseFloat(m.dataset.playbackRate) || 1;
    const local = t - st, on = local >= 0 && (isNaN(dur) || local < dur);
    if (m.preload !== "auto") m.preload = "auto";
    if (m.playbackRate !== rate) m.playbackRate = rate;
    if (m.tagName === "VIDEO") {
      if (!on) { m.style.visibility = "hidden"; m.dataset.studioHidden = "1"; }
      else if (m.dataset.studioHidden) { m.style.visibility = ""; delete m.dataset.studioHidden; }
    }
    if (!on) { if (!m.paused) m.pause(); continue; }
    const want = (parseFloat(m.dataset.mediaStart) || 0) + local * rate;
    if (live) {
      if (m.paused) m.play().catch(() => {});
      if (Math.abs(m.currentTime - want) > 0.25) m.currentTime = want;
    } else {
      if (!m.paused) m.pause();
      if (Math.abs(m.currentTime - want) > 0.02) {
        waits.push(new Promise((ok) => { m.addEventListener("seeked", ok, { once: true }); setTimeout(ok, 2000); }));
        m.currentTime = want;
      }
    }
  }
  return Promise.all(waits);
}
