// Qual efeito tocar ao passar de uma visão da partida para a seguinte. Puro (testado em Node).
import type {View} from './game.ts';

export type SfxName = 'flip' | 'guess' | 'correct' | 'wrong' | 'fanfare';

/** Os que a TV de fato toca (sfxFor nunca devolve 'guess'): um player para cada. */
export const SFX_NAMES: SfxName[] = ['flip', 'wrong', 'correct', 'fanfare'];

export function sfxFor(prev: View | null, next: View): SfxName | null {
  if (!prev) return null; // abertura do app ou reconexão: nada a anunciar
  if (next.phase === 'gameEnd' && prev.phase !== 'gameEnd') return 'fanfare';
  if (prev.phase === 'choosing' && next.phase === 'guessing') return 'flip';
  if (prev.phase === 'guessing' && next.phase === 'choosing') return 'wrong';
  if (prev.phase === 'guessing' && next.phase === 'roundEnd') return next.roundWinner === null ? 'wrong' : 'correct';
  return null;
}
