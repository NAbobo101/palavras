// Erro ao desenhar uma tela não pode deixar a TV preta para sempre (nem derrubar o app).
// Registra no log (GET /diag), espera um pouco e tenta desenhar de novo: o próximo estado da
// partida costuma vir certo. Depois de várias falhas seguidas, mostra um aviso e tenta de vez em
// quando.
import React from 'react';
import {StyleSheet, Text, View} from 'react-native';
import {say} from '../log';
import {colors} from '../theme';

const RETRY_MS = 1000;
const MAX_RETRIES = 3;
/** Tanto tempo desenhando sem erro zera a contagem. */
const HEALTHY_MS = 10000;

interface State {
  failed: boolean;
  retries: number;
}

export class ErrorBoundary extends React.Component<{children: React.ReactNode}, State> {
  state: State = {failed: false, retries: 0};
  private timer: ReturnType<typeof setTimeout> | null = null;
  private lastError = 0;

  static getDerivedStateFromError(): Partial<State> {
    return {failed: true};
  }

  componentDidCatch(error: unknown, info: {componentStack?: string | null}) {
    const err = error as Error;
    const now = Date.now();
    const retries = now - this.lastError > HEALTHY_MS ? 0 : this.state.retries;
    this.lastError = now;
    say(`ERRO de tela (${retries + 1}ª seguida): ${err?.message ?? String(error)}\n${(info.componentStack ?? '').slice(0, 600)}`);
    // Depois de MAX_RETRIES falhas seguidas, o aviso fica na tela e as tentativas ficam raras.
    const next = retries + 1;
    this.setState({retries: next});
    this.clear();
    this.timer = setTimeout(() => this.setState({failed: false}), next >= MAX_RETRIES ? RETRY_MS * 10 : RETRY_MS);
  }

  componentWillUnmount() {
    this.clear();
  }

  private clear() {
    if (this.timer) clearTimeout(this.timer);
    this.timer = null;
  }

  render() {
    if (!this.state.failed) return this.props.children;
    if (this.state.retries < MAX_RETRIES) return <View style={styles.root} />;
    return (
      <View style={[styles.root, styles.center]}>
        <Text style={styles.title}>Algo deu errado na tela</Text>
        <Text style={styles.text}>Feche e abra o app Palavras de novo.</Text>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: {flex: 1, backgroundColor: colors.bg},
  center: {alignItems: 'center', justifyContent: 'center'},
  title: {color: colors.text, fontSize: 32, fontWeight: 'bold'},
  text: {color: colors.muted, fontSize: 20, marginTop: 12},
});
