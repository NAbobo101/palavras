# Pacotes de perguntas

Cada arquivo `.json` desta pasta é um tema que aparece no celular na hora de montar a partida.
Subpastas (como `originais/`) são ignoradas.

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
