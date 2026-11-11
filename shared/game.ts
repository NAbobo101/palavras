// Regras do jogo, sem I/O: (estado, comando) -> estado.
//
// A TV guarda o estado e aplica os comandos que o celular do operador manda. O mesmo código roda
// na TV (Metro), no servidor de desenvolvimento e nos testes (Node).

export type Difficulty = 'facil' | 'medio' | 'dificil';
export const DIFFICULTIES: Difficulty[] = ['facil', 'medio', 'dificil'];

export interface Question {
  q: string;
  a: string;
  difficulty?: Difficulty;
  /** Nome do tema de origem (só nas perguntas do tema misturado). */
  theme?: string;
}

export interface Pack {
  id: string;
  name: string;
  description?: string;
  questions: Question[];
  /** Tema misturado: o sorteio alterna entre os temas de origem (Question.theme). */
  mixed?: boolean;
}

export interface PackInfo {
  id: string;
  name: string;
  description?: string;
  count: number;
}

import {guessMatches} from './match.ts';

/**
 * Quem julga o palpite.
 * - operator: o operador vê a frase e a resposta e toca Acertou/Errou.
 * - typed: o operador digita o palpite e a TV confere (shared/match.ts). O celular dele não vê a
 *   frase escondida nem a resposta, então ele também pode jogar.
 */
export type Judge = 'operator' | 'typed';

/** Último palpite digitado (modo typed). text vazio = o jogador passou a vez. */
export interface Guess {
  player: number;
  text: string;
  correct: boolean;
}

export type Phase = 'lobby' | 'choosing' | 'guessing' | 'roundEnd' | 'gameEnd';

export interface Player {
  name: string;
  score: number;
}

export interface GameState {
  phase: Phase;
  players: Player[];
  /** Índice do jogador da vez. */
  turn: number;
  /** Quem abriu a rodada atual; a próxima começa no seguinte. */
  roundStarter: number;
  packId: string;
  packName: string;
  /** Perguntas desta partida, já embaralhadas. Nunca sai da TV inteiro. */
  deck: Question[];
  /** Índice da pergunta atual no deck. */
  round: number;
  words: string[];
  answer: string;
  /** Índices revelados, na ordem em que foram pedidos. */
  revealed: number[];
  lastRevealed: number | null;
  roundWinner: number | null;
  /** Pontos dados no último acerto (para a comemoração). */
  lastPoints: number;
  judge: Judge;
  lastGuess: Guess | null;
}

export type Command =
  | {type: 'setup'; players: string[]; packId: string; rounds?: number; judge?: Judge}
  | {type: 'reveal'; index: number}
  | {type: 'correct'}
  | {type: 'wrong'}
  /** Modo typed: o palpite digitado pelo operador. */
  | {type: 'guess'; text: string}
  | {type: 'skip'}
  | {type: 'nextRound'}
  | {type: 'endGame'}
  | {type: 'newGame'};

export interface Ctx {
  packs: Record<string, Pack>;
  /** Número em [0, 1). Injetado para os testes serem determinísticos. */
  random: () => number;
}

export type Result = {ok: true; state: GameState} | {ok: false; error: string; state: GameState};

export const MIN_PLAYERS = 2;
export const MAX_PLAYERS = 8;
export const MIN_WORDS = 3;
/** Cabe numa grade de 5 x 5 na TV. Os temas do João têm frases de 15 a 23 palavras. */
export const MAX_WORDS = 24;
export const MAX_NAME = 16;
export const MAX_GUESS = 60;

export function initialState(): GameState {
  return {
    phase: 'lobby',
    players: [],
    turn: 0,
    roundStarter: 0,
    packId: '',
    packName: '',
    deck: [],
    round: 0,
    words: [],
    answer: '',
    revealed: [],
    lastRevealed: null,
    roundWinner: null,
    lastPoints: 0,
    judge: 'operator',
    lastGuess: null,
  };
}

export function splitWords(q: string): string[] {
  return q.trim().split(/\s+/).filter(Boolean);
}

/**
 * Quanto vale um acerto agora.
 *
 * O palpite que vem depois da k-ésima palavra revelada vale N - k + 1. Escolhendo, a próxima
 * revelação é a (revelados + 1)ª; dando palpite, é a que acabou de sair.
 */
export function currentValue(s: GameState): number {
  const n = s.words.length;
  if (n === 0) return 0;
  if (s.phase === 'guessing') return n - s.revealed.length + 1;
  if (s.phase === 'choosing') return n - s.revealed.length;
  return 0;
}

export function cleanName(raw: string): string {
  return raw.replace(/\s+/g, ' ').trim().slice(0, MAX_NAME);
}

function shuffle<T>(list: T[], random: () => number): T[] {
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) {
    const j = Math.floor(random() * (i + 1));
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Baralho do tema misturado: embaralha cada tema e vai tirando uma pergunta de cada, em ordem
 * sorteada a cada volta. Em qualquer trecho do começo, os temas aparecem em número parecido, e o
 * mesmo tema não vem duas vezes seguidas enquanto houver outro disponível.
 */
export function mixThemes(questions: Question[], random: () => number): Question[] {
  const groups = new Map<string, Question[]>();
  for (const q of questions) {
    const key = q.theme ?? '';
    const g = groups.get(key);
    if (g) g.push(q);
    else groups.set(key, [q]);
  }
  const queues = [...groups.values()].map(g => shuffle(g, random));
  const out: Question[] = [];
  for (;;) {
    const order = shuffle(queues.filter(q => q.length > 0), random);
    if (order.length === 0) break;
    // Vira de volta sem repetir o último tema da volta anterior.
    if (order.length > 1 && out.length && order[0][0].theme === out[out.length - 1].theme) {
      [order[0], order[1]] = [order[1], order[0]];
    }
    for (const q of order) out.push(q.pop()!);
  }
  return out;
}

function startRound(s: GameState, round: number, starter: number): GameState {
  const question = s.deck[round];
  return {
    ...s,
    phase: 'choosing',
    round,
    roundStarter: starter,
    turn: starter,
    words: splitWords(question.q),
    answer: question.a,
    revealed: [],
    lastRevealed: null,
    roundWinner: null,
    lastPoints: 0,
    lastGuess: null,
  };
}

function endRound(s: GameState, winner: number | null, points: number): GameState {
  return {...s, phase: 'roundEnd', roundWinner: winner, lastPoints: points};
}

/** Acerto do jogador da vez: ganha o valor atual e a rodada termina. */
function scoreTurn(s: GameState): GameState {
  const points = currentValue(s);
  const players = s.players.map((p, i) => (i === s.turn ? {...p, score: p.score + points} : p));
  return endRound({...s, players}, s.turn, points);
}

/** Erro: passa a vez; com todas as palavras à mostra, a rodada termina sem pontos. */
function missTurn(s: GameState): GameState {
  if (s.revealed.length >= s.words.length) return endRound(s, null, 0);
  return {...s, phase: 'choosing', turn: (s.turn + 1) % s.players.length};
}

const fail = (state: GameState, error: string): Result => ({ok: false, error, state});
const ok = (state: GameState): Result => ({ok: true, state});

export function reduce(s: GameState, cmd: Command, ctx: Ctx): Result {
  switch (cmd.type) {
    case 'setup': {
      if (s.phase !== 'lobby') return fail(s, 'A partida já começou.');
      const names = (Array.isArray(cmd.players) ? cmd.players : []).map(n => cleanName(String(n)));
      if (names.some(n => !n)) return fail(s, 'Todo jogador precisa de um nome.');
      if (names.length < MIN_PLAYERS) return fail(s, `São precisos pelo menos ${MIN_PLAYERS} jogadores.`);
      if (names.length > MAX_PLAYERS) return fail(s, `No máximo ${MAX_PLAYERS} jogadores.`);
      const seen = new Set(names.map(n => n.toLocaleLowerCase('pt-BR')));
      if (seen.size !== names.length) return fail(s, 'Há nomes repetidos.');
      const pack = ctx.packs[cmd.packId];
      if (!pack || pack.questions.length === 0) return fail(s, 'Pacote de perguntas não encontrado.');
      const total = pack.questions.length;
      const rounds = Math.max(1, Math.min(total, Math.floor(Number(cmd.rounds) || total)));
      const deck = (pack.mixed ? mixThemes(pack.questions, ctx.random) : shuffle(pack.questions, ctx.random)).slice(0, rounds);
      const base: GameState = {
        ...initialState(),
        players: names.map(name => ({name, score: 0})),
        packId: pack.id,
        packName: pack.name,
        deck,
        judge: cmd.judge === 'typed' ? 'typed' : 'operator',
      };
      return ok(startRound(base, 0, 0));
    }

    case 'reveal': {
      if (s.phase !== 'choosing') return fail(s, 'Agora não é hora de revelar.');
      const i = cmd.index;
      if (!Number.isInteger(i) || i < 0 || i >= s.words.length) return fail(s, 'Palavra inexistente.');
      if (s.revealed.includes(i)) return fail(s, `A palavra ${i + 1} já foi revelada.`);
      return ok({...s, phase: 'guessing', revealed: [...s.revealed, i], lastRevealed: i, lastGuess: null});
    }

    case 'correct': {
      if (s.phase !== 'guessing') return fail(s, 'Ninguém está dando palpite agora.');
      if (s.judge === 'typed') return fail(s, 'Neste modo, digite o palpite: a TV confere.');
      return ok(scoreTurn(s));
    }

    case 'wrong': {
      // No modo typed, é "passar a vez" sem palpite.
      if (s.phase !== 'guessing') return fail(s, 'Ninguém está dando palpite agora.');
      const passed = s.judge === 'typed' ? {...s, lastGuess: {player: s.turn, text: '', correct: false}} : s;
      return ok(missTurn(passed));
    }

    case 'guess': {
      if (s.phase !== 'guessing') return fail(s, 'Ninguém está dando palpite agora.');
      if (s.judge !== 'typed') return fail(s, 'Neste modo, o operador toca Acertou ou Errou.');
      const text = (typeof cmd.text === 'string' ? cmd.text : '').replace(/\s+/g, ' ').trim().slice(0, MAX_GUESS);
      if (!text) return fail(s, 'Digite o palpite.');
      const correct = guessMatches(text, s.answer);
      const judged = {...s, lastGuess: {player: s.turn, text, correct}};
      return ok(correct ? scoreTurn(judged) : missTurn(judged));
    }

    case 'skip': {
      if (s.phase !== 'choosing' && s.phase !== 'guessing') return fail(s, 'Não há rodada em andamento.');
      return ok(endRound(s, null, 0));
    }

    case 'nextRound': {
      if (s.phase !== 'roundEnd') return fail(s, 'A rodada ainda não terminou.');
      if (s.round + 1 >= s.deck.length) return ok({...s, phase: 'gameEnd'});
      return ok(startRound(s, s.round + 1, (s.roundStarter + 1) % s.players.length));
    }

    case 'endGame': {
      if (s.phase === 'lobby' || s.phase === 'gameEnd') return fail(s, 'Não há partida em andamento.');
      return ok({...s, phase: 'gameEnd'});
    }

    case 'newGame': {
      // Mantém os nomes para o celular já trazer preenchido.
      return ok({...initialState(), players: s.players.map(p => ({name: p.name, score: 0}))});
    }

    default:
      return fail(s, 'Comando desconhecido.');
  }
}

// ------------------------------------------------------------------ o que cada tela pode ver

export type Role = 'operator' | 'viewer';

export interface View {
  phase: Phase;
  players: Player[];
  turn: number;
  packId: string;
  packName: string;
  /** Tema da pergunta atual, quando o pacote é o misturado. */
  theme: string | null;
  /** 1 a totalRounds. */
  round: number;
  totalRounds: number;
  /** null = escondida. */
  words: (string | null)[];
  answer: string | null;
  revealed: number[];
  lastRevealed: number | null;
  roundWinner: number | null;
  lastPoints: number;
  value: number;
  judge: Judge;
  lastGuess: Guess | null;
}

/**
 * O operador vê tudo da rodada atual (é ele quem julga o palpite). Quem só assiste, inclusive a TV,
 * vê as palavras reveladas e a resposta só no fim da rodada: um jogador que escaneie o QR não
 * descobre nada antes da hora. Perguntas futuras nunca saem.
 */
export function viewFor(s: GameState, role: Role): View {
  // No modo typed o operador também joga: vê só o que a TV mostra.
  const open = (role === 'operator' && s.judge === 'operator') || s.phase === 'roundEnd' || s.phase === 'gameEnd';
  return {
    phase: s.phase,
    players: s.players.map(p => ({...p})),
    turn: s.turn,
    packId: s.packId,
    packName: s.packName,
    theme: (s.words.length && s.deck[s.round]?.theme) || null,
    round: s.deck.length ? s.round + 1 : 0,
    totalRounds: s.deck.length,
    words: s.words.map((w, i) => (open || s.revealed.includes(i) ? w : null)),
    answer: open && s.words.length ? s.answer : null,
    revealed: s.revealed.slice(),
    lastRevealed: s.lastRevealed,
    roundWinner: s.roundWinner,
    lastPoints: s.lastPoints,
    value: currentValue(s),
    judge: s.judge,
    lastGuess: s.lastGuess ? {...s.lastGuess} : null,
  };
}

/** Classificação: maior pontuação primeiro; empate mantém a ordem de jogo. */
export function ranking(players: Player[]): {name: string; score: number; place: number}[] {
  const sorted = players.map((p, i) => ({...p, i})).sort((a, b) => b.score - a.score || a.i - b.i);
  let place = 0;
  let last = Number.NaN;
  return sorted.map((p, k) => {
    if (p.score !== last) {
      place = k + 1;
      last = p.score;
    }
    return {name: p.name, score: p.score, place};
  });
}
