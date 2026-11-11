// Escolhe a tela pela fase da partida. A TV não tem interação: só mostra.
import React, {useEffect, useState} from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {ErrorBoundary} from './components/ErrorBoundary';
import {QrCode} from './components/QrCode';
import {GameEnd} from './screens/GameEnd';
import {Lobby} from './screens/Lobby';
import {RoundScreen} from './screens/RoundScreen';
import {colors} from './theme';
import type {GameSource, Snapshot} from './source';

/** true só depois de `on` ficar ligado por `ms` (um piscar de conexão não acende o aviso). */
function useDelayed(on: boolean, ms: number) {
  const [value, setValue] = useState(false);
  useEffect(() => {
    if (!on) {
      setValue(false);
      return undefined;
    }
    const t = setTimeout(() => setValue(true), ms);
    return () => clearTimeout(t);
  }, [on, ms]);
  return value;
}

/** Canto da tela quando o celular do operador cai no meio da partida. */
function Reconnect({url}: {url: string}) {
  return (
    <View style={styles.reconnect}>
      {url ? <QrCode text={url} size={96} /> : null}
      <Text style={styles.reconnectText}>Controle{'\n'}desconectado</Text>
    </View>
  );
}

export function App({source}: {source: GameSource}) {
  const [snap, setSnap] = useState<Snapshot | null>(null);
  useEffect(() => source.start(setSnap), [source]);

  const playing = !!snap && snap.view.phase !== 'lobby';
  const lost = useDelayed(playing && !snap!.info.operatorConnected, 5000);

  if (!snap) return <View style={styles.root} />;
  const v = snap.view;
  return (
    <View style={styles.root}>
      <ErrorBoundary>
        {v.phase === 'lobby' && <Lobby snap={snap} />}
        {(v.phase === 'choosing' || v.phase === 'guessing' || v.phase === 'roundEnd') && <RoundScreen v={v} />}
        {v.phase === 'gameEnd' && <GameEnd players={v.players} />}
        {lost && <Reconnect url={snap.joinUrl} />}
      </ErrorBoundary>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.bg},
  reconnect: {
    position: 'absolute',
    top: 16,
    right: 16,
    backgroundColor: '#ffffff',
    borderRadius: 12,
    padding: 8,
    alignItems: 'center',
  },
  reconnectText: {color: colors.ink, fontSize: 12, fontWeight: 'bold', textAlign: 'center', marginTop: 4},
});
