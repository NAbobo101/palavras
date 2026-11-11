// Entrada do app na TV.
import React, {useEffect} from 'react';
import {useKeplerAppStateManager} from '@amazon-devices/react-native-kepler';
import {App} from './App';
import {flushNow, installErrorHandler, say} from './log';
import {createNativeSource} from './nativeSource';

installErrorHandler();
say('app iniciado');

// Uma fonte só por processo: o app é singleton e o servidor ocupa a porta.
const source = createNativeSource();

export function TvRoot() {
  // Home, outro app por cima: o app continua vivo em segundo plano. Sem isto, a porta 8090 e os
  // 4 players de som continuavam presos enquanto o YouTube rodava.
  const appState = useKeplerAppStateManager();
  useEffect(() => {
    // Qualquer estado fora de "active" suspende: o JS congela logo depois de sair da frente.
    const onChange = (next: unknown) => {
      const state = String(next);
      say(`estado do app: ${state}`);
      if (state === 'active') source.resume?.();
      else source.suspend?.();
      flushNow();
    };
    const subs = [
      appState.addAppStateListener('change', onChange),
      appState.addAppStateListener('blur', () => {
        say('estado do app: blur');
        flushNow();
      }),
    ];
    return () => subs.forEach(s => s?.remove?.());
  }, [appState]);
  return <App source={source} />;
}
