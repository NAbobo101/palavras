import React, {useEffect, useRef} from 'react';
import {Animated, StyleSheet, Text, View} from 'react-native';
import {ranking} from '../../../shared/game.ts';
import type {Player} from '../../../shared/game.ts';
import {colors} from '../theme';

export function GameEnd({players}: {players: Player[]}) {
  const rows = ranking(players);
  const appear = useRef(rows.map(() => new Animated.Value(0))).current;
  useEffect(() => {
    // Do último para o primeiro: o campeão aparece por último.
    Animated.stagger(
      260,
      [...appear].reverse().map(v => Animated.spring(v, {toValue: 1, friction: 6, useNativeDriver: true})),
    ).start();
  }, [appear]);

  const winners = rows.filter(r => r.place === 1).map(r => r.name);
  return (
    <View style={styles.root}>
      <Text style={styles.title}>Fim de jogo</Text>
      <Text style={styles.champion}>
        {winners.length > 1 ? `Empate: ${winners.join(' e ')}!` : `${winners[0]} venceu!`}
      </Text>
      <View style={styles.list}>
        {rows.map((r, i) => (
          <Animated.View
            key={r.name}
            style={[
              styles.row,
              r.place === 1 && styles.first,
              {opacity: appear[i], transform: [{translateY: appear[i].interpolate({inputRange: [0, 1], outputRange: [24, 0]})}]},
            ]}>
            <Text style={[styles.place, r.place === 1 && styles.firstText]}>{r.place}º</Text>
            <Text numberOfLines={1} style={[styles.name, r.place === 1 && styles.firstText]}>
              {r.name}
            </Text>
            <Text style={[styles.score, r.place === 1 && styles.firstText]}>{r.score}</Text>
          </Animated.View>
        ))}
      </View>
      <Text style={styles.hint}>Para jogar de novo, toque em “Nova partida” no celular.</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, alignItems: 'center', paddingTop: 28},
  title: {color: colors.muted, fontSize: 22},
  champion: {color: colors.accent, fontSize: 44, fontWeight: 'bold', marginBottom: 18},
  list: {width: 520, gap: 8},
  row: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.panel,
    borderRadius: 14,
    paddingVertical: 8,
    paddingHorizontal: 20,
  },
  first: {backgroundColor: colors.accent},
  place: {color: colors.muted, fontSize: 20, width: 48},
  name: {color: colors.text, fontSize: 22, flex: 1},
  score: {color: colors.accent, fontSize: 24, fontWeight: 'bold'},
  firstText: {color: colors.ink},
  hint: {color: colors.muted, fontSize: 16, position: 'absolute', bottom: 22},
});
