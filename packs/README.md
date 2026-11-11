# Pacotes de perguntas

Cada arquivo `.json` desta pasta é um tema que aparece no celular na hora de montar a partida.
Subpastas (como `originais/` e `modelo/`) são ignoradas.

## Criar um tema novo

1. Copie `modelo/tema.json` para esta pasta (`packs/`) com o nome do tema, por exemplo
   `packs/filmes.json`.
2. Troque `id` (único, sem espaço nem acento: `filmes`), `name` e `description`.
3. Apague as perguntas de exemplo e escreva as suas, uma por bloco `{ "q": ..., "a": ... }`,
   separadas por vírgula. Não há vírgula depois da última.
4. Confira com `npm run packs` na raiz do projeto. Se houver problema, ele mostra o arquivo e o
   número da pergunta.
5. `bash tools/tv.sh deploy` leva o tema novo para a TV.

No VS Code, a linha `"$schema"` do modelo marca os erros enquanto você digita: frase com mais
de 20 palavras, campo faltando, dificuldade escrita errado. Passar o mouse sobre um campo mostra
a explicação dele. Copiado para `packs/`, o caminho `./modelo/tema.schema.json` já está certo.

```json
{
  "id": "geografia",
  "name": "Geografia",
  "description": "Países, cidades e maravilhas naturais",
  "questions": [
    { "q": "Sendo a maior ilha do planeta, este vasto território gelado pertence ao reino dinamarquês", "a": "Groenlândia", "difficulty": "medio" }
  ]
}
```

| Campo | Regra |
|---|---|
| `id` | único; só letras minúsculas, números e hífen |
| `name` | nome que aparece no celular |
| `description` | opcional |
| `q` | a frase escondida na TV, de **3 a 20 palavras** (separadas por espaço; a pontuação fica junto da palavra) |
| `a` | a resposta, que só o operador vê durante a rodada |
| `difficulty` | opcional: `facil`, `medio` ou `dificil` |

A rodada vale o número de palavras da frase: frases mais longas valem mais e dão mais pistas.

Para conferir depois de editar: `npm test` na raiz do projeto. Ele aponta o arquivo e a pergunta com
problema (palavras demais, resposta faltando, pergunta repetida).
