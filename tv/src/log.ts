// Log do app na TV. console.log não chega a lugar nenhum em Release (lição do projeto Jellyfin),
// então as linhas ficam num buffer que o servidor nativo publica em GET /diag:
//   curl http://<ip-da-tv>:8090/diag
const MAX_LINES = 400;
const lines: string[] = [];
let sink: ((text: string) => void) | null = null;
let header: () => string = () => '';
let timer: ReturnType<typeof setTimeout> | null = null;

export function say(line: string): void {
  lines.push(`${new Date().toISOString().slice(11, 19)} ${line}`);
  if (lines.length > MAX_LINES) lines.shift();
  flushSoon();
}

/** Para onde o log vai (HostServer.setDiag) e um resumo do estado para o topo. */
export function setLogSink(fn: (text: string) => void, summary: () => string): void {
  sink = fn;
  header = summary;
  flushSoon();
}

function flushSoon(): void {
  if (!sink || timer) return;
  timer = setTimeout(() => {
    timer = null;
    let top = '';
    try {
      top = header();
    } catch (e) {
      top = `resumo falhou: ${String(e)}`;
    }
    sink?.(`${top}\n\n${lines.join('\n')}\n`);
  }, 250);
}

/** Erro de JS em Release vira SIGABRT mudo: registra antes. */
export function installErrorHandler(): void {
  const g = globalThis as unknown as {
    ErrorUtils?: {getGlobalHandler(): (e: unknown, fatal?: boolean) => void; setGlobalHandler(fn: (e: unknown, fatal?: boolean) => void): void};
  };
  const eu = g.ErrorUtils;
  if (!eu) return;
  const previous = eu.getGlobalHandler();
  eu.setGlobalHandler((e, fatal) => {
    const err = e as Error;
    say(`ERRO${fatal ? ' FATAL' : ''}: ${err?.message ?? String(e)}\n${err?.stack ?? ''}`);
    previous(e, fatal);
  });
}
