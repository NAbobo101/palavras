import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import type {Player} from '../../../shared/game.ts';
import {colors} from '../theme';

/** Placar em linha: o jogador da vez em destaque; no fim da rodada, quem acertou em verde. */
export function Scoreboard({players, turn, winner}: {players: Player[]; turn: number | null; winner: number | null}) {
  return (
    <View style={styles.row}>
      {players.map((p, i) => (
        <View key={i} style={[styles.chip, i === turn && styles.turn, i === winner && styles.win]}>
          <Text numberOfLines={1} style={[styles.name, i === winner && styles.winText]}>
            {p.name}
          </Text>
          <Text style={[styles.score, i === winner && styles.winText]}>{p.score}</Text>
        </View>
      ))}
    </View>
  );
}

const styles = StyleSheet.create({
  row: {flexDirection: 'row', justifyContent: 'center', gap: 10},
  chip: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
    backgroundColor: colors.panel,
    borderRadius: 24,
    paddingVertical: 8,
    paddingHorizontal: 16,
    borderWidth: 2,
    borderColor: colors.panel,
    maxWidth: 200,
    flexShrink: 1,
  },
  turn: {borderColor: colors.accent, backgroundColor: colors.panel2},
  win: {backgroundColor: colors.ok, borderColor: colors.ok},
  name: {color: colors.text, fontSize: 17, flexShrink: 1},
  score: {color: colors.accent, fontSize: 19, fontWeight: 'bold'},
  winText: {color: '#ffffff'},
});
