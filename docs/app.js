'use strict';
// One page: every video in catalog-data.js is shown, newest first.
// Approvals and notes are shared through the notes service, keyed by video id, version and file hash.
(function () {
  const SERVICE = 'https://tsmg-video-notes.theservicema-7423.chatgpt.site/api/';
  const videos = window.REPAIR_LIBRARY.videos.slice().reverse();
  const summary = document.getElementById('summary');
  const loadError = document.getElementById('load-error');
  const template = document.getElementById('video-template');
  const decisions = new Map();
  const cards = [];
  let loaded = false;
  let generation = 0;

  const key = v => [v.id || v.videoId, v.version, v.sha256].join(':');
  const clock = s => Math.floor(s / 60) + ':' + String(Math.floor(s % 60)).padStart(2, '0');
  const plural = (n, word) => n + ' ' + word + (n === 1 ? '' : 's');

  function stateOf(video) {
    const decision = decisions.get(key(video));
    const requested = Date.parse(video.review_requested_at || '');
    // A decision made before a new review was requested belongs to the earlier round.
    if (decision && !(Date.parse(decision.updatedAt) < requested)) return decision.status;
    return 'waiting';
  }

  async function request(path, body) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), 20000);
    try {
      const response = await fetch(SERVICE + path, Object.assign({credentials: 'omit', cache: 'no-store', signal: abort.signal},
        body && {method: 'POST', headers: {'Content-Type': 'application/json'}, body: JSON.stringify(body)}));
      const result = await response.json().catch(() => ({}));
      if (!response.ok || (body && !result.saved)) throw Error(result.error || '');
      return result;
    } finally { clearTimeout(timer); }
  }

  function paint() {
    const counts = {approved: 0, needs_work: 0, waiting: 0};
    cards.forEach(card => { counts[stateOf(card.video)]++; card.paint(); });
    const parts = [];
    if (counts.waiting) parts.push(plural(counts.waiting, 'video') + ' ready for approval');
    if (counts.approved) parts.push(counts.approved + ' approved');
    if (counts.needs_work) parts.push(counts.needs_work + (counts.needs_work === 1 ? ' needs work' : ' need work'));
    summary.textContent = loaded ? parts.join(' · ') : plural(videos.length, 'video');
  }

  async function refresh() {
    if (cards.some(card => card.saving)) return;
    const token = ++generation;
    try {
      const result = await request('reviews');
      if (token !== generation) return;
      decisions.clear();
      result.reviews.forEach(r => decisions.set(key({id: r.videoId, version: r.version, sha256: r.sha256}), r));
      loaded = true; loadError.hidden = true;
    } catch (error) {
      if (token !== generation) return;
      loadError.hidden = false;
    }
    paint();
  }

  function build(video) {
    const root = template.content.firstElementChild.cloneNode(true);
    const $ = selector => root.querySelector(selector);
    const player = $('video'), status = $('.status'), message = $('.message');
    const approve = $('.approve'), needsWork = $('.needs-work');
    const toggle = $('.notes-toggle'), notes = $('.notes'), list = $('.note-list'), older = $('.older'), form = $('form');
    const card = {video, root, player, saving: false};
    const retries = {};
    let cursor = null, pendingNote = null;

    root.id = 'video-' + video.id;
    player.src = video.file; player.poster = video.poster;
    player.setAttribute('aria-label', video.title + ' video');
    $('h2').textContent = video.title;
    $('.meta').textContent = clock(Math.round(video.duration)) + ' · ' + video.resolution + ' · ' + video.version;
    const download = $('.download'); download.href = video.file; download.setAttribute('aria-label', 'Download ' + video.title);
    [approve, needsWork, toggle].forEach(b => b.setAttribute('aria-label', b.textContent + ', ' + video.title));

    function tell(text, isError) { message.textContent = text; message.classList.toggle('error', !!isError); }

    card.paint = function () {
      const state = stateOf(video);
      status.hidden = !loaded; status.dataset.state = state;
      status.textContent = state === 'approved' ? 'Approved' : state === 'needs_work' ? 'Needs work' : 'Not approved yet';
      approve.disabled = !loaded || card.saving || state === 'approved';
      needsWork.disabled = !loaded || card.saving;
      approve.setAttribute('aria-pressed', String(state === 'approved'));
      needsWork.setAttribute('aria-pressed', String(state === 'needs_work'));
    };

    async function decide(next) {
      if (next === 'needs_work') openNotes(true);
      if (card.saving || stateOf(video) === next) return;
      card.saving = true; generation++; tell('Saving…'); card.paint();
      // Reusing the same id on a retry keeps the service from recording it twice.
      retries[next] = retries[next] || {id: crypto.randomUUID(), videoId: video.id, version: video.version, sha256: video.sha256, status: next};
      try {
        const result = await request('reviews', retries[next]);
        decisions.set(key(video), result.review); retries[next] = null;
        tell(next === 'needs_work' ? 'Marked as needs work. Add a note below about what to change.' : '');
      } catch (error) { tell(error.name !== 'AbortError' && error.message && error.name === 'Error' ? error.message : 'That didn’t save. Try again.', true); }
      card.saving = false; paint();
    }

    function noteRow(note) {
      const row = document.createElement('li'), head = document.createElement('div'), text = document.createElement('p'), name = document.createElement('strong');
      row.dataset.id = note.id; head.className = 'note-head'; name.textContent = note.author || 'Guest';
      head.append(name, ' · ' + new Date(note.createdAt).toLocaleDateString(undefined, {month: 'short', day: 'numeric'}));
      if (note.version !== video.version) head.append(' · about ' + note.version);
      else if (note.videoTime !== null) {
        const seek = document.createElement('button'); seek.type = 'button'; seek.textContent = clock(note.videoTime);
        seek.setAttribute('aria-label', 'Play from ' + clock(note.videoTime));
        seek.addEventListener('click', () => { player.currentTime = note.videoTime; player.play(); });
        head.append(' · ', seek);
      }
      text.textContent = note.text; row.append(head, text); return row;
    }

    async function loadNotes(more) {
      try {
        const result = await request('notes?video=' + encodeURIComponent(video.id) + (more && cursor ? '&before=' + encodeURIComponent(cursor) : ''));
        if (!more) list.replaceChildren();
        const seen = new Set([...list.children].map(row => row.dataset.id));
        result.notes.forEach(note => { if (!seen.has(note.id)) list.append(noteRow(note)); });
        cursor = result.next; older.hidden = !cursor;
      } catch (error) { tell('Notes didn’t load. Close and reopen Notes to try again.', true); }
    }

    function paintStamp() { form.querySelector('.stamp span').textContent = 'Link to ' + clock(player.currentTime) + ' in the video'; }
    function openNotes(focus) {
      if (notes.hidden) { notes.hidden = false; toggle.setAttribute('aria-expanded', 'true'); form.stamp.checked = player.currentTime > 0; paintStamp(); loadNotes(false); }
      if (focus) form.text.focus();
    }

    approve.addEventListener('click', () => decide('approved'));
    needsWork.addEventListener('click', () => decide('needs_work'));
    toggle.addEventListener('click', () => {
      if (notes.hidden) openNotes(false);
      else { notes.hidden = true; toggle.setAttribute('aria-expanded', 'false'); if (message.classList.contains('error')) tell(''); }
    });
    older.addEventListener('click', () => loadNotes(true));
    form.addEventListener('input', () => { pendingNote = null; });
    player.addEventListener('timeupdate', () => { if (!notes.hidden) paintStamp(); });
    player.addEventListener('play', () => cards.forEach(other => { if (other !== card) other.player.pause(); }));
    player.addEventListener('error', () => tell('This video didn’t load. Reload the page, or use Download.', true));
    form.addEventListener('submit', async event => {
      event.preventDefault();
      if (!form.text.value.trim()) return;
      const save = form.querySelector('.save'); save.disabled = true; tell('Saving…');
      pendingNote = pendingNote || {id: crypto.randomUUID(), videoId: video.id, version: video.version, author: form.author.value.trim(), text: form.text.value.trim(),
        videoTime: form.stamp.checked ? Math.round(Math.min(player.currentTime, video.duration) * 100) / 100 : null};
      try { await request('notes', pendingNote); pendingNote = null; form.text.value = ''; tell('Note saved.'); await loadNotes(false); }
      catch (error) { tell('Your note didn’t save. Try again.', true); }
      save.disabled = false;
    });
    return card;
  }

  videos.forEach(video => { const card = build(video); cards.push(card); document.getElementById('videos').append(card.root); });
  // Links shared from the old site (#watch/brake-system) still land on the right video.
  function followLink() {
    const match = location.hash.match(/^#(?:watch|saved)\/(.+)$/);
    const target = match && document.getElementById('video-' + match[1]);
    if (target) target.scrollIntoView();
  }
  document.getElementById('retry').addEventListener('click', refresh);
  window.addEventListener('hashchange', followLink);
  window.addEventListener('focus', refresh);
  setInterval(() => { if (!document.hidden) refresh(); }, 60000);
  paint(); followLink(); refresh();
})();
