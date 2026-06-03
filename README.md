# Espantalho IoT

O Espantalho IoT e uma central de monitoramento em tempo real desenvolvida para acompanhar as condicoes de uma plantacao por meio de uma ESP32 e sensores instalados em um espantalho inteligente.

A proposta do projeto e unir agricultura e tecnologia para auxiliar produtores rurais na observacao do ambiente, permitindo identificar chuva, umidade do solo, movimentacao proxima, objetos detectados pelo sensor ultrassonico e alertas gerados pelo sistema.

## Objetivo

O objetivo principal e transformar o espantalho em um ponto inteligente de coleta de dados, capaz de enviar informacoes para uma interface web visual e organizada.

Com isso, o usuario consegue acompanhar o estado da plantacao de forma mais clara, rapida e acessivel, apoiando decisoes relacionadas a irrigacao, seguranca e observacao das condicoes ambientais.

## Visao geral do sistema

O projeto e dividido em duas partes principais:

- ESP32 com sensores fisicos instalados no espantalho.
- Central web responsavel por receber, exibir, registrar e exportar os dados.

A ESP32 coleta as leituras dos sensores e envia os dados pela internet para o servidor web. O servidor processa essas informacoes, armazena o historico e atualiza a interface em tempo real.

## Sensores monitorados

O sistema acompanha os seguintes dados:

- Umidade do solo: indica o nivel de umidade da terra.
- Chuva: informa se ha precipitacao e o nivel detectado pelo sensor.
- Movimento: identifica movimentacao proxima ao espantalho.
- Distancia ultrassonica: mede a proximidade de objetos ou invasores.
- Alarme: indica quando alguma condicao de alerta foi ativada.
- Sinal da rede: registra a intensidade da conexao da ESP32.
- Tempo ligado: mostra ha quanto tempo o dispositivo esta em funcionamento.

## Interface web

A interface foi criada como uma central de monitoramento agricola, com identidade visual inspirada em sistemas IoT, telemetria de campo e paineis industriais.

O foco visual da tela e o espantalho inteligente, acompanhado por sensores destacados ao redor da central. A interface evita aparencia de painel administrativo comum e prioriza a leitura rapida dos dados do equipamento.

Principais elementos da interface:

- Cabecalho com estado de conexao e ultima atualizacao.
- Area visual do espantalho inteligente.
- Cards grandes para os sensores principais.
- Diagrama tecnico dos sensores conectados ao sistema.
- Historico rapido das leituras recentes.
- Painel de alertas do sistema.
- Area de relatorios com filtros e exportacao.

## Atualizacao em tempo real

A central utiliza comunicacao em tempo real para atualizar a pagina automaticamente quando uma nova leitura chega ao servidor.

Isso permite que o usuario acompanhe a situacao do espantalho sem precisar recarregar a pagina. Quando a ESP32 envia uma nova medicao, os valores dos sensores, o historico e os alertas sao atualizados no painel.

## Registro de dados

Cada leitura recebida e registrada com data, hora, identificacao do dispositivo e valores dos sensores.

Esse historico permite analisar o comportamento da plantacao ao longo do tempo, observando variacoes na umidade do solo, ocorrencias de chuva, eventos de movimento e situacoes de alerta.

## Relatorios

O sistema possui uma area de relatorios para consulta dos dados coletados.

Os relatorios foram pensados para permitir analise posterior do funcionamento do espantalho, incluindo:

- Total de leituras registradas.
- Medias de umidade e chuva.
- Quantidade de eventos de chuva.
- Quantidade de movimentos detectados.
- Quantidade de objetos proximos.
- Quantidade de alarmes acionados.
- Tabela completa com data, hora e valores coletados.

Os dados podem ser exportados em formatos adequados para analise e apresentacao.

## Backend

O backend e responsavel por receber as leituras da ESP32, validar o envio, normalizar os dados, salvar o historico e distribuir as atualizacoes para a interface web.

Ele tambem gera os dados usados nos relatorios e mantem a ultima leitura disponivel para quando a pagina e aberta.

## Frontend

O frontend apresenta os dados de forma visual e responsiva.

A tela foi planejada para funcionar como uma central de controle do espantalho, destacando sensores, alertas e historico recente. O design utiliza cores escuras, verde tecnologico, azul de telemetria, amarelo de alerta e detalhes que remetem ao ambiente agricola.

## Seguranca

Informacoes sensiveis, como chaves de acesso e credenciais de rede, nao fazem parte do codigo publico.

O projeto separa arquivos de exemplo dos arquivos locais reais, evitando que senhas, chaves ou dados privados sejam enviados ao repositorio.

Tambem ha uma configuracao para impedir que dados gerados em runtime e arquivos locais sejam incluidos no versionamento.

## Estrutura principal

- `server.js`: servidor responsavel pela API, tempo real, historico e relatorios.
- `public/index.html`: estrutura da interface web.
- `public/styles.css`: identidade visual da central de monitoramento.
- `public/app.js`: atualizacao dos dados, eventos em tempo real e renderizacao da interface.
- `public/assets/`: arquivos visuais usados pela interface.
- `sketch_may21a.ino`: codigo da ESP32 responsavel pela coleta e envio das leituras.
- `secrets.example.h`: modelo seguro para configuracao local da ESP32.
- `.env.example`: modelo seguro para configuracao local do servidor.

## Consideracoes finais

O Espantalho IoT demonstra como sensores simples, uma ESP32 e uma interface web podem formar um sistema funcional de monitoramento agricola.

A solucao contribui para uma producao mais eficiente e consciente, aproximando conceitos de automacao, internet das coisas e sustentabilidade do contexto rural.
