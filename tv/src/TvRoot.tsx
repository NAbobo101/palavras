// Entrada do app na TV.
import React from 'react';
import {App} from './App';
import {installErrorHandler, say} from './log';
import {createNativeSource} from './nativeSource';

installErrorHandler();
say('app iniciado');

// Uma fonte só por processo: o app é singleton e o servidor ocupa a porta.
const source = createNativeSource();

export function TvRoot() {
  return <App source={source} />;
}
