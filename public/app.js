const $ = id => document.getElementById(id);
const colors = ['yellow', 'pink', 'blue', 'green', 'purple'];
let room = location.hash.slice(1) || localStorage.getItem('momo:last-room') || '';
if (!/^[a-f0-9]{32}$/.test(room)) {
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  room = Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('');
}
location.hash = room;
localStorage.setItem('momo:last-room', room);
const storageKey = 'momo:' + room;
let notes = [];
try { const saved = JSON.parse(localStorage.getItem(storageKey) || '[]'); if (Array.isArray(saved)) notes = saved; } catch (_) {}
let online = false, timer, saving = false, dirty = false, lastTimestamp = Date.now();
const stamp = () => lastTimestamp = Math.max(Date.now(), lastTimestamp + 1);
function persist() { localStorage.setItem(storageKey, JSON.stringify(notes)); }
function merge(remote) {
  const combined = new Map(notes.map(n => [n.id, n]));
  for (const n of remote) { const local = combined.get(n.id); if (!local || n.updatedAt > local.updatedAt) combined.set(n.id, n); lastTimestamp = Math.max(lastTimestamp, n.updatedAt || 0); }
  notes = [...combined.values()]; persist(); render();
}
function changed() { persist(); dirty = true; clearTimeout(timer); timer = setTimeout(flush, 350); }
async function flush() {
  if (saving || !dirty) return;
  saving = true; dirty = false;
  try {
    const response = await fetch(`/api/rooms/${room}/notes`, { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(notes) });
    if (!response.ok) throw new Error('Save failed');
    merge(await response.json());
  } catch (_) { dirty = true; setStatus(false); }
  finally { saving = false; if (dirty && online) timer = setTimeout(flush, 1500); }
}
function setStatus(connected) { online = connected; $('syncTitle').textContent = connected ? '동기화 연결됨' : '오프라인으로 저장됨'; $('syncDescription').textContent = connected ? '모든 기기에서 이어서' : '연결되면 다시 동기화'; $('statusDot').classList.toggle('online', connected); }
function connect() {
  const events = new EventSource(`/api/rooms/${room}/events`);
  events.onopen = () => { setStatus(true); dirty = true; flush(); };
  events.onmessage = event => { try { merge(JSON.parse(event.data)); } catch (_) {} };
  events.onerror = () => setStatus(false);
}
function createNote() {
  const note = { id: crypto.randomUUID(), text: '', color: colors[notes.filter(n => !n.deleted).length % colors.length], updatedAt: stamp(), deleted: false };
  notes.push(note); changed(); render(); document.querySelector(`[data-id="${note.id}"] textarea`)?.focus();
}
function render() {
  const active = document.activeElement;
  const editingId = active?.closest('.note')?.dataset.id;
  const selection = editingId ? [active.selectionStart, active.selectionEnd] : null;
  const query = $('search').value.trim().toLowerCase();
  const visible = notes.filter(n => !n.deleted).sort ( (a,b) => b.updatedAt - a.updatedAt );
  $('count').textContent = $('navCount').textContent = $('sectionCount').textContent = visible.length;
  const filtered = visible.filter(n => n.text.toLowerCase().includes(query));
  $('notes').replaceChildren(); $('empty').hidden = visible.length > 0 || !!query;
  for (const note of filtered) {
    const card = document.createElement('article'); card.className = `note ${note.color}`; card.dataset.id = note.id;
    const top = document.createElement('div'); top.className = 'note-top';
    const label = document.createElement('span'); label.className = 'note-label'; label.textContent = '✳  NOTE';
    const actions = document.createElement('div'); actions.className = 'note-actions';
    const del = document.createElement('button'); del.title = '메모 삭제'; del.setAttribute('aria-label', '메모 삭제'); del.textContent = '×';
    del.onclick = () => { if (confirm('이 메모를 삭제할까요?')) { note.deleted = true; note.updatedAt = stamp(); changed(); render(); } };
    actions.append(del); top.append(label, actions);
    const text = document.createElement('textarea'); text.value = note.text; text.placeholder = '여기에 생각을 적어보세요...\nMarkdown도 사용할 수 있어요'; text.setAttribute('aria-label', '메모 내용');
    text.oninput = () => { note.text = text.value; note.updatedAt = stamp(); changed(); };
    const bottom = document.createElement('div'); bottom.className = 'note-bottom';
    const date = document.createElement('span'); date.textContent = new Intl.DateTimeFormat('ko-KR', { month: 'short', day: 'numeric' }).format(note.updatedAt);
    const palette = document.createElement('div'); palette.className = 'colors';
    for (const color of colors) { const button = document.createElement('button'); button.className = `color ${color}${color === note.color ? ' selected' : ''}`; button.setAttribute('aria-label', `${color} 색상`); button.onclick = () => { note.color = color; note.updatedAt = stamp(); changed(); render(); }; palette.append(button); }
    bottom.append(date, palette); card.append(top, text, bottom); $('notes').append(card);
  }
  if (visible.length && !query) { const add = document.createElement('button'); add.className = 'add-card'; add.innerHTML = '<span>＋</span>새로운 메모'; add.onclick = createNote; $('notes').append(add); }
  if (editingId) { const next = document.querySelector(`[data-id="${editingId}"] textarea`); if (next) { next.focus(); next.setSelectionRange(...selection); } }
}
$('newBtn').onclick = $('emptyBtn').onclick = createNote;
$('search').oninput = render;
$('shareBtn').onclick = () => { $('shareUrl').value = location.href; $('shareDialog').showModal(); };
$('closeDialog').onclick = () => $('shareDialog').close();
$('shareDialog').onclick = e => { if (e.target === $('shareDialog')) $('shareDialog').close(); };
$('copyBtn').onclick = async () => { try { await navigator.clipboard.writeText($('shareUrl').value); toast('주소를 복사했어요'); } catch (_) { $('shareUrl').select(); toast('선택된 주소를 복사해 주세요'); } };
function toast(message) { $('toast').textContent = message; $('toast').classList.add('show'); setTimeout(() => $('toast').classList.remove('show'), 2500); }
document.addEventListener('keydown', e => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') { e.preventDefault(); $('search').focus(); } });
window.addEventListener('online', () => { dirty = true; flush(); });
if ('serviceWorker' in navigator) navigator.serviceWorker.register('/sw.js').catch(() => {});
render(); connect();
