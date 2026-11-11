// QR code desenhado com Views: cada sequência de módulos escuros de uma linha vira um retângulo
// só (algumas centenas de Views em vez de ~900 quadradinhos).
import React, {useMemo} from 'react';
import {View} from 'react-native';
import qrcode from 'qrcode-generator';

const QUIET = 2; // margem branca em módulos (o leitor precisa dela)

interface Run {
  x: number;
  y: number;
  len: number;
}

function encode(text: string): {count: number; runs: Run[]} {
  const qr = qrcode(0, 'M');
  qr.addData(text);
  qr.make();
  const count = qr.getModuleCount();
  const runs: Run[] = [];
  for (let y = 0; y < count; y++) {
    let x = 0;
    while (x < count) {
      if (!qr.isDark(y, x)) {
        x++;
        continue;
      }
      const start = x;
      while (x < count && qr.isDark(y, x)) x++;
      runs.push({x: start, y, len: x - start});
    }
  }
  return {count, runs};
}

export function QrCode({text, size}: {text: string; size: number}) {
  const {count, runs} = useMemo(() => encode(text), [text]);
  const cell = Math.max(1, Math.floor(size / (count + QUIET * 2)));
  const side = cell * (count + QUIET * 2);
  return (
    <View style={{width: side, height: side, backgroundColor: '#ffffff'}}>
      {runs.map((r, i) => (
        <View
          key={i}
          style={{
            position: 'absolute',
            left: (r.x + QUIET) * cell,
            top: (r.y + QUIET) * cell,
            width: r.len * cell,
            height: cell,
            backgroundColor: '#000000',
          }}
        />
      ))}
    </View>
  );
}
