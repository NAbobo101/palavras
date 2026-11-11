// Simulador da tela da TV: o App de verdade (react-native-web) num quadro de 960 x 540 dp,
// escalado para caber na janela. Os dados vêm do devhost (npm run dev).
import React, {useEffect, useState} from 'react';
import {createRoot} from 'react-dom/client';
import {App} from '../src/App';
import {SCREEN} from '../src/theme';
import {createDisplaySource} from './displaySource';

const devhost = new URLSearchParams(location.search).get('devhost') ?? `${location.hostname}:8090`;
const source = createDisplaySource(`ws://${devhost}/display`);

function Frame() {
  const [scale, setScale] = useState(1);
  useEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / SCREEN.width, window.innerHeight / SCREEN.height));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  return (
    <div
      style={{
        width: SCREEN.width,
        height: SCREEN.height,
        transform: `scale(${scale})`,
        transformOrigin: 'top left',
        display: 'flex',
        overflow: 'hidden',
      }}>
      <App source={source} />
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<Frame />);
