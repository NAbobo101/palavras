// Mock usado pelo jest: o módulo nativo não existe fora da TV.
export default {
  getMajorVersion: () => 1,
  getMinorVersion: () => 0,
  getPatchVersion: () => 0,
  setListener: (_cb: (event: string) => void) => {},
  start: (_port: number, _root: string) => '',
  stop: () => {},
  send: (_id: number, _text: string) => true,
  closeConn: (_id: number) => {},
  getAddresses: () => 'wlan0=127.0.0.1',
  setDiag: (_text: string) => {},
  diag: (_path: string) => '',
};
