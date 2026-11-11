// Página do celular: o controle da partida.
//
// Uma função render() redesenha a tela inteira a cada mudança (poucas telas, DOM pequeno). Os
// toques são tratados por delegação: cada botão tem data-act.
import './style.css';
import {Connection, load, save} from './net.ts';
import type {NetState} from './net.ts';
import {MAX_GUESS, MAX_NAME, MAX_PLAYERS, MIN_PLAYERS, cleanName, ranking} from '../../shared/game.ts';
import type {Command, Judge, PackInfo, View} from '../../shared/game.ts';

const app = document.getElementById('app')!;

// ---------------------------------------------------------------- rascunho da partida (só no celular)

interface Draft {
  players: string[];
  packId: string;
  rounds: number; // 0 = todas
  judge: Judge;
}

function loadDraft(): Draft {
  try {
    const d = JSON.parse(load('palavras:draft') ?? '{}');
    return {
      players: Array.isArray(d.players) ? d.players.map(String).slice(0, MAX_PLAYERS) : [],
      packId: typeof d.packId === 'string' ? d.packId : '',
      rounds: Number(d.rounds) || 10,
      judge: d.judge === 'typed' ? 'typed' : 'operator',
    };
  } catch {
    return {players: [], packId: '', rounds: 10, judge: 'operator'};
  }
}

let draft = loadDraft();
const saveDraft = () => save('palavras:draft', JSON.stringify(draft));

// Confirmação em dois toques (sem confirm(), que trava a página em alguns navegadores).
let confirming: string | null = null;
let confirmTimer: ReturnType<typeof setTimeout> | null = null;
let localError: string | null = null;

// ---------------------------------------------------------------- conexão (a página vem da própria TV)

const conn = new Connection();
conn.onChange = render;

// ---------------------------------------------------------------- utilidades de HTML

const esc = (s: string) =>
  s.replace(/[&<>"']/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'})[c]!);

const pts = (n: number) => `${n} ${n === 1 ? 'ponto' : 'pontos'}`;

function button(act: string, label: string, cls = '', opts: {disabled?: boolean; data?: Record<string, string | number>; confirm?: boolean} = {}) {
  const key = act + JSON.stringify(opts.data ?? {});
  const asking = opts.confirm && confirming === key;
  const data = Object.entries(opts.data ?? {})
    .map(([k, v]) => ` data-${k}="${esc(String(v))}"`)
    .join('');
  return `<button class="${cls}${asking ? ' asking' : ''}" data-act="${act}"${data}${opts.confirm ? ' data-confirm="1"' : ''}${
    opts.disabled ? ' disabled' : ''
  }>${asking ? 'Toque de novo para confirmar' : label}</button>`;
}

function scoreboard(v: View, highlight = -1) {
  if (!v.players.length) return '';
  return `<ol class="scores">${v.players
    .map(
      (p, i) =>
        `<li class="${i === v.turn && (v.phase === 'choosing' || v.phase === 'guessing') ? 'turn' : ''}${
          i === highlight ? ' win' : ''
        }"><span>${esc(p.name)}</span><b>${p.score}</b></li>`,
    )
    .join('')}</ol>`;
}

function hud(v: View) {
  return `<div class="hud"><span>Rodada ${v.round} de ${v.totalRounds}${v.theme ? ` · ${esc(v.theme)}` : ''}</span><span class="value">vale <b>${pts(v.value)}</b></span></div>`;
}

function phrase(v: View) {
  return `<p class="phrase">${v.words
    .map((w, i) => `<span class="${v.revealed.includes(i) ? 'rev' : ''}">${esc(w ?? '___')}</span>`)
    .join(' ')}</p>`;
}

// ---------------------------------------------------------------- telas

function screenDenied(message: string) {
  return `<main class="center">
    <h1>Palavras</h1>
    <p class="warn">${esc(message)}</p>
    ${button('reload', 'Tentar de novo', 'primary')}
  </main>`;
}

function screenConnecting() {
  return `<main class="center"><div class="spinner"></div><p>Conectando à TV…</p>
    <p class="muted">Confira se o celular está no mesmo Wi-Fi da TV.</p></main>`;
}

function screenLobby(s: NetState, busy: boolean) {
  const v = s.view!;
  if (!draft.players.length && v.players.length) draft.players = v.players.map(p => p.name);
  const packs = s.packs;
  if (!packs.some(p => p.id === draft.packId) && packs.length) draft.packId = packs[0].id;
  const pack = packs.find(p => p.id === draft.packId);
  const n = draft.players.length;
  const problem =
    n < MIN_PLAYERS
      ? `Adicione pelo menos ${MIN_PLAYERS} jogadores.`
      : !pack
        ? 'Escolha um tema.'
        : '';

  const players = draft.players
    .map(
      (name, i) => `<li><span class="num">${i + 1}</span><span class="name">${esc(name)}</span>
        ${button('up', '↑', 'icon', {data: {i}, disabled: i === 0})}
        ${button('down', '↓', 'icon', {data: {i}, disabled: i === n - 1})}
        ${button('remove', '✕', 'icon', {data: {i}})}</li>`,
    )
    .join('');

  const roundOptions = pack ? [...new Set([5, 10].filter(r => r < pack.count))] : [];
  const rounds = (r: number, label: string) =>
    button('rounds', label, `chip${(draft.rounds || 0) === r || (r === 0 && pack && draft.rounds >= pack.count) ? ' on' : ''}`, {data: {r}});

  return `<main>
    <h1>Nova partida</h1>
    <section>
      <h2>Jogadores <small>na ordem de jogo</small></h2>
      <ol class="players">${players}</ol>
      ${
        n < MAX_PLAYERS
          ? `<form data-form="add" class="add">
              <input id="newName" maxlength="${MAX_NAME}" autocomplete="off" enterkeyhint="done" placeholder="Nome do jogador">
              <button class="secondary">Adicionar</button>
            </form>`
          : `<p class="muted">Máximo de ${MAX_PLAYERS} jogadores.</p>`
      }
    </section>
    <section>
      <h2>Tema</h2>
      <div class="packs">${packs
        .map(
          (p: PackInfo) => `<button class="pack${p.id === draft.packId ? ' on' : ''}" data-act="pack" data-id="${esc(p.id)}">
            <b>${esc(p.name)}</b><small>${esc(p.description ?? '')}</small><em>${p.count} perguntas</em></button>`,
        )
        .join('')}</div>
    </section>
    ${
      pack
        ? `<section><h2>Rodadas</h2><div class="chips">
            ${roundOptions.map(r => rounds(r, String(r))).join('')}${rounds(0, `Todas (${pack.count})`)}
          </div></section>`
        : ''
    }
    <section>
      <h2>Quem confere o palpite</h2>
      <div class="chips">
        ${button('judge', 'Eu vejo a resposta', `chip${draft.judge === 'operator' ? ' on' : ''}`, {data: {j: 'operator'}})}
        ${button('judge', 'A TV confere', `chip${draft.judge === 'typed' ? ' on' : ''}`, {data: {j: 'typed'}})}
      </div>
      <p class="hint">${
        draft.judge === 'typed'
          ? 'Você digita o palpite de cada jogador e a TV diz se acertou. Este celular não mostra a frase nem a resposta: você também pode jogar.'
          : 'Você vê a frase inteira e a resposta, e toca Acertou ou Errou.'
      }</p>
    </section>
    <div class="footer">
      ${problem ? `<p class="muted">${problem}</p>` : ''}
      ${button('start', 'Começar partida', 'primary big', {disabled: !!problem || busy})}
    </div>
  </main>`;
}

function screenChoosing(v: View, busy: boolean) {
  const name = esc(v.players[v.turn]?.name ?? '');
  const grid = v.words
    .map((w, i) => {
      const done = v.revealed.includes(i);
      return `<button class="slot${done ? ' done' : ''}" data-act="reveal" data-i="${i}"${done || busy ? ' disabled' : ''}>
        <b>${i + 1}</b>${done ? `<small>${esc(w ?? '')}</small>` : ''}</button>`;
    })
    .join('');
  return `<main>
    ${hud(v)}
    ${guessBanner(v)}
    <div class="turn">Vez de <b>${name}</b></div>
    <p class="hint">Toque no número da palavra que ${name} pediu.</p>
    <div class="grid${v.words.length > 12 ? ' many' : ''}">${grid}</div>
    ${scoreboard(v)}
    <details class="more" data-key="opcoes"><summary>Mais opções</summary>
      ${button('skip', 'Pular esta pergunta (ninguém pontua)', 'secondary', {confirm: true, disabled: busy})}
      ${button('end', 'Encerrar a partida', 'danger', {confirm: true, disabled: busy})}
    </details>
  </main>`;
}

/** Resultado do último palpite digitado (modo em que a TV confere). */
function guessBanner(v: View) {
  const g = v.lastGuess;
  if (v.judge !== 'typed' || !g) return '';
  const who = esc(v.players[g.player]?.name ?? '');
  if (!g.text) return `<div class="result none">${who} passou a vez</div>`;
  return g.correct
    ? `<div class="result win">“${esc(g.text)}”: <b>acertou!</b></div>`
    : `<div class="result lose">“${esc(g.text)}”: <b>errou</b> (${who})</div>`;
}

function screenGuessingTyped(v: View, busy: boolean) {
  const name = esc(v.players[v.turn]?.name ?? '');
  const i = v.lastRevealed ?? 0;
  const last = v.revealed.length >= v.words.length;
  return `<main>
    ${hud(v)}
    <div class="turn"><b>${name}</b> dá o palpite</div>
    <p class="revealed">Palavra ${i + 1}: <b>${esc(v.words[i] ?? '')}</b></p>
    ${phrase(v)}
    <form data-form="guess" class="add guess">
      <input id="guess" maxlength="${MAX_GUESS}" autocomplete="off" autocapitalize="off" spellcheck="false" enterkeyhint="send"
        placeholder="O que ${name} respondeu?"${busy ? ' disabled' : ''}>
      <button class="primary"${busy ? ' disabled' : ''}>Conferir</button>
    </form>
    <p class="hint">Vale acerto com a maior parte das palavras da resposta; acento e maiúscula não importam.</p>
    ${last ? '<p class="hint">Era a última palavra: se errar, a rodada termina sem pontos.</p>' : ''}
    ${button('wrong', `Passar a vez (sem palpite)`, 'secondary', {confirm: true, disabled: busy})}
  </main>`;
}

function screenGuessing(v: View, busy: boolean) {
  if (v.judge === 'typed') return screenGuessingTyped(v, busy);
  const name = esc(v.players[v.turn]?.name ?? '');
  const i = v.lastRevealed ?? 0;
  const last = v.revealed.length >= v.words.length;
  return `<main>
    ${hud(v)}
    <div class="turn"><b>${name}</b> dá o palpite</div>
    <p class="revealed">Palavra ${i + 1}: <b>${esc(v.words[i] ?? '')}</b></p>
    <div class="answer"><small>Resposta certa</small><div>${esc(v.answer ?? '')}</div></div>
    <div class="judge">
      ${button('correct', `Acertou<small>+${pts(v.value)}</small>`, 'ok', {disabled: busy})}
      ${button('wrong', `Errou<small>${last ? 'ninguém pontua' : 'passa a vez'}</small>`, 'bad', {disabled: busy})}
    </div>
    ${last ? '<p class="hint">Era a última palavra: se errar, a rodada termina sem pontos.</p>' : ''}
    <details class="more" data-key="frase"><summary>Ver a frase inteira</summary>${phrase(v)}</details>
  </main>`;
}

function screenRoundEnd(v: View, busy: boolean) {
  const w = v.roundWinner;
  const lastRound = v.round >= v.totalRounds;
  return `<main>
    <div class="result ${w === null ? 'none' : 'win'}">${
      w === null ? 'Ninguém pontuou' : `<b>${esc(v.players[w].name)}</b> acertou! +${pts(v.lastPoints)}`
    }</div>
    ${v.judge === 'typed' && v.lastGuess?.text ? `<p class="hint center">Último palpite: “${esc(v.lastGuess.text)}”</p>` : ''}
    <div class="answer"><small>Resposta</small><div>${esc(v.answer ?? '')}</div></div>
    ${phrase(v)}
    ${scoreboard(v, w ?? -1)}
    <div class="footer">
      ${button('next', lastRound ? 'Ver resultado final' : `Próxima rodada (${v.round + 1} de ${v.totalRounds})`, 'primary big', {disabled: busy})}
      ${lastRound ? '' : button('end', 'Encerrar a partida', 'link', {confirm: true, disabled: busy})}
    </div>
  </main>`;
}

function screenGameEnd(v: View, busy: boolean) {
  const r = ranking(v.players);
  return `<main>
    <h1>Fim de jogo</h1>
    <ol class="ranking">${r
      .map(p => `<li class="p${p.place}"><span class="place">${p.place}º</span><span>${esc(p.name)}</span><b>${p.score}</b></li>`)
      .join('')}</ol>
    <div class="footer">${button('newGame', 'Nova partida', 'primary big', {disabled: busy})}</div>
  </main>`;
}

function screenViewer(v: View) {
  const what: Record<string, string> = {
    lobby: 'A partida ainda vai começar.',
    choosing: `Vez de ${esc(v.players[v.turn]?.name ?? '')}.`,
    guessing: `${esc(v.players[v.turn]?.name ?? '')} está dando o palpite.`,
    roundEnd: 'Fim da rodada.',
    gameEnd: 'Fim de jogo.',
  };
  return `<main>
    <p class="banner">Você está assistindo. Outro celular controla a partida.</p>
    ${v.phase !== 'lobby' && v.phase !== 'gameEnd' ? hud(v) : ''}
    <p class="turn">${what[v.phase]}</p>
    ${v.words.length ? phrase(v) : ''}
    ${scoreboard(v)}
  </main>`;
}

// ---------------------------------------------------------------- render

function body(): string {
  const s = conn.state;
  if (s.status === 'denied') return screenDenied(s.deniedReason ?? 'A TV recusou a conexão.');
  if (!s.view || !s.role) return screenConnecting();
  const v = s.view;
  const busy = !!s.pending || s.status !== 'online';
  if (s.role === 'viewer') return screenViewer(v);
  switch (v.phase) {
    case 'lobby':
      return screenLobby(s, busy);
    case 'choosing':
      return screenChoosing(v, busy);
    case 'guessing':
      return screenGuessing(v, busy);
    case 'roundEnd':
      return screenRoundEnd(v, busy);
    case 'gameEnd':
      return screenGameEnd(v, busy);
  }
}

function render() {
  // Preserva o campo em edição (o redesenho troca os elementos).
  const active = document.activeElement as HTMLInputElement | null;
  const keep = active?.id && active.tagName === 'INPUT' ? {id: active.id, value: active.value, start: active.selectionStart} : null;

  // Menus <details> abertos continuam abertos (senão o 1º toque de uma confirmação fecha o menu).
  const openMenus = new Set([...document.querySelectorAll<HTMLDetailsElement>('details[data-key]')].filter(d => d.open).map(d => d.dataset.key));

  const s = conn.state;
  const status =
    s.status !== 'denied'
      ? `<header><span class="dot ${s.status}"></span>${
          s.status === 'online' ? 'Conectado à TV' : s.status === 'offline' ? 'Reconectando…' : 'Conectando…'
        }${s.role === 'operator' ? '<span class="role">operador</span>' : ''}</header>`
      : '';
  const error = localError ?? s.error;
  app.innerHTML = status + body() + (error ? `<div class="toast">${esc(error)}</div>` : '');
  for (const d of document.querySelectorAll<HTMLDetailsElement>('details[data-key]')) if (openMenus.has(d.dataset.key)) d.open = true;

  if (keep) {
    const el = document.getElementById(keep.id) as HTMLInputElement | null;
    if (el) {
      el.value = keep.value;
      el.focus();
      if (keep.start !== null) el.setSelectionRange(keep.start, keep.start);
    }
  }
}

function flash(msg: string) {
  localError = msg;
  render();
  setTimeout(() => {
    localError = null;
    render();
  }, 3000);
}

// ---------------------------------------------------------------- ações

function send(cmd: Command) {
  if (conn.send(cmd)) navigator.vibrate?.(25);
}

function addPlayer() {
  const input = document.getElementById('newName') as HTMLInputElement | null;
  const name = cleanName(input?.value ?? '');
  if (!name) return;
  if (draft.players.some(p => p.toLocaleLowerCase('pt-BR') === name.toLocaleLowerCase('pt-BR'))) {
    flash(`Já existe um jogador chamado ${name}.`);
    return;
  }
  draft.players.push(name);
  saveDraft();
  if (input) input.value = '';
  render();
}

app.addEventListener('submit', e => {
  e.preventDefault();
  const form = (e.target as HTMLElement).dataset.form;
  if (form === 'add') addPlayer();
  if (form === 'guess') {
    const input = document.getElementById('guess') as HTMLInputElement | null;
    const text = input?.value.trim() ?? '';
    if (!text) return flash('Digite o palpite.');
    send({type: 'guess', text});
  }
});

app.addEventListener('click', e => {
  const el = (e.target as HTMLElement).closest<HTMLElement>('[data-act]');
  if (!el || (el as HTMLButtonElement).disabled) return;
  const act = el.dataset.act!;
  const i = Number(el.dataset.i);

  if (el.dataset.confirm) {
    const key = act + JSON.stringify({});
    if (confirming !== key) {
      confirming = key;
      if (confirmTimer) clearTimeout(confirmTimer);
      confirmTimer = setTimeout(() => {
        confirming = null;
        render();
      }, 3000);
      render();
      return;
    }
    confirming = null;
  }

  switch (act) {
    case 'up':
    case 'down': {
      const j = act === 'up' ? i - 1 : i + 1;
      [draft.players[i], draft.players[j]] = [draft.players[j], draft.players[i]];
      saveDraft();
      render();
      break;
    }
    case 'remove':
      draft.players.splice(i, 1);
      saveDraft();
      render();
      break;
    case 'pack':
      draft.packId = el.dataset.id!;
      saveDraft();
      render();
      break;
    case 'judge':
      draft.judge = el.dataset.j === 'typed' ? 'typed' : 'operator';
      saveDraft();
      render();
      break;
    case 'rounds':
      draft.rounds = Number(el.dataset.r);
      saveDraft();
      render();
      break;
    case 'start':
      send({type: 'setup', players: draft.players, packId: draft.packId, rounds: draft.rounds || undefined, judge: draft.judge});
      break;
    case 'reveal':
      send({type: 'reveal', index: i});
      break;
    case 'correct':
      send({type: 'correct'});
      break;
    case 'wrong':
      send({type: 'wrong'});
      break;
    case 'skip':
      send({type: 'skip'});
      break;
    case 'next':
      send({type: 'nextRound'});
      break;
    case 'end':
      send({type: 'endGame'});
      break;
    case 'newGame':
      send({type: 'newGame'});
      break;
    case 'reload':
      location.reload();
      break;
  }
});

conn.start();
render();
