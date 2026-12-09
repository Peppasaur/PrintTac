/* Replays measured magnetic signals using the saved video-to-sample mapping. */
(() => {
  'use strict';
  const root = document.getElementById('tactile-replay');
  if (!root) return;
  const byId = id => document.getElementById(id);
  const video = byId('replay-video');
  const chart = byId('replay-chart');
  const colors = ['#426cb4', '#338467', '#bd7136'];
  // Temporarily display the recorded values without the separately supplied offsets.
  const SUPPLIED_OFFSETS_ENABLED = false;
  const descriptions = {
    chip: 'Grasping and lifting a fragile chip. Compare contact feedback with vision-only execution.',
    insert: 'Inserting a plug into a tight socket. Explore the magnetic readings during the approach and insertion.',
    wipe: 'Wiping a tilted whiteboard. Explore the recorded signals as the fingers move across the surface.',
    blind_eval: 'Both policies receive only the initial image. PrintTac also receives ongoing tactile feedback; the video shows the external observer’s view.',
  };
  // Approximate playback times, annotated from the PrintTac half of each clip.
  const keyMoments = {
    chip: [
      { time: 7.3, label: 'Chip contact' },
      { time: 8.2, label: 'Chip lifted' },
    ],
    insert: [
      { time: 8.4, label: 'Socket contact' },
      { time: 11.2, label: 'Plug seated' },
    ],
    wipe: [
      { time: 4.3, label: 'Board contact' },
      { time: 9.2, label: 'Board mostly clear' },
    ],
    blind_eval: [
      { time: 4.6, label: 'Board contact' },
      { time: 10.6, label: 'Board mostly clear' },
    ],
  };
  let tasks, task, taskName, sensor = 0, displayedValues, yMin, yMax;
  let eventButtons = [], currentEvent = null;
  let plot = { left: 68, right: 982, top: 14, bottom: 198, width: 1000 };
  let videoFrameHandle = null, animationHandle = null, dragging = false, resumeAfterDrag = false;
  let lastState = '';
  const ns = 'http://www.w3.org/2000/svg';
  const clamp = (v, low, high) => Math.min(high, Math.max(low, v));
  function svgElement(tag, attributes, text) {
    const node = document.createElementNS(ns, tag);
    Object.entries(attributes).forEach(([name, value]) => node.setAttribute(name, value));
    if (text !== undefined) node.textContent = text;
    return node;
  }
  const xOf = time => plot.left + time / task.duration * (plot.right - plot.left);
  const yOf = value => plot.bottom - (value - yMin) / (yMax - yMin) * (plot.bottom - plot.top);
  const number = value => Math.abs(value) >= 1000 ? value.toFixed(0) : value.toFixed(1);

  function drawChart() {
    if (!task) return;
    const width = Math.max(300, chart.getBoundingClientRect().width || 1000);
    plot = { left: 56, right: width - 16, top: 14, bottom: 196, width };
    chart.setAttribute('viewBox', `0 0 ${width} 240`);
    const clip = root.querySelector('#replay-plot-clip rect');
    Object.entries({ x: plot.left, y: plot.top, width: plot.right - plot.left, height: plot.bottom - plot.top }).forEach(([k, v]) => clip.setAttribute(k, v));
    const offset = SUPPLIED_OFFSETS_ENABLED && byId('replay-offset').checked && task.suppliedOffset ? task.suppliedOffset : Array(12).fill(0);
    displayedValues = task.values.map(row => row.slice(sensor * 3, sensor * 3 + 3).map((v, a) => v + offset[sensor * 3 + a]));
    // Keep a stable scale while playing; changing sensors or offset explicitly rescales it.
    const visibleValues = displayedValues.filter((_, i) => task.times[i] >= 0 && task.times[i] <= task.duration).flat();
    const low = Math.min(...visibleValues), high = Math.max(...visibleValues);
    const pad = Math.max((high - low) * 0.12, 1);
    yMin = low - pad; yMax = high + pad;
    const grid = byId('replay-grid'), gaps = byId('replay-gaps'), paths = byId('replay-paths');
    grid.replaceChildren(); gaps.replaceChildren(); paths.replaceChildren();
    for (let i = 0; i <= 4; i++) {
      const value = yMin + (yMax - yMin) * i / 4, y = yOf(value);
      grid.append(svgElement('line', { x1: plot.left, x2: plot.right, y1: y, y2: y }));
      grid.append(svgElement('text', { x: plot.left - 9, y: y + 4, 'text-anchor': 'end' }, number(value)));
    }
    const ticks = width < 500 ? 4 : 6;
    for (let i = 0; i <= ticks; i++) {
      const time = task.duration * i / ticks, x = xOf(time);
      grid.append(svgElement('text', { x, y: 221, 'text-anchor': i === 0 ? 'start' : i === ticks ? 'end' : 'middle' }, `${time.toFixed(1)} s`));
    }
    const intervals = [[0, Math.max(0, task.times[0])], [Math.min(task.duration, task.times.at(-1)), task.duration]];
    for (const [start, end] of intervals) {
      if (end <= start) continue;
      const x = xOf(start), w = xOf(end) - x;
      gaps.append(svgElement('rect', { x, y: plot.top, width: w, height: plot.bottom - plot.top }));
      if (w > 115) gaps.append(svgElement('text', { x: x + w / 2, y: 38, 'text-anchor': 'middle' }, 'No recorded data'));
    }
    for (let a = 0; a < 3; a++) {
      const d = displayedValues.map((v, i) => `${i ? 'L' : 'M'}${xOf(task.times[i]).toFixed(2)},${yOf(v[a]).toFixed(2)}`).join(' ');
      paths.append(svgElement('path', { d, stroke: colors[a] }));
    }
    const markers = byId('replay-markers');
    markers.replaceChildren();
    for (const { time, label } of keyMoments[taskName]) {
      const x = xOf(time);
      const marker = svgElement('circle', { cx: x, cy: plot.top, r: 5, 'data-replay-time': time });
      marker.append(svgElement('title', {}, `${label} · ${time.toFixed(1)} s`));
      markers.append(svgElement('line', { x1: x, x2: x, y1: plot.top, y2: plot.bottom }), marker);
    }
    sync(video.currentTime);
  }

  function sync(mediaTime) {
    if (!task || !displayedValues) return;
    const time = clamp(Number.isFinite(mediaTime) ? mediaTime : 0, 0, task.duration);
    // floor chooses the displayed video frame, not a newly estimated sensor timestamp.
    const frame = clamp(Math.floor(time * task.fps + 0.00001), 0, task.frames.length - 1);
    const [sample, state] = task.frames[frame];
    const cursor = byId('replay-cursor'), x = xOf(time);
    const line = cursor.querySelector('line');
    line.setAttribute('x1', x); line.setAttribute('x2', x);
    for (let a = 0; a < 3; a++) {
      const value = displayedValues[sample][a];
      byId(`replay-${'xyz'[a]}`).textContent = state === 'active' ? value.toFixed(2) : '—';
      const dot = cursor.querySelector(`[data-axis="${a}"]`);
      dot.setAttribute('cx', xOf(task.times[sample])); dot.setAttribute('cy', yOf(value));
      dot.setAttribute('fill', colors[a]); dot.style.display = state === 'active' ? '' : 'none';
    }
    const message = state === 'active' ? '' : state === 'before' ? 'Waiting for recorded data' : 'Tactile recording ended';
    if (lastState !== message) { byId('replay-state').textContent = message; lastState = message; }
    byId('replay-clock').textContent = `${time.toFixed(2)} / ${task.duration.toFixed(2)} s`;
    chart.setAttribute('aria-valuenow', time.toFixed(2));
    chart.setAttribute('aria-valuetext', `${time.toFixed(2)} seconds of ${task.duration.toFixed(2)}`);
    const selectedEvent = eventButtons.find(button => Math.abs(Number(button.dataset.time) - time) < 0.12) || null;
    if (selectedEvent !== currentEvent) {
      currentEvent?.removeAttribute('aria-current');
      selectedEvent?.setAttribute('aria-current', 'true');
      currentEvent = selectedEvent;
    }
    root.dataset.sample = sample; root.dataset.state = state; root.dataset.frame = frame;
  }

  function stopFrames() {
    if (videoFrameHandle !== null && video.cancelVideoFrameCallback) video.cancelVideoFrameCallback(videoFrameHandle);
    if (animationHandle !== null) cancelAnimationFrame(animationHandle);
    videoFrameHandle = null; animationHandle = null;
  }
  function watchFrames() {
    stopFrames();
    if (video.requestVideoFrameCallback) {
      const tick = (_, metadata) => {
        videoFrameHandle = null;
        sync(metadata.mediaTime);
        if (!video.paused && !video.ended) videoFrameHandle = video.requestVideoFrameCallback(tick);
      };
      videoFrameHandle = video.requestVideoFrameCallback(tick);
    } else {
      const tick = () => {
        sync(video.currentTime);
        if (!video.paused && !video.ended) animationHandle = requestAnimationFrame(tick);
      };
      animationHandle = requestAnimationFrame(tick);
    }
  }
  async function play() {
    if (video.ended) video.currentTime = 0;
    try { await video.play(); } catch (_) { /* Native controls remain available. */ }
  }
  function seek(time) {
    if (!task) return;
    const t = clamp(time, 0, task.duration);
    video.currentTime = t;
    sync(t);
  }
  function selectTask(name) {
    stopFrames(); video.pause();
    taskName = name; task = tasks[name];
    root.dataset.task = name;
    root.querySelectorAll('[data-task]').forEach(tab => {
      const selected = tab.dataset.task === name;
      tab.setAttribute('aria-selected', selected); tab.tabIndex = selected ? 0 : -1;
    });
    byId('replay-panel').setAttribute('aria-labelledby', `replay-tab-${name}`);
    byId('replay-description').textContent = descriptions[name];
    byId('replay-footage-speed').textContent = `Original footage: ${task.footageSpeed}×`;
    byId('replay-offset-label').hidden = !SUPPLIED_OFFSETS_ENABLED || !task.suppliedOffset;
    byId('replay-offset').checked = SUPPLIED_OFFSETS_ENABLED && Boolean(task.suppliedOffset);
    byId('replay-recording-info').textContent = `${task.values.length} recorded samples. Available in this video from ${Math.max(0, task.times[0]).toFixed(2)} to ${Math.min(task.duration, task.times.at(-1)).toFixed(2)} seconds.`;
    byId('replay-media-error').hidden = true;
    byId('replay-original-link').href = `assets/${name}.mp4`;
    video.poster = `assets/replay/${name}.jpg`;
    video.src = `assets/replay/${name}.mp4`;
    video.load();
    video.playbackRate = Number(byId('replay-speed').value);
    chart.setAttribute('aria-valuemax', task.duration);
    byId('replay-play').textContent = 'Play recording';
    eventButtons = keyMoments[name].map(({ time, label }) => {
      const button = document.createElement('button');
      const timestamp = document.createElement('span');
      timestamp.textContent = `${time.toFixed(1)} s`;
      button.type = 'button';
      button.dataset.time = time;
      button.append(timestamp, document.createTextNode(label));
      button.addEventListener('click', () => seek(time));
      return button;
    });
    byId('replay-event-buttons').replaceChildren(...eventButtons);
    drawChart(); sync(0);
  }

  byId('replay-play').addEventListener('click', () => video.paused ? play() : video.pause());
  video.addEventListener('play', () => { byId('replay-play').textContent = 'Pause'; watchFrames(); });
  for (const event of ['pause', 'ended']) video.addEventListener(event, () => { stopFrames(); sync(video.currentTime); byId('replay-play').textContent = video.ended ? 'Replay' : 'Play recording'; });
  for (const event of ['loadedmetadata', 'seeking', 'seeked', 'timeupdate']) video.addEventListener(event, () => sync(video.currentTime));
  video.addEventListener('error', () => { byId('replay-media-error').hidden = false; });
  byId('replay-speed').addEventListener('change', event => { video.playbackRate = Number(event.target.value); });
  byId('replay-offset').addEventListener('change', drawChart);
  root.querySelectorAll('[data-task]').forEach(tab => {
    tab.addEventListener('click', () => selectTask(tab.dataset.task));
    tab.addEventListener('keydown', event => {
      if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(event.key)) return;
      event.preventDefault();
      const tabs = [...root.querySelectorAll('[data-task]')], i = tabs.indexOf(tab);
      const target = event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs.at(-1) : tabs[(i + (event.key === 'ArrowRight' ? 1 : tabs.length - 1)) % tabs.length];
      target.focus(); selectTask(target.dataset.task);
    });
  });
  root.querySelectorAll('[data-sensor]').forEach(button => button.addEventListener('click', () => {
    sensor = Number(button.dataset.sensor);
    root.querySelectorAll('[data-sensor]').forEach(other => other.setAttribute('aria-pressed', other === button));
    drawChart();
  }));
  const pointerTime = event => {
    const rect = chart.getBoundingClientRect(), x = (event.clientX - rect.left) * plot.width / rect.width;
    return (x - plot.left) / (plot.right - plot.left) * task.duration;
  };
  chart.addEventListener('pointerdown', event => {
    if (!task || (event.pointerType === 'mouse' && event.button !== 0)) return;
    const markerTime = event.target.closest('[data-replay-time]')?.getAttribute('data-replay-time');
    if (markerTime != null) {
      seek(Number(markerTime));
      chart.focus({ preventScroll: true });
      return;
    }
    dragging = true; resumeAfterDrag = !video.paused; video.pause();
    chart.setPointerCapture(event.pointerId); chart.focus({ preventScroll: true }); seek(pointerTime(event));
  });
  chart.addEventListener('pointermove', event => { if (dragging) seek(pointerTime(event)); });
  const release = event => {
    if (!dragging) return;
    dragging = false;
    if (chart.hasPointerCapture(event.pointerId)) chart.releasePointerCapture(event.pointerId);
    if (resumeAfterDrag) play();
  };
  chart.addEventListener('pointerup', release);
  chart.addEventListener('pointercancel', release);
  chart.addEventListener('keydown', event => {
    if (!task) return;
    const step = event.shiftKey ? 1 : 0.1;
    if (event.key === 'ArrowRight' || event.key === 'ArrowLeft') { event.preventDefault(); seek(video.currentTime + (event.key === 'ArrowRight' ? step : -step)); }
    else if (event.key === 'Home' || event.key === 'End') { event.preventDefault(); seek(event.key === 'Home' ? 0 : task.duration); }
    else if (event.key === ' ') { event.preventDefault(); video.paused ? play() : video.pause(); }
  });
  if ('ResizeObserver' in window) new ResizeObserver(drawChart).observe(chart);
  else window.addEventListener('resize', drawChart);
  document.addEventListener('visibilitychange', () => { if (document.hidden) video.pause(); });

  fetch('assets/replay/signals.json?v=20261124').then(response => {
    if (!response.ok) throw new Error('Signal data could not be loaded');
    return response.json();
  }).then(data => {
    tasks = data.tasks;
    for (const name of Object.keys(descriptions)) {
      const recording = tasks[name];
      if (!recording || !recording.values.length || recording.times.length !== recording.values.length || !recording.frames.length) throw new Error('Incomplete recording');
    }
    const fallback = byId('replay-fallback');
    fallback.querySelectorAll('video').forEach(v => { v.pause(); v.removeAttribute('autoplay'); v.preload = 'none'; });
    fallback.hidden = true; root.hidden = false;
    selectTask('chip');
  }).catch(error => {
    console.warn('Tactile replay:', error.message);
    root.hidden = true; byId('replay-fallback').hidden = false;
  });
})();
