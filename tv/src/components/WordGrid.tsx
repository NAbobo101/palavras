// Tabuleiro: um cartão por palavra da frase. Escondido mostra o número; revelado, a palavra.
//
// Revelar vira o cartão (scaleX 1 -> 0, troca a face, 0 -> 1). No fim da rodada as palavras que
// ninguém pediu viram em cascata, numa cor mais apagada.
import React, {useEffect, useRef, useState} from 'react';
import {Animated, Easing, StyleSheet, Text, View} from 'react-native';
import {colors} from '../theme';

const GAP = 12;

export function gridLayout(n: number, width: number, height: number) {
  const cols = n <= 4 ? n : n <= 8 ? 4 : 5;
  const rows = Math.max(1, Math.ceil(n / cols));
  const w = Math.floor((width - GAP * (cols - 1)) / cols);
  const h = Math.floor(Math.min(92, (height - GAP * (rows - 1)) / rows));
  return {cols, rows, w, h};
}

function fontFor(word: string, w: number, h: number) {
  const len = Math.max(word.length, 3);
  return Math.floor(Math.min(30, h * 0.46, (w - 18) / (0.56 * len)));
}

interface SlotProps {
  index: number;
  word: string | null;
  /** Revelada por um jogador (false = só aparece no fim da rodada). */
  revealed: boolean;
  /** É a que acabou de sair: ganha destaque. */
  isNew: boolean;
  delay: number;
  w: number;
  h: number;
}

function Slot({index, word, revealed, isNew, delay, w, h}: SlotProps) {
  const [face, setFace] = useState<string | null>(word);
  const turn = useRef(new Animated.Value(1)).current; // scaleX

  useEffect(() => {
    if (word && !face) {
      const anim = Animated.sequence([
        Animated.delay(delay),
        Animated.timing(turn, {toValue: 0, duration: 170, easing: Easing.in(Easing.quad), useNativeDriver: true}),
      ]);
      anim.start(({finished}) => {
        if (!finished) return;
        setFace(word);
        Animated.timing(turn, {toValue: 1, duration: 230, easing: Easing.out(Easing.back(1.6)), useNativeDriver: true}).start();
      });
      return () => anim.stop();
    }
    if (!word && face) {
      setFace(null);
      turn.setValue(1);
    }
    return undefined;
  }, [word]); // eslint-disable-line react-hooks/exhaustive-deps

  const shown = face !== null;
  return (
    <Animated.View
      style={[
        styles.slot,
        {width: w, height: h, transform: [{scaleX: turn}]},
        shown ? (revealed ? styles.open : styles.late) : styles.hidden,
        isNew && shown && styles.fresh,
      ]}>
      {shown ? (
        <Text
          numberOfLines={1}
          style={[styles.word, {fontSize: fontFor(face!, w, h)}, !revealed && styles.lateWord]}>
          {face}
        </Text>
      ) : (
        <Text style={[styles.num, {fontSize: Math.min(34, h * 0.5)}]}>{index + 1}</Text>
      )}
      {shown && <Text style={styles.corner}>{index + 1}</Text>}
    </Animated.View>
  );
}

interface GridProps {
  words: (string | null)[];
  revealed: number[];
  lastRevealed: number | null;
  /** Fim da rodada: destaca as que foram pedidas e vira as demais em cascata. */
  ending: boolean;
  width: number;
  height: number;
  round: number;
}

export function WordGrid({words, revealed, lastRevealed, ending, width, height, round}: GridProps) {
  const {cols, w, h} = gridLayout(words.length, width, height);
  let late = 0;
  const rows: React.ReactNode[] = [];
  for (let start = 0; start < words.length; start += cols) {
    const cells = [];
    for (let i = start; i < Math.min(words.length, start + cols); i++) {
      const wasRevealed = revealed.includes(i);
      const delay = ending && !wasRevealed ? 120 + 70 * late++ : 0;
      cells.push(
        <Slot
          key={`${round}-${i}`}
          index={i}
          word={words[i]}
          revealed={wasRevealed}
          isNew={!ending && i === lastRevealed}
          delay={delay}
          w={w}
          h={h}
        />,
      );
    }
    rows.push(
      <View key={start} style={styles.row}>
        {cells}
      </View>,
    );
  }
  return <View style={[styles.grid, {width, height}]}>{rows}</View>;
}

const styles = StyleSheet.create({
  grid: {justifyContent: 'center'},
  row: {flexDirection: 'row', justifyContent: 'center', gap: GAP, marginBottom: GAP},
  slot: {borderRadius: 12, alignItems: 'center', justifyContent: 'center', borderWidth: 2},
  hidden: {backgroundColor: colors.panel2, borderColor: colors.panel2},
  open: {backgroundColor: colors.panel, borderColor: colors.line},
  late: {backgroundColor: colors.bg, borderColor: colors.line},
  fresh: {borderColor: colors.accent, borderWidth: 3},
  num: {color: colors.muted, fontWeight: 'bold'},
  word: {color: colors.text, fontWeight: 'bold', paddingHorizontal: 8},
  lateWord: {color: colors.muted, fontWeight: 'normal'},
  corner: {position: 'absolute', top: 3, left: 8, fontSize: 11, color: colors.muted},
});
