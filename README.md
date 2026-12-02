# Recebimento Wesley · Painel CGE (web)

Versão em página web da extensão. Curva de chegada em MG CGE (base 53102), somente leitura.

```bash
npm start   # http://localhost:3000
```

1. Abra a página e cole o **token do JMS** (cabeçalho `authToken` de qualquer chamada feita no JMS) no campo do topo.
2. Clique em **Conectar**. "Lembrar neste navegador" guarda o token só no seu navegador.

## Vercel
Importe o repositório na Vercel (sem build; o `vercel.json` já aponta `docs/` como saída e liga `/gw/*` à função `api/gw.js`, que repassa ao JMS). O campo "Servidor proxy" fica vazio.

O servidor (`server.js`) só entrega a página e repassa `/gw/*` ao gateway do JMS, ajustando Origin/Referer. Ele não grava o token.
