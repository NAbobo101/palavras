// A rodada inteira (escolha, palpite e fim) numa tela só: o tabuleiro continua montado entre as
// fases, então a palavra revelada vira na hora e, no fim, as restantes viram em cascata.
import React, {useEffect, useRef} from 'react';
import {Animated, Easing, StyleSheet, Text, View} from 'react-native';
import type {View as GameView} from '../../../shared/game.ts';
import {Scoreboard} from '../components/Scoreboard';
import {WordGrid} from '../components/WordGrid';
import {colors, PAD, SCREEN} from '../theme';

const pts = (n: number) => `${n} ${n === 1 ? 'ponto' : 'pontos'}`;

/** Modo em que a TV confere: o que o jogador anterior chutou (ou que ele passou). */
function missedGuess(v: GameView): string | null {
  const g = v.lastGuess;
  if (!g || g.correct) return null;
  const who = v.players[g.player]?.name ?? '';
  return g.text ? `${who} chutou “${g.text}” e errou` : `${who} passou a vez`;
}

function useBump(key: unknown) {
  const v = useRef(new Animated.Value(1)).current;
  useEffect(() => {
    v.setValue(1.25);
    Animated.spring(v, {toValue: 1, friction: 4, useNativeDriver: true}).start();
  }, [key]); // eslint-disable-line react-hooks/exhaustive-deps
  return v;
}

function ValueBadge({value}: {value: number}) {
  const scale = useBump(value);
  return (
    <Animated.View style={[styles.badge, {transform: [{scale}]}]}>
      <Text style={styles.badgeLabel}>VALE</Text>
      <Text style={styles.badgeValue}>{value}</Text>
    </Animated.View>
  );
}

/**
 * "Fulano, qual é a resposta?" pulsa 3 vezes e para.
 * Medido na TV: cada ciclo de animação nativa abre e fecha um cliente de display ("Display
 * created/destroy" no log, 18 vezes em 12 s com o laço infinito). Laço sem fim, nunca.
 */
function GuessPrompt({name}: {name: string}) {
  const v = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, {toValue: 1, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: true}),
        Animated.timing(v, {toValue: 0, duration: 650, easing: Easing.inOut(Easing.quad), useNativeDriver: true}),
      ]),
      {iterations: 3},
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  const scale = v.interpolate({inputRange: [0, 1], outputRange: [1, 1.06]});
  return (
    <Animated.Text style={[styles.line1, {transform: [{scale}]}]}>
      <Text style={styles.name}>{name}</Text>, qual é a resposta?
    </Animated.Text>
  );
}

function Result({v}: {v: GameView}) {
  const scale = useBump(v.round);
  const w = v.roundWinner;
  return (
    <Animated.View style={{alignItems: 'center', transform: [{scale}]}}>
      {w === null ? (
        <Text style={[styles.line1, {color: colors.muted}]}>Ninguém acertou</Text>
      ) : (
        <Text style={[styles.line1, {color: colors.ok}]}>
          {v.players[w].name} acertou! +{pts(v.lastPoints)}
        </Text>
      )}
      <Text style={styles.answer}>
        <Text style={styles.answerLabel}>Resposta: </Text>
        {v.answer}
      </Text>
    </Animated.View>
  );
}

// Alturas fixas: o tabuleiro não pula quando a fase muda.
const HUD_H = 40;
const PROMPT_H = 84;
const SCORES_H = 46;
const V_PAD = 22;
const GRID_H = SCREEN.height - V_PAD * 2 - HUD_H - PROMPT_H - SCORES_H - 24;
const GRID_W = SCREEN.width - PAD * 2;

export function RoundScreen({v}: {v: GameView}) {
  const name = v.players[v.turn]?.name ?? '';
  const ending = v.phase === 'roundEnd';
  return (
    <View style={styles.root}>
      <View style={styles.hud}>
        <Text style={styles.hudText}>
          Rodada {v.round} de {v.totalRounds} · {v.theme ?? v.packName}
        </Text>
        {!ending && <ValueBadge value={v.value} />}
      </View>

      <View style={styles.prompt}>
        {v.phase === 'choosing' && (
          <>
            <Text style={styles.line1}>
              Vez de <Text style={styles.name}>{name}</Text>
            </Text>
            <Text style={styles.line2} numberOfLines={1}>
              {missedGuess(v) ? <Text style={styles.miss}>{missedGuess(v)} · </Text> : null}
              Escolha uma palavra de 1 a {v.words.length}
              {v.revealed.length ? ` · ${v.revealed.length} revelada${v.revealed.length > 1 ? 's' : ''}` : ''}
            </Text>
          </>
        )}
        {v.phase === 'guessing' && (
          <>
            <GuessPrompt name={name} />
            <Text style={styles.line2}>
              Palavra {(v.lastRevealed ?? 0) + 1} revelada · acerto vale {pts(v.value)}
            </Text>
          </>
        )}
        {ending && <Result v={v} />}
      </View>

      <WordGrid
        words={v.words}
        revealed={v.revealed}
        lastRevealed={v.lastRevealed}
        ending={ending}
        width={GRID_W}
        height={GRID_H}
        round={v.round}
      />

      <View style={styles.scores}>
        <Scoreboard players={v.players} turn={ending ? null : v.turn} winner={ending ? v.roundWinner : null} />
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, paddingHorizontal: PAD, paddingVertical: V_PAD},
  hud: {height: HUD_H, flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between'},
  hudText: {color: colors.muted, fontSize: 18},
  badge: {
    flexDirection: 'row',
    alignItems: 'baseline',
    gap: 8,
    backgroundColor: colors.accent,
    borderRadius: 22,
    paddingHorizontal: 18,
    paddingVertical: 4,
  },
  badgeLabel: {color: colors.ink, fontSize: 14, fontWeight: 'bold'},
  badgeValue: {color: colors.ink, fontSize: 26, fontWeight: 'bold'},
  prompt: {height: PROMPT_H, alignItems: 'center', justifyContent: 'center', marginBottom: 12},
  line1: {color: colors.text, fontSize: 34, fontWeight: 'bold', textAlign: 'center'},
  line2: {color: colors.muted, fontSize: 18, marginTop: 4},
  name: {color: colors.accent},
  miss: {color: colors.bad},
  answer: {color: colors.accent, fontSize: 30, fontWeight: 'bold', marginTop: 4},
  answerLabel: {color: colors.muted, fontSize: 20, fontWeight: 'normal'},
  scores: {height: SCORES_H, marginTop: 12, justifyContent: 'center'},
});
