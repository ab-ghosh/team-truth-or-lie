'use strict';
const $ = id => document.getElementById(id);
const room = new URL(location.href).searchParams.get('room');
let testRpc, db, state, snapshot, busy = false, version = 0;
const say = text => { $('message').textContent = text; };
function node(tag, text) { const n = document.createElement(tag); n.textContent = text; return n; }
async function rpc(op, data = {}) {
  if (testRpc) return testRpc(op,data);
  const res = await db.rpc('team_round', {op, room_id: room, data});
  if (res.error) throw res.error;
  return res.data;
}
async function refresh() {
  const request = ++version;
  const s = await rpc('state');
  if (request !== version) return;
  if ($('message').textContent.startsWith('Sync paused:')) say('Back online.');
  const next = JSON.stringify(s);
  if (next === snapshot) return;
  state = s; render(); snapshot = next;
}
async function act(fn) {
  if (busy) return;
  busy = true; version++; say('Saving…');
  try { const note = await fn(); if (room) await refresh(); say(note || 'Saved.'); }
  catch (err) { say(err.message || 'Could not save. Check your connection.'); }
  finally { busy = false; }
}
function render() {
  const {phase, me, host, players} = state;
  const collecting = phase === 'submit', voting = phase === 'vote';
  $('room').hidden = false; $('entry').hidden = !collecting || me !== null;
  $('step').textContent = collecting ? '01 / SUBMIT' : voting ? '02 / GUESS' : '03 / REVEAL';
  $('heading').textContent = collecting ? 'Collecting statements' : voting ? 'Spot the lie' : 'The results are in';
  $('instructions').textContent = collecting ? (me ? 'Your pair is in. Waiting for the host to open voting.' : 'Submit a pair to join this round.') :
    !me && !host ? 'Submissions are closed. Ask your host to include you in the next round.' : voting ? 'Guess the lie for each teammate. You can change your picks until the reveal.' : 'See the lie and the names behind each guess.';
  $('guestTab').hidden = !host || !testRpc || !collecting;
  $('host').hidden = !host; $('advance').hidden = phase === 'reveal';
  $('advance').textContent = collecting ? 'Close submissions & start voting' : 'End voting & reveal';
  $('advance').disabled = collecting && players.length < 2;
  const list = $('cards'); list.replaceChildren();
  if (collecting && (host || me)) {
    const card = node('section',''); card.append(node('h2',`Submitted (${players.length})`), node('p', players.map(p => p.name).join(', ') || 'Waiting for the first pair…')); list.append(card); return;
  }
  if (collecting) return;
  for (const p of players) {
    const card = node('section',''); list.append(card);
    card.append(node('small',`${p.total} / ${players.length-1} votes received`),node('h2',p.name + (p.id === me ? ' (you)' : '')));
    for (const k of ['A','B']) {
      const option = node('div',''); option.className='option'; card.append(option);
      option.append(node('strong',`${k}${voting ? '' : p.lie===k ? ' · Lie' : ' · Truth'}`),node('p',p[k]));
      if (voting && me && p.id !== me) {
        const btn = node('button',p.myPick===k ? '✓ Your guess' : `Pick ${k} as the lie`);
        btn.setAttribute('aria-pressed',String(p.myPick===k));
        btn.onclick=() => act(async () => { await rpc('pick',{target:p.id,pick:k}); return `Guess saved for ${p.name}.`; }); option.append(btn);
      } else if (!voting) {
        const names = p.votes.filter(v=>v.pick===k).map(v=>v.name);
        option.append(node('div',`${names.length} ${names.length===1?'vote':'votes'}${names.length?' · '+names.join(', '):''}`));
      }
    }
  }
}
$('create').onclick = () => act(async () => { const {id} = await rpc('create'); const link = new URL(location.href); link.searchParams.set('room',id); location.assign(link.href); });
$('guestTab').onclick = () => { const url=new URL(location.href); url.searchParams.set('guest','1'); window.open(url.href,'_blank','noopener'); };
$('copy').onclick = async () => { try { await navigator.clipboard.writeText(location.href); say('Invite link copied.'); } catch { say('Copy the room URL from your address bar.'); } };
$('advance').onclick = () => { const next = state.phase==='submit'?'vote':'reveal'; if (confirm(next==='vote'?'Close submissions for everyone?':'Close voting and reveal all names and picks, even if some votes are missing?')) act(()=>rpc(next).then(()=> 'Phase updated.')); };
$('form').onsubmit = e => { e.preventDefault(); const fields = Object.fromEntries(new FormData(e.target)); act(async () => { await rpc('submit',fields); e.target.reset(); return 'Pair submitted.'; }); };
(async function start() {
  $('welcome').hidden = !!room;
  try {
    const {url,key} = window.GAME_CONFIG;
    if (!url && !key) {
      $('mode').hidden=false;
      testRpc=await window.testRoom(room);
    } else {
    if (!window.supabase) throw Error('Could not load the database client. Check your connection and reload.');
    db = window.supabase.createClient(url,key);
    const session = await db.auth.getSession(); if (session.error) throw session.error;
    if (!session.data.session) { const login = await db.auth.signInAnonymously(); if (login.error) throw login.error; }
    }
    if (!room) { $('create').disabled=false; return; }
    async function poll() {
      try { if (!busy && !document.hidden) await refresh(); }
      catch (err) { if (!busy) say('Sync paused: '+err.message); }
      finally { setTimeout(poll,3500); }
    }
    await poll();
  } catch (err) { say(err.message || 'Could not connect. Reload to retry.'); }
})();
