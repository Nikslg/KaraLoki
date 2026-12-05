(() => {
  "use strict";
  function start(refresh, intervalMs) {
    let timer = null, stopped = false, running = false;
    const interval = Math.max(5000, Number(intervalMs) || 5000);
    const clear = () => { if (timer !== null) { clearTimeout(timer); timer = null; } };
    const schedule = (delay = interval) => { clear(); if (!stopped && !document.hidden) timer = setTimeout(tick, delay); };
    async function tick() { if (stopped || document.hidden || running) return; running = true; try { await refresh(false); } catch (_) {} finally { running = false; schedule(interval); } }
    function visibilityChanged() { if (document.hidden) clear(); else schedule(0); }
    document.addEventListener("visibilitychange", visibilityChanged); schedule(interval);
    return () => { stopped = true; clear(); document.removeEventListener("visibilitychange", visibilityChanged); };
  }
  function optimisticTransition(state, action, songId) {
    if (!state || !state.current || String(state.current.id) !== String(songId)) return null;
    const next = { ...state, queue: [...(state.queue || [])], previous: [...(state.previous || [])] };
    const now = Number(state.serverNow || Date.now());
    if (action === "readySong") {
      if (state.phase !== "ready" || state.eventMode) return null;
      const duration = Math.max(60, Number(state.current.durationSeconds) || 180);
      // The server's ready-phase expiresAt is the preparation deadline. Carry
      // only the time still remaining at the instant Ready is pressed forward.
      const prepRemainingMs = Number.isFinite(Number(state.expiresAt))
        ? Math.max(0, Number(state.expiresAt) - now)
        : Math.max(0, Number(state.remainingSeconds) || 0) * 1000;
      const totalRemainingMs = prepRemainingMs + duration * 1000;
      next.phase = "performance"; next.paused = false; next.serverNow = now;
      next.expiresAt = now + totalRemainingMs;
      next.remainingSeconds = Math.ceil(totalRemainingMs / 1000);
      return next;
    }
    if (action === "finishSong") {
      if (!["performance", "waitingFinish"].includes(state.phase) || state.eventMode) return null;
      next.previous.push({ ...state.current, playedAt: new Date(now).toISOString() }); next.previous = next.previous.slice(-2);
      next.current = next.queue.shift() || null; next.paused = false; next.serverNow = now;
      if (next.current) { next.phase = "ready"; next.remainingSeconds = 120; next.expiresAt = now + 120000; }
      else { next.phase = "idle"; next.remainingSeconds = 0; next.expiresAt = null; }
      return next;
    }
    return null;
  }
  let channel = null;
  try { if ("BroadcastChannel" in window) channel = new BroadcastChannel("karaloki-playback-v1"); } catch (_) {}
  const listeners = new Set();
  let acceptedRevision = -1;
  function accept(state) {
    if (!state) return false;
    const revision = Number(state.revision);
    if (Number.isFinite(revision) && revision < acceptedRevision) return false;
    if (Number.isFinite(revision)) acceptedRevision = Math.max(acceptedRevision, revision);
    return true;
  }
  if (channel) channel.onmessage = event => {
    if (event.data?.type !== "playback-state" || !accept(event.data.state)) return;
    listeners.forEach(fn => fn(event.data.state));
  };
  function publish(state, pending = false) {
    // Optimistic state is deliberately local. Only server-confirmed snapshots cross tabs.
    if (!channel || !state || pending || !Number.isFinite(Number(state.revision))) return;
    const playback = { ...state, current: state.current || null, queue: [...(state.queue || [])], previous: [...(state.previous || [])], _playbackPending: false };
    channel.postMessage({ type: "playback-state", state: playback });
  }
  function subscribe(fn) { listeners.add(fn); return () => listeners.delete(fn); }
  window.KaraLokiPlaybackSync = Object.freeze({ optimisticTransition, publish, subscribe, accept });
  window.KaraLokiStateSync = Object.freeze({ start });
})();
