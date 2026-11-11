// Tela de entrada: QR code para o celular abrir o controle.
import React, {useEffect, useRef} from 'react';
import {Animated, StyleSheet, Text, View} from 'react-native';
import {QrCode} from '../components/QrCode';
import {colors, PAD} from '../theme';
import type {Snapshot} from '../source';

const STEPS = ['Conecte o celular no Wi-Fi da TV', 'Aponte a câmera para o QR code', 'No celular, escolha os jogadores e o tema'];

function Pulse({children}: {children: React.ReactNode}) {
  const v = useRef(new Animated.Value(0.35)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(v, {toValue: 1, duration: 700, useNativeDriver: true}),
        Animated.timing(v, {toValue: 0.35, duration: 700, useNativeDriver: true}),
      ]),
    );
    loop.start();
    return () => loop.stop();
  }, [v]);
  return <Animated.View style={{opacity: v}}>{children}</Animated.View>;
}

export function Lobby({snap}: {snap: Snapshot}) {
  const {info, joinUrl, error} = snap;
  const address = joinUrl.replace(/^http:\/\//, '').replace(/\/$/, '');
  return (
    <View style={styles.root}>
      <View style={styles.left}>
        <Text style={styles.title}>Palavras</Text>
        <Text style={styles.subtitle}>Descubra a resposta com o mínimo de palavras.</Text>
        <View style={styles.steps}>
          {STEPS.map((s, i) => (
            <View key={i} style={styles.step}>
              <View style={styles.bullet}>
                <Text style={styles.bulletText}>{i + 1}</Text>
              </View>
              <Text style={styles.stepText}>{s}</Text>
            </View>
          ))}
        </View>
        {info.operatorConnected ? (
          <Text style={styles.ready}>✓ Celular conectado. Montando a partida…</Text>
        ) : (
          <Pulse>
            <Text style={styles.waiting}>Aguardando um celular…</Text>
          </Pulse>
        )}
      </View>
      <View style={styles.right}>
        {error ? (
          <View style={styles.errorBox}>
            <Text style={styles.errorText}>{error}</Text>
          </View>
        ) : (
          <>
            <View style={styles.qrCard}>{joinUrl ? <QrCode text={joinUrl} size={264} /> : null}</View>
            <Text style={styles.address}>ou digite no navegador</Text>
            <Text style={styles.url}>{address}</Text>
          </>
        )}
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  root: {flex: 1, flexDirection: 'row', padding: PAD, alignItems: 'center'},
  left: {flex: 1, paddingRight: 32},
  title: {color: colors.accent, fontSize: 64, fontWeight: 'bold'},
  subtitle: {color: colors.muted, fontSize: 20, marginTop: 4, marginBottom: 30},
  steps: {gap: 16, marginBottom: 34},
  step: {flexDirection: 'row', alignItems: 'center', gap: 14},
  bullet: {
    width: 36,
    height: 36,
    borderRadius: 18,
    backgroundColor: colors.panel2,
    alignItems: 'center',
    justifyContent: 'center',
  },
  bulletText: {color: colors.accent, fontSize: 18, fontWeight: 'bold'},
  stepText: {color: colors.text, fontSize: 21, flexShrink: 1},
  ready: {color: colors.ok, fontSize: 21, fontWeight: 'bold'},
  waiting: {color: colors.muted, fontSize: 21},
  right: {alignItems: 'center', width: 300},
  qrCard: {padding: 10, backgroundColor: '#ffffff', borderRadius: 16},
  address: {color: colors.muted, fontSize: 15, marginTop: 14},
  url: {color: colors.text, fontSize: 22, fontWeight: 'bold', marginTop: 2},
  errorBox: {backgroundColor: colors.panel, borderRadius: 16, padding: 24, borderWidth: 2, borderColor: colors.bad},
  errorText: {color: colors.text, fontSize: 20, textAlign: 'center'},
});
