/* Four unsmoothed XYZ sums, drawn inside each video using explicit time mappings. */
(() => {
  'use strict';
  const data = window.PRINTTAC_COLLECTION_SIGNALS;
  const colors = ['#76b9ff', '#67e2c0', '#ffc177', '#d5adff'];
  const ns = 'http://www.w3.org/2000/svg';
  const clamp = (n, lo, hi) => Math.min(hi, Math.max(lo, n));
  const svg = (tag, attributes, text) => {
    const node = document.createElementNS(ns, tag);
    Object.entries(attributes).forEach(([key, value]) => node.setAttribute(key, value));
    if (text !== undefined) node.textContent = text;
    return node;
  };
  const icon = name => name === 'pause'
    ? '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="M3 2h3v12H3zm7 0h3v12h-3z"/></svg>'
    : '<svg viewBox="0 0 16 16" aria-hidden="true"><path fill="currentColor" d="m4 2 10 6-10 6z"/></svg>';
  const clock = time => `${Math.floor(time / 60)}:${Math.floor(time % 60).toString().padStart(2, '0')}`;

  // Anchors are [edited video time, original signal time]. Values stay untouched.
  function mapTime(value, anchors, inverse = false) {
    const x = inverse ? 1 : 0, y = inverse ? 0 : 1;
    let i = 1;
    while (i < anchors.length - 1 && value > anchors[i][x]) i++;
    const a = anchors[i - 1], b = anchors[i];
    return a[y] + (value - a[x]) / (b[x] - a[x]) * (b[y] - a[y]);
  }

  for (const root of document.querySelectorAll('[data-collection]')) {
    const name = root.dataset.collection;
    const recording = data?.tasks?.[name];
    if (!recording?.values?.length || !recording.playback?.anchors) continue;
    const stage = root.closest('.collection-media');
    const video = stage.querySelector('video');
    const anchors = recording.playback.anchors;
    const duration = recording.playback.videoDuration;
    const count = recording.times.length;
    const first = recording.values[0];
    const baseline = Array.from({length: 4}, (_, s) => first[s * 3] + first[s * 3 + 1] + first[s * 3 + 2]);
    const values = recording.values.map(row => Array.from({length: 4}, (_, s) => row[s * 3] + row[s * 3 + 1] + row[s * 3 + 2] - baseline[s]));
    const videoTimes = recording.times.map(t => mapTime(t, anchors, true));
    let geometry, progressClip, dots, cursor, frameHandle = null, animationHandle = null;
    let scrubbing = false, resumeAfterScrub = false, visible = true, lastMediaTime = 0;
    root.innerHTML = `
      <div class="collection-overlay-heading">
        <div class="collection-line-legend" aria-label="Right fingertip sensors">
          ${colors.map((color, i) => `<span data-trace="${i}" style="color:${color}">ΔS${i + 1}</span>`).join('')}
        </div>
        <span class="collection-sum-label" title="Change in X + Y + Z from the first recorded sample">ΔΣB</span>
      </div>
      <svg class="collection-chart" role="img" aria-label="Four magnetic sum traces, advancing with the video"></svg>
      <div class="collection-controls">
        <button type="button" class="collection-play" aria-label="Play collection video">${icon('play')}</button>
        <input class="collection-seek" type="range" min="0" max="${duration}" value="0" step="0.001" aria-label="Seek ${name} collection video">
        ${recording.playback.differentTake ? '<span class="collection-phase-label" title="A magnetic recording from a different take, approximately aligned by task phase">≈ aligned</span>' : ''}
        <output class="collection-clock">0:00 / ${clock(duration)}</output>
        <button type="button" class="collection-fullscreen" aria-label="Show collection video and traces fullscreen"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M6 2H2v4m8-4h4v4M2 10v4h4m8-4v4h-4"/></svg></button>
      </div>`;
    const chart = root.querySelector('.collection-chart');
    const playButton = root.querySelector('.collection-play');
    const range = root.querySelector('.collection-seek');
    const timeOutput = root.querySelector('.collection-clock');
    const legend = [...root.querySelectorAll('[data-trace]')];
    const clipId = `collection-progress-${name}`;
    root.hidden = false;
    video.controls = false;
    stage.dataset.enhanced = 'true';

    function lastRecordedSample(time) {
      let lo = 0, hi = count;
      while (lo < hi) {
        const mid = Math.floor((lo + hi) / 2);
        if (recording.times[mid] <= time) lo = mid + 1;
        else hi = mid;
      }
      return lo - 1;
    }

    function sync(mediaTime) {
      lastMediaTime = clamp(Number.isFinite(mediaTime) ? mediaTime : 0, 0, duration);
      if (!geometry) return;
      const signalTime = mapTime(lastMediaTime, anchors);
      const index = lastRecordedSample(signalTime);
      const active = index >= 0 && signalTime <= recording.times[count - 1];
      const sample = clamp(index, 0, count - 1);
      const {left, right, xOf, yOf} = geometry;
      const endX = index < 0 ? left : clamp(xOf(videoTimes[sample]), left, right);
      progressClip.setAttribute('width', endX - left);
      cursor.setAttribute('x1', xOf(lastMediaTime)); cursor.setAttribute('x2', xOf(lastMediaTime));
      cursor.setAttribute('visibility', active ? 'visible' : 'hidden');
      dots.forEach((dot, sensor) => {
        dot.setAttribute('cx', endX); dot.setAttribute('cy', yOf(values[sample][sensor]));
        dot.setAttribute('visibility', active ? 'visible' : 'hidden');
        legend[sensor].title = active ? `ΔS${sensor + 1}: ${values[sample][sensor].toFixed(2)} recorded units` : 'Outside the recorded signal interval';
      });
      if (!scrubbing) range.value = lastMediaTime;
      range.style.setProperty('--played', `${lastMediaTime / duration * 100}%`);
      range.setAttribute('aria-valuetext', `${lastMediaTime.toFixed(2)} seconds of ${duration.toFixed(2)}`);
      timeOutput.textContent = `${clock(lastMediaTime)} / ${clock(duration)}`;
      root.dataset.sample = index; root.dataset.signalTime = signalTime; root.dataset.videoTime = lastMediaTime;
      root.dataset.state = index < 0 ? 'before' : active ? 'active' : 'after';
      root.dataset.values = index >= 0 ? JSON.stringify(values[sample]) : '[]';
    }

    function draw() {
      const width = Math.max(110, chart.clientWidth), height = Math.max(20, chart.clientHeight);
      const left = 24, right = width - 3, top = 3, bottom = height - 3;
      let low = 0, high = 0;
      values.forEach((row, i) => {
        if (videoTimes[i] < 0 || videoTimes[i] > duration) return;
        for (const value of row) { low = Math.min(low, value); high = Math.max(high, value); }
      });
      const padding = Math.max(2, (high - low) * .08);
      low -= padding; high += padding;
      const xOf = time => left + time / duration * (right - left);
      const yOf = value => bottom - (value - low) / (high - low) * (bottom - top);
      geometry = {left, right, xOf, yOf};
      chart.setAttribute('viewBox', `0 0 ${width} ${height}`); chart.replaceChildren();
      const defs = svg('defs', {}), clip = svg('clipPath', {id: clipId});
      progressClip = svg('rect', {x: left, y: top - 2, width: 0, height: bottom - top + 4});
      clip.append(progressClip); defs.append(clip); chart.append(defs);
      const zeroY = yOf(0);
      chart.append(svg('line', {x1: left, x2: right, y1: zeroY, y2: zeroY, class: 'collection-zero-line'}));
      chart.append(svg('text', {x: left - 5, y: clamp(zeroY + 3, 9, height - 1), 'text-anchor': 'end'}, '0'));
      const traces = svg('g', {'clip-path': `url(#${clipId})`});
      colors.forEach((color, sensor) => {
        const points = values.map((row, i) => `${xOf(videoTimes[i]).toFixed(4)},${yOf(row[sensor]).toFixed(4)}`).join(' ');
        traces.append(svg('polyline', {points, stroke: color, class: 'collection-trace', 'data-sensor': sensor}));
      });
      chart.append(traces);
      cursor = svg('line', {y1: top, y2: bottom, class: 'collection-cursor'}); chart.append(cursor);
      dots = colors.map(color => svg('circle', {r: 2, fill: color})); chart.append(...dots);
      root.dataset.ready = 'true'; sync(lastMediaTime);
    }

    function stopFrames() {
      if (frameHandle !== null && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(frameHandle);
      if (animationHandle !== null) cancelAnimationFrame(animationHandle);
      frameHandle = animationHandle = null;
    }
    function watchFrames() {
      stopFrames();
      if (!visible || video.paused) return;
      if (video.requestVideoFrameCallback) {
        const tick = (_, metadata) => {
          frameHandle = null; sync(metadata.mediaTime);
          if (visible && !video.paused) frameHandle = video.requestVideoFrameCallback(tick);
        };
        frameHandle = video.requestVideoFrameCallback(tick);
      } else {
        const tick = () => {
          animationHandle = null; sync(video.currentTime);
          if (visible && !video.paused) animationHandle = requestAnimationFrame(tick);
        };
        animationHandle = requestAnimationFrame(tick);
      }
    }
    function updatePlayButton() {
      playButton.innerHTML = icon(video.paused ? 'play' : 'pause');
      playButton.setAttribute('aria-label', `${video.paused ? 'Play' : 'Pause'} collection video`);
    }
    async function toggle() {
      if (!video.paused) video.pause();
      else { try { await video.play(); } catch (_) { updatePlayButton(); } }
    }
    playButton.addEventListener('click', toggle); video.addEventListener('click', toggle);
    video.addEventListener('play', () => { updatePlayButton(); watchFrames(); });
    for (const event of ['pause', 'ended']) video.addEventListener(event, () => { stopFrames(); sync(video.currentTime); updatePlayButton(); });
    for (const event of ['loadedmetadata', 'seeking', 'seeked', 'timeupdate']) video.addEventListener(event, () => sync(video.currentTime));
    range.addEventListener('pointerdown', () => { scrubbing = true; resumeAfterScrub = !video.paused; video.pause(); });
    range.addEventListener('input', () => { const time = clamp(Number(range.value), 0, duration); video.currentTime = time; sync(time); });
    const finishScrub = () => {
      if (!scrubbing) return;
      scrubbing = false;
      if (resumeAfterScrub) video.play().catch(() => {});
      resumeAfterScrub = false;
    };
    range.addEventListener('change', finishScrub); window.addEventListener('pointerup', finishScrub); range.addEventListener('pointercancel', finishScrub);
    root.querySelector('.collection-fullscreen').addEventListener('click', async () => {
      try {
        if (document.fullscreenElement === stage) await document.exitFullscreen();
        else await stage.requestFullscreen();
      } catch (_) { /* The video and chart remain usable in the page. */ }
    });
    if ('ResizeObserver' in window) new ResizeObserver(draw).observe(chart);
    else window.addEventListener('resize', draw);
    if ('IntersectionObserver' in window) new IntersectionObserver(entries => {
      visible = entries[0].isIntersecting;
      if (visible) { sync(video.currentTime); watchFrames(); } else stopFrames();
    }).observe(stage);
    draw(); sync(video.currentTime); updatePlayButton(); watchFrames();
  }
})();
