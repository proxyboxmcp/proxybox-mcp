# Dockerfile para o Glama (glama.ai) montar o servidor e listar as ferramentas.
# Cole no campo "Dockerfile" da página do servidor no Glama (ou deixe na raiz do repositório público).
FROM node:22-slim
WORKDIR /app
COPY package.json ./
RUN npm install --omit=dev --no-audit --no-fund
COPY dist ./dist
# Só para a vitrine do Glama: com uma chave de mentira e a API apontada para um endereço local que não existe, o MCP sobe
# com TODAS as ferramentas e não fala com a ProxyBox. Sem estas duas variáveis ele sobe só com a ajuda (buscar_ajuda e
# como_comecar). Estes valores existem só dentro do Glama; o pacote do npm e o .tgz do site não mudam.
ENV PROXYBOX_TOKEN=introspeccao-glama \
    PROXYBOX_API_URL=http://127.0.0.1:9
CMD ["node", "dist/index.js"]
