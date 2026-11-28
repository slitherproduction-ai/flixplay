import { Ionicons } from "@expo/vector-icons";
import { appLocale } from "@/core/i18n";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useCallback, useState } from "react";
import {
  ActivityIndicator,
  Linking,
  Modal,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from "react-native";
import { Image } from "expo-image";
import { PremiumBackdrop, PremiumTopBar } from "@/components/premium-screen";
import { TVFocusable } from "@/components/tv-focusable";
import { AppText } from "@/components/ui";
import { APP_INFO } from "@/constants/app";
import { BRAND, BrandAssets } from "@/constants/brand";
import { PORTAL_ORIGIN } from "@/constants/portal";
import { Colors, Radii, Shadows } from "@/constants/theme";
import { useResponsiveLayout } from "@/hooks/use-responsive-layout";
import { useAppStore } from "@/store/useAppStore";
import { useTVMode } from "@/hooks/use-tv-mode";
import {
  cancelUpdateDownload,
  checkForPortalUpdate,
  downloadAndInstallUpdate,
  type UpdateCheckResult,
  type UpdateDownloadProgress,
} from "@/services/portalUpdater";
import { logTechnicalError } from "@/services/security/sanitize";

type ChangeTag = "Novidade" | "Melhoria" | "Correção";

type ChangeItem = {
  tag: ChangeTag;
  text: string;
};

type VersionEntry = {
  version: string;
  label?: string;
  date: string;
  changes: ChangeItem[];
};

const VERSION_HISTORY: VersionEntry[] = [
  {
    version: "v2.17.84",
    label: "Atual",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Player ao vivo: o botão Fonte abre a lista de qualidades do canal (FHD, HD, SD…) para escolher. Na TV, o foco continua no botão depois da troca." },
    ],
  },
  {
    version: "v2.17.83",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "DNS seguro (Ajustes › Player › Conexão): se a sua internet não encontrar o servidor da lista, o app descobre o endereço pelo Google, pela Cloudflare ou pelo Portal e conecta mesmo assim. A conexão continua saindo do seu aparelho." },
    ],
  },
  {
    version: "v2.17.82",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Na TV, ao voltar de um filme ou série, o foco fica no título que estava selecionado e não vai mais para a busca, mesmo em aparelhos mais lentos." },
    ],
  },
  {
    version: "v2.17.81",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Nova tela Bem-vindo de volta: ao abrir o app com a lista ativa, uma animação em volta do símbolo do ELVANOQ Play mostra as etapas (licença, servidor e catálogo) e entra sozinha no Início. Agora também no celular e no tablet." },
    ],
  },
  {
    version: "v2.17.80",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "O app não fecha mais ao abrir o Início depois de entrar com código, Xtream por Host ou uma lista salva." },
    ],
  },
  {
    version: "v2.17.79",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Login no celular redesenhado: código do servidor e Xtream por Host na mesma tela, campos maiores, atalho para as Listas salvas e as etapas da conexão (servidor, conta com vencimento e telas, catálogo)." },
      { tag: "Novidade", text: "Listas salvas no celular em cartões: lista em uso, vencimento e Atualizar, Renomear e Excluir no próprio cartão." },
      { tag: "Melhoria", text: "No celular, quando a lista não abre, um painel mostra o motivo, o que foi verificado e o que fazer, com Tentar de novo, Editar dados e Outra lista." },
    ],
  },
  {
    version: "v2.17.78",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "TVs e boxes Android e Google TV com outra resolução passam a mostrar tudo no mesmo tamanho do Fire TV: textos, botões e menus deixam de ficar pequenos." },
      { tag: "Novidade", text: "Login da TV redesenhado: código do servidor e Xtream por Host na mesma tela, campos grandes, QR para digitar pelo celular e as etapas da conexão (servidor, conta com vencimento e telas, catálogo)." },
      { tag: "Novidade", text: "Listas salvas na TV em cartões: lista em uso, vencimento, e Usar, Atualizar, Renomear e Excluir no cartão em foco." },
      { tag: "Novidade", text: "Quando a lista não abre, uma janela mostra o motivo, o que foi verificado e o que fazer, com Tentar de novo, Editar dados e Outra lista." },
    ],
  },
  {
    version: "v2.17.77",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Quando a lista não abre, o app descobre o motivo: bloqueio de DNS da operadora (com a dica de trocar o DNS), endereço que não existe, servidor que não responde ou aparelho sem internet. Diagnóstico mostra a Conexão com a lista." },
    ],
  },
  {
    version: "v2.17.76",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Canais abrem mais rápido: o vídeo começa a tocar com menos espera (1 s no ao vivo, 1,5 s em filmes e séries)." },
      { tag: "Novidade", text: "Ajuste Player › Juntar qualidades: desligue se algum canal for agrupado errado e cada canal da lista volta a ter a sua linha." },
    ],
  },
  {
    version: "v2.17.75",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Qualidades do mesmo canal (FHD, HD, SD, ALT) aparecem numa linha só, com o número de fontes. No player, Fonte troca entre elas e, se uma não abre, o app tenta a próxima sozinho." },
      { tag: "Melhoria", text: "Quando a lista não carrega, o app diz o motivo: lista vencida (com a data), bloqueada, usuário recusado, servidor fora do ar ou resposta que não é uma lista." },
      { tag: "Correção", text: "Com o relógio do aparelho errado, o guia e o Rever usam a hora do servidor da lista. Diagnóstico mostra o Relógio do aparelho." },
    ],
  },
  {
    version: "v2.17.74",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "No celular e no tablet, a lista de filmes e séries é baixada e gravada direto pelo Android: a primeira sincronização fica mais rápida, usa menos memória e a tela não trava enquanto o catálogo atualiza." },
      { tag: "Correção", text: "Vídeo com som e sem imagem: o app percebe e ajusta o modo de vídeo sozinho, e o aparelho já abre assim nas próximas vezes. Novo ajuste Player > Modo de vídeo (Automático ou Compatível)." },
      { tag: "Melhoria", text: "No formato Auto, o canal começa pelo formato (HLS ou TS) que abre mais rápido e trava menos na sua lista. Os números aparecem em Diagnóstico." },
    ],
  },
  {
    version: "v2.17.73",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "No celular e no tablet, o app abre na hora com a lista salva e atualiza o catálogo em segundo plano, sem esperar baixar tudo de novo." },
    ],
  },
  {
    version: "v2.17.72",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Tela de troca de idioma: Português, English ou Automático, no login e em Ajustes." },
    ],
  },
  {
    version: "v2.17.71",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Tela de ativação na TV no layout do novo visual: passos, MAC e chave num só cartão, botões menores e o QR code num cartão à direita." },
    ],
  },
  {
    version: "v2.17.70",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "O aviso \"Sair deste conteúdo?\" do player agora usa a mesma janela discreta de \"Sair da conta\" e das demais confirmações do app." },
    ],
  },
  {
    version: "v2.17.68",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Imagens do destaque da Início e dos Detalhes na TV: se o servidor de imagens do TMDB não responder, o app tenta outro servidor do TMDB e, por fim, a imagem da sua lista." },
    ],
  },
  {
    version: "v2.17.67",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Tela de ativação no novo padrão: passos em ciano, MAC e chave em uma linha, botões sem contorno e foco branco na TV." },
      { tag: "Novidade", text: "Na TV, quem já tem lista vê \"Bem-vindo de volta\" e entra sozinho, sem apertar nada (Voltar leva ao login para trocar de lista)." },
    ],
  },
  {
    version: "v2.17.66",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Novos ícones nas abas, no menu da TV e no player, iguais em todas as versões do app." },
      { tag: "Melhoria", text: "TV ao Vivo no celular no mesmo padrão de Filmes e Séries: título e busca no topo, cartões e linhas mais elegantes e favorito com coração." },
      { tag: "Correção", text: "Player ao vivo: informações menores, lista de canais sem a barra de volume por cima e sem o botão Guia e rever." },
    ],
  },
  {
    version: "v2.17.65",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Detalhes no celular e tablet: Assistir em destaque, temporadas em botões lado a lado e episódios com barra de progresso e marcação de assistido." },
      { tag: "Novidade", text: "Tablet deitado: detalhes da série em duas colunas, com os episódios em lista à direita." },
      { tag: "Melhoria", text: "TV ao Vivo no celular e tablet mais leve, com linhas compactas e barra do programa em ciano." },
    ],
  },
  {
    version: "v2.17.64",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Celular e tablet mais leves: sem desfoque na barra de abas e no fundo, e a Início só com Continuar assistindo e Novidades para você." },
      { tag: "Melhoria", text: "Novo visual das abas e dos filtros: item selecionado com fundo destacado e ponto ciano." },
      { tag: "Novidade", text: "Player no celular: capa na hora ao abrir, horário em que o filme termina e, no ao vivo, programa de agora e o próximo, Guia e rever e lista de canais do grupo." },
    ],
  },
  {
    version: "v2.17.63",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Player da TV redesenhado: controles numa faixa só embaixo, relógio e horário em que o filme termina." },
      { tag: "Melhoria", text: "Ao vivo: faixa do canal com número, grupo, programa de agora e o próximo." },
      { tag: "Melhoria", text: "Ao abrir filme ou episódio na TV, a capa aparece na hora enquanto o vídeo carrega." },
      { tag: "Melhoria", text: "Detalhes da série na TV: temporadas em botões lado a lado e episódios com barra de progresso e marcação de assistido." },
    ],
  },
  {
    version: "v2.17.62",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Filmes e Séries na TV: título em foco no topo da grade, categoria selecionada com ponto ciano e foco em destaque claro." },
    ],
  },
  {
    version: "v2.17.61",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Na TV, a Início ganhou um menu no topo com ícones: Início, TV ao Vivo, Filmes, Séries, Minha Lista e Ajustes." },
      { tag: "Melhoria", text: "Ao parar sobre um título em Novidades para você, o destaque passa a mostrar esse título." },
      { tag: "Melhoria", text: "Fundo das telas da TV mais limpo, sem o logo atrás das capas." },
    ],
  },
  {
    version: "v2.17.60",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Ao voltar de um filme ou série, o foco volta para o título que estava selecionado, e não para a busca de categorias." },
    ],
  },
  {
    version: "v2.17.59",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Novas janelas de confirmação: menores, discretas e no visual do aplicativo, no celular e na TV." },
    ],
  },
  {
    version: "v2.17.58",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Ajustes da TV com menu à esquerda: Listas, Reprodução, Controle parental, Categorias, Diagnóstico e Sobre." },
      { tag: "Melhoria", text: "Visual da TV mais limpo: sem caixas dentro de caixas, um só destaque de foco e a opção escolhida marcada com ✓." },
    ],
  },
  {
    version: "v2.17.57",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Listas Salvas redesenhadas na TV: cartões no tamanho certo, textos maiores e a lista em uso destacada." },
      { tag: "Correção", text: "Saída pelo \"Sim, sair\" não aparece mais como causa de encerramento no Diagnóstico." },
    ],
  },
  {
    version: "v2.17.56",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "App não fecha mais ao voltar para Séries, Filmes ou TV ao Vivo enquanto a lista é atualizada." },
      { tag: "Correção", text: "Diagnóstico não mostra mais o endereço do servidor." },
    ],
  },
  {
    version: "v2.17.55",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Episódios da série não ficam mais em \"Carregando\" para sempre." },
      { tag: "Melhoria", text: "Diagnóstico mostra a causa de cada fechamento inesperado (erro, falta de memória ou travamento)." },
    ],
  },
  {
    version: "v2.17.54",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Canal ou filme que ficava em \"Carregando\" sem abrir agora tenta o outro formato sozinho e, se não abrir, avisa." },
      { tag: "Melhoria", text: "Canais abrem mais rápido na primeira vez numa lista: o outro formato é tentado em 6 s." },
      { tag: "Novidade", text: "Diagnóstico mostra quanto tempo canais, filmes e episódios levam para abrir." },
    ],
  },
  {
    version: "v2.17.53",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "TV: canais ao vivo carregados por categoria, como no Roku — app mais leve e abertura mais rápida." },
      { tag: "Melhoria", text: "TV: cada categoria de filmes e séries é atualizada ao ser aberta; a lista completa é baixada uma vez por dia." },
      { tag: "Correção", text: "Blocos da tela inicial mostram o total real de filmes e séries." },
    ],
  },
  {
    version: "v2.17.52",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Atualização da lista de filmes e séries bem mais rápida e com menos uso de memória." },
      { tag: "Melhoria", text: "Abertura mais rápida: a atualização da lista em segundo plano só começa depois que o app abriu." },
      { tag: "Novidade", text: "Ao sair, o aplicativo é encerrado por completo, como no Roku." },
    ],
  },
  {
    version: "v2.17.51",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Capa do destaque da tela inicial nítida e no enquadramento certo, como no Roku: usa a imagem larga do filme ou da série em vez de ampliar a capa vertical." },
    ],
  },
  {
    version: "v2.17.50",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Tela inicial da TV igual à do Roku: destaque, atalhos, Novidades para você e, abaixo, Continuar assistindo." },
      { tag: "Melhoria", text: "Início mais leve na TV: sem fileiras extras nem guia de canais carregando em segundo plano." },
    ],
  },
  {
    version: "v2.17.49",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Se uma atualização anterior foi interrompida e ficaram sem filmes ou séries, o app baixa de novo na abertura em vez de esperar 6 horas." },
      { tag: "Melhoria", text: "Fire TV Stick e aparelhos com pouca memória salvam a lista em partes menores." },
      { tag: "Melhoria", text: "Diagnóstico mais completo: mostra o que a atualização fazia quando o app foi fechado." },
    ],
  },
  {
    version: "v2.17.48",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Filmes e séries na TV: coloque o foco na barra de tempo e use ◀ ▶ para voltar ou avançar; apertando seguido, os saltos ficam maiores." },
      { tag: "Melhoria", text: "Tela de Diagnóstico redesenhada: mais compacta, em três colunas na TV, com as ações no topo." },
    ],
  },
  {
    version: "v2.17.47",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Filmes e séries na TV aparecem em segundos, mesmo na primeira abertura: as categorias chegam primeiro e cada categoria é carregada na hora em que você abre." },
      { tag: "Melhoria", text: "A lista completa continua sendo baixada em segundo plano, sem você precisar esperar." },
    ],
  },
  {
    version: "v2.17.46",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Diagnóstico mostra a sincronização em andamento e um registro técnico das últimas etapas e erros, mesmo depois de o app ser fechado pelo sistema." },
    ],
  },
  {
    version: "v2.17.45",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Capas de filmes e séries baixadas no tamanho certo para a tela: menos memória e carregamento mais rápido, principalmente no Fire TV Stick." },
      { tag: "Melhoria", text: "Em aparelhos com pouca memória, o player libera a memória das capas ao abrir e a atualização da lista espera o vídeo terminar." },
    ],
  },
  {
    version: "v2.17.44",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Formato Automático no player: filmes, séries e canais enchem a tela sozinhos quando o corte nas bordas é pequeno." },
      { tag: "Melhoria", text: "O formato de tela escolhido no player fica salvo para os próximos vídeos." },
    ],
  },
  {
    version: "v2.17.43",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Filmes em formato de cinema: as faixas acima e abaixo do vídeo ficam pretas, sem a capa do filme aparecendo nas margens." },
    ],
  },
  {
    version: "v2.17.42",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Séries: o app não pula mais episódio atrás de episódio sozinho." },
      { tag: "Correção", text: "Voltar em TV ao Vivo, Filmes e Séries leva de novo à Início, em vez de fechar o app." },
      { tag: "Melhoria", text: "Mini player só é carregado quando está em uso." },
    ],
  },
  {
    version: "v2.17.41",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Séries: os episódios não pulam mais sozinhos quando o servidor não envia o vídeo; o app avisa e deixa tentar de novo." },
    ],
  },
  {
    version: "v2.17.40",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Na TV, a lista de filmes e séries é salva bem mais rápido durante a atualização." },
      { tag: "Melhoria", text: "A troca para a lista nova não deixa mais a grade de títulos esperando." },
    ],
  },
  {
    version: "v2.17.39",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Filmes, séries e canais novos do provedor aparecem sozinhos, mesmo com o app aberto há dias: a lista é atualizada em segundo plano a cada 6 horas." },
      { tag: "Melhoria", text: "A atualização automática nunca acontece durante um vídeo; ela espera você fechar o player." },
    ],
  },
  {
    version: "v2.17.38",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "A tela Sobre o app voltou a abrir normalmente." },
    ],
  },
  {
    version: "v2.17.37",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Na TV, filmes e séries passam a ser baixados pelo próprio Android: a tela continua respondendo ao controle durante a atualização da lista." },
      { tag: "Melhoria", text: "Menos memória durante a sincronização em Fire TV Stick e TVs com pouca memória." },
      { tag: "Melhoria", text: "As partes mais usadas do app ficam prontas já na instalação: abertura e primeiras telas mais rápidas." },
    ],
  },
  {
    version: "v2.17.36",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Aplicativo otimizado na instalação: abre mais rápido e usa menos memória na TV e no celular." },
      { tag: "Novidade", text: "Diagnóstico com área de Desempenho: memória livre, pausas da tela, tempo de abertura e de sincronização." },
      { tag: "Novidade", text: "O Diagnóstico mostra quando o app foi fechado de forma inesperada, para ajudar o suporte." },
      { tag: "Correção", text: "Diagnóstico mostra o total real de filmes e séries na TV." },
    ],
  },
  {
    version: "v2.17.35",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Filmes e Séries na TV: ao passar pela categoria Todas, o foco não pula mais sozinho para os títulos." },
      { tag: "Correção", text: "Ao voltar dos títulos para as categorias, o foco vai para a categoria aberta, e não para a Busca." },
      { tag: "Melhoria", text: "Fire TV Stick e aparelhos com pouca memória baixam filmes e séries por categoria, sem fechar o app em listas grandes." },
      { tag: "Melhoria", text: "Menos memória em uso durante a navegação." },
    ],
  },
  {
    version: "v2.17.34",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "No Fire TV e Android TV, Filmes e Séries carregam por páginas ao navegar pelo catálogo." },
    ],
  },
  {
    version: "v2.17.33",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Número do canal igual ao do painel: digitar o número no controle abre o canal certo." },
      { tag: "Correção", text: "Filmes: a ordem Recentes volta a mostrar os títulos adicionados por último." },
      { tag: "Correção", text: "Listas M3U: canais com opções extras antes do link não somem mais, e favoritos não trocam de canal quando a lista muda." },
      { tag: "Melhoria", text: "Ao vivo reconecta sozinho até 3 vezes quando a internet cai." },
      { tag: "Melhoria", text: "Mais leve em aparelhos com pouca memória e com mais folga de buffer nos aparelhos potentes." },
      { tag: "Melhoria", text: "No celular, a tela apaga normalmente nos menus e fica ligada só durante o vídeo." },
    ],
  },
  {
    version: "v2.17.32",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Em TV ao Vivo, Filmes, Séries e Ajustes, Voltar retorna à Início em vez de perguntar se deseja sair do aplicativo." },
    ],
  },
  {
    version: "v2.17.31",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Na TV, a navegação ficou igual à do Roku, da LG e do Samsung: sem menu lateral, tudo parte da Início e Voltar retorna a ela." },
      { tag: "Melhoria", text: "Ao voltar à Início, Ao vivo, Filmes e Séries liberam memória, deixando TVs e Fire Sticks mais simples mais leves." },
    ],
  },
  {
    version: "v2.17.30",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "No ao vivo, com os controles abertos, Voltar fecha os controles; com a tela limpa, volta à lista de canais." },
    ],
  },
  {
    version: "v2.17.29",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Na TV, o canal abre em tela cheia direto da prévia, sem recarregar, e ao apertar Voltar a prévia continua tocando o mesmo canal." },
      { tag: "Melhoria", text: "No ao vivo, Voltar retorna direto à lista de canais." },
      { tag: "Correção", text: "Removida a grade de canais de dentro do player, que deixava a reprodução pesada." },
    ],
  },
  {
    version: "v2.17.28",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "O app abre bem mais rápido: o catálogo fica salvo no aparelho e só é baixado de novo a cada 6 horas ou quando você toca em Atualizar." },
      { tag: "Melhoria", text: "Listas grandes são salvas em partes, sem pesar a memória de TVs e Fire Sticks mais simples." },
    ],
  },
  {
    version: "v2.17.27",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "A busca geral voltou a encontrar canais, filmes e séries." },
      { tag: "Melhoria", text: "A sincronização de listas grandes usa menos memória, o que ajuda TVs e Fire Sticks de 1 GB." },
    ],
  },
  {
    version: "v2.17.26",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Na TV, a tela de login cabe inteira e se ajusta ao tamanho da tela." },
    ],
  },
  {
    version: "v2.17.25",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Menos travamentos em TVs e aparelhos mais simples: o player usa menos memória e a prévia de canais libera o vídeo ao abrir o player." },
      { tag: "Melhoria", text: "A reconexão automática só age depois que o vídeo começou a tocar, sem reiniciar canais que demoram para abrir." },
    ],
  },
  {
    version: "v2.17.24",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "No celular, a arte de fundo do login voltou a aparecer atrás da tela de ativação." },
    ],
  },
  {
    version: "v2.17.23",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Login no padrão do Roku e da LG: Ative sua TV em três passos, MAC e chave em destaque, QR do Portal e relógio na TV." },
      { tag: "Melhoria", text: "Nova logo ELVANOQ Play com o slogan Sua mídia. Sua experiência." },
    ],
  },
  {
    version: "v2.17.22",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Novo ícone do ELVANOQ no aparelho e novo banner na tela inicial do Android TV e do Fire TV." },
    ],
  },
  {
    version: "v2.17.21",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Quando o sinal para de chegar, o player reabre sozinho no mesmo ponto, até três vezes, antes de mostrar o erro." },
      { tag: "Novidade", text: "Categorias visíveis: oculte categorias de Ao vivo, Filmes e Séries sem apagar nada." },
      { tag: "Novidade", text: "Controle parental protege automaticamente categorias adultas (Adultos, XXX, +18); dá para liberar uma a uma." },
      { tag: "Melhoria", text: "O ao vivo lembra qual formato (HLS ou TS) funcionou na sua lista e já começa por ele." },
      { tag: "Melhoria", text: "Rever programas tenta formatos alternativos do servidor antes de desistir, e o player ganhou o atalho Abrir em outro player." },
    ],
  },
  {
    version: "v2.17.20",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Controle parental, Player, Diagnóstico, Adicionar lista e Busca seguem o visual da tela Sobre: brilho azul no topo, botão Voltar circular e opções agrupadas." },
      { tag: "Melhoria", text: "Ajustes, Assistir Mais Tarde e Continuar Assistindo ganharam o mesmo fundo; na TV, os cartões de Ajustes usam a nova paleta." },
      { tag: "Correção", text: "A Busca não fica mais sob a barra de status e, em tablet e TV, ocupa uma coluna central." },
    ],
  },
  {
    version: "v2.17.19",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "Tela Sobre redesenhada: destaque com o ícone do app e a versão, atualizações em um único cartão com o resultado da verificação e seções agrupadas." },
      { tag: "Melhoria", text: "Novidades da versão em lista, com a versão anterior sob demanda, e recursos em grade adaptada a celular, tablet e TV." },
      { tag: "Novidade", text: "Login com o novo fundo do ELVANOQ, o mesmo do Roku, adaptado para TV, tablet e celular." },
      { tag: "Correção", text: "No aviso de atualização, os botões mostram foco no controle remoto e o botão Voltar não fecha a janela durante o download." },
    ],
  },
  {
    version: "v2.17.18",
    date: "2026.11",
    changes: [
      { tag: "Melhoria", text: "O aviso automático de atualização foi redesenhado: mais compacto, com comparação de versões, tamanho do APK e resumo das novidades." },
      { tag: "Melhoria", text: "As notas completas ficam disponíveis sob demanda, preservando uma abertura rápida e visual mais limpo em celular, tablet e TV." },
    ],
  },
  {
    version: "v2.17.17",
    date: "2026.10",
    changes: [
      { tag: "Correção", text: "Navegação pelo controle volta a responder rápido em Fire TV Stick Lite e 1ª geração: o destaque da Início, os pôsteres e a grade de Filmes e Séries não redesenham mais a tela inteira a cada tecla." },
      { tag: "Novidade", text: "Início no formato hub do ELVANOQ Play para Roku, com destaques rotativos, Minha Lista e blocos de navegação na TV e no tablet." },
      { tag: "Novidade", text: "Na TV e no tablet na horizontal, Filmes e Séries ganharam painel de categorias com busca por título ou ator, e os Detalhes seguem o Roku com dados do TMDB." },
      { tag: "Melhoria", text: "Versões dublada e legendada do mesmo título aparecem em um único cartão; a versão é escolhida nos Detalhes." },
      { tag: "Melhoria", text: "Visual renovado em Filmes, Séries, Ajustes e Login, com títulos e categorias sem marcações técnicas." },
    ],
  },
  {
    version: "v2.17.16",
    date: "2026.10",
    changes: [
      { tag: "Correção", text: "O player foi restaurado como fonte TypeScript UTF-8 válida, preservando OSD, EPG, retomada e controles de reprodução." },
      { tag: "Novidade", text: "A tela de login mostra o identificador local do dispositivo e informa o estado do vínculo com o Portal, sem bloquear o acesso." },
      { tag: "Melhoria", text: "Controle parental inclui bloqueio persistente por categoria em Canais, Filmes e Séries." },
    ],
  },
  {
    version: "v2.17.14",
    date: "2026.10",
    changes: [
      { tag: "Correção", text: "Ao sair da TV ao Vivo, o preview é encerrado por completo para liberar áudio, decoder e buffer do canal." },
      { tag: "Melhoria", text: "O guia de TV mantém categorias, lista compacta de canais e preview com programação em painéis responsivos." },
      { tag: "Melhoria", text: "Catálogo e EPG receberam paginação, atualização em lote e menor concorrência para reduzir o consumo de memória em Fire TV." },
      { tag: "Correção", text: "O menu lateral mantém todas as opções visíveis durante a navegação pelo controle remoto." },
    ],
  },
  {
    version: "v2.17.13",
    date: "2026.10",
    changes: [
      { tag: "Correção", text: "O preview de TV ao vivo é pausado ao sair da guia, impedindo que o áudio continue ao navegar para Início, Filmes, Séries ou player." },
      { tag: "Melhoria", text: "A guia TV ao vivo passou a usar painéis reais lado a lado: lista compacta à esquerda e preview com EPG à direita." },
      { tag: "Melhoria", text: "No guia de TV, títulos dos canais usam 14 px e a programação EPG 10 px para uma leitura proporcional em telas grandes." },
      { tag: "Correção", text: "O menu lateral da TV mantém-se aberto durante a transição de foco entre itens do controle remoto." },
    ],
  },
  {
    version: "v2.17.12",
    date: "2026.10",
    changes: [
      { tag: "Correção", text: "O menu lateral da TV mantém ícones e rótulos visíveis durante a troca rápida de foco pelo controle remoto." },
      { tag: "Melhoria", text: "A navegação lateral foi refinada com rail mais estreito, ícones menores, textos proporcionais e comportamento retrátil inspirado em interfaces de TV modernas." },
      { tag: "Melhoria", text: "O Guia TV ao vivo recebeu ajustes adicionais de densidade e espaçamento para melhor aproveitamento de telas grandes." },
    ],
  },
  {
    version: "v2.17.11",
    date: "2026.10",
    changes: [
      { tag: "Melhoria", text: "O menu lateral da TV segue o padrão retrátil, com ícones compactos e rótulos estáveis durante toda a navegação pelo controle." },
      { tag: "Melhoria", text: "A Tela Inicial da TV recebeu um destaque cinematográfico mais equilibrado e fileiras com proporção adequada para telas grandes." },
      { tag: "Melhoria", text: "O Guia TV ao vivo ganhou lista compacta, preview responsivo com programação Agora/Próximo e áudio no canal focado." },
    ],
  },
  {
    version: "v2.17.10",
    date: "2026.10",
    changes: [
      { tag: "Melhoria", text: "O blur nativo agora é percebido somente nas superfícies Glass, com transparência refinada no login, barra de navegação, miniplayer e menu lateral TV." },
      { tag: "Correção", text: "A versão de release foi recompilada nativamente a partir do código-fonte e da configuração de produção do TMDB." },
    ],
  },
  {
    version: "v2.17.9",
    date: "2026.10",
    changes: [
      { tag: "Melhoria", text: "Superfícies Glass receberam blur nativo mais visível no Android, com transparência refinada para revelar o conteúdo ao fundo." },
      { tag: "Melhoria", text: "Login, barra de navegação, miniplayer e controles agora seguem o acabamento translúcido inspirado no Apple TV." },
    ],
  },
  {
    version: "v2.17.8",
    date: "2026.10",
    changes: [
      { tag: "Melhoria", text: "O rodapé de acesso mostra versão e build do aplicativo em smartphone e TV." },
      { tag: "Melhoria", text: "Detalhes de filmes e séries usam arte full-bleed com degradê cinematográfico e leitura mais limpa." },
      { tag: "Melhoria", text: "Superfícies Glass receberam blur mais consistente e a Início da TV ganhou navegação lateral premium e compacta." },
    ],
  },
  {
    version: "v2.17.6",
    date: "2026.10",
    changes: [
      { tag: "Melhoria", text: "Guia TV ao vivo redesenhado com lista premium, preview silencioso do canal focado e painel de programação em tempo real." },
      { tag: "Correção", text: "Enter/OK e DPAD_CENTER voltam a exibir o OSD do player e preservam a navegação pelos controles." },
      { tag: "Melhoria", text: "Início, Filmes e Séries receberam destaques cinematográficos full-bleed; o menu lateral TV agora expande somente quando recebe foco." },
      { tag: "Correção", text: "Configuração do TMDB passou a ser injetada de forma confiável no build de produção." },
    ],
  },
  {
    version: "v2.17.5",
    date: "2026.10",
    changes: [
      { tag: "Correção", text: "Release reconstruído sobre a base estável 2.17.2, preservando as entregas de navegação TV, guia ao vivo e controles do player." },
      { tag: "Correção", text: "A tela de login usa os fundos cinematográficos corretos em smartphone e TV, sem os círculos azuis decorativos." },
      { tag: "Correção", text: "Metadados de versão foram unificados em todo o aplicativo." },
    ],
  },
  {
    version: "v2.17.2",
    date: "2026.10",
    changes: [
      { tag: "Melhoria", text: "O player passou a respeitar as áreas seguras do celular, mantendo ações e ajustes de volume acessíveis em tela cheia." },
      { tag: "Melhoria", text: "Séries agora exibem Pular abertura e Próximo episódio quando essas opções estão disponíveis." },
      { tag: "Correção", text: "A linha do tempo usa posicionamento direto e passou a avançar ou recuar exatamente no ponto tocado." },
      { tag: "Melhoria", text: "O painel inferior do player recebeu degradê profundo para leitura mais nítida sobre qualquer vídeo." },
      { tag: "Correção", text: "A busca voltou a aparecer e funcionar nas abas Filmes e Séries em smartphones." },
      { tag: "Correção", text: "O splash de abertura foi atualizado com o ícone atual, sem bordas brancas externas." },
    ],
  },
  {
    version: "v2.17.1",
    date: "2026.10",
    changes: [
      { tag: "Novidade", text: "O Destaque da Semana agora prioriza o conteúdo mais assistido por você e, sem histórico, a melhor avaliação TMDB." },
      { tag: "Melhoria", text: "Filmes e séries receberam arte limpa no topo e degradê cinematográfico para uma leitura mais confortável." },
      { tag: "Melhoria", text: "A tela de login foi redesenhada com painel Glass, botão premium e layout responsivo para smartphone e TV." },
      { tag: "Correção", text: "O fluxo de login para TV preserva a sequência de foco do controle remoto entre campos e ações." },
    ],
  },
  {
    version: "v2.17.0",
    date: "2026.10",
    changes: [
      { tag: "Novidade", text: "Listas M3U e guia XMLTV podem ser importados diretamente pelo cadastro de servidor." },
      { tag: "Novidade", text: "Programas encerrados podem ser assistidos do início quando o provedor declara Catch-up." },
      { tag: "Melhoria", text: "Catálogos grandes usam carregamento paginado para manter TV, Filmes e Séries fluidos." },
      { tag: "Correção", text: "Validação global de código concluída, com regras de qualidade aplicadas ao projeto." },
      { tag: "Correção", text: "Favoritos e histórico agora ficam isolados por lista/servidor." },
      { tag: "Correção", text: "Mais recentes usa a data real de inclusão do catálogo Xtream." },
      { tag: "Melhoria", text: "Filmes e séries continuam sendo sincronizados quando somente os canais falham." },
    ],
  },
  {
    version: "v2.16.4",
    date: "2026.10",
    changes: [
      { tag: "Correção", text: "A inicialização agora apresenta recuperação segura quando o cofre do dispositivo não responde." },
      { tag: "Melhoria", text: "O login ganhou largura adequada para TV e logo maior em smartphones." },
      { tag: "Melhoria", text: "A saída exige dois toques em Voltar e confirmação explícita." },
    ],
  },
];

function getVisibleChangelog(currentVersion: string): VersionEntry[] {
  const normalizedCurrent = currentVersion.startsWith("v")
    ? currentVersion
    : `v${currentVersion}`;
  const currentIndex = VERSION_HISTORY.findIndex(
    (entry) => entry.version === normalizedCurrent,
  );
  const firstVisibleIndex = currentIndex >= 0 ? currentIndex : 0;

  return VERSION_HISTORY.slice(firstVisibleIndex, firstVisibleIndex + 2).map(
    (entry, index) => ({
      ...entry,
      label: index === 0 && entry.version === normalizedCurrent ? "Versão Atual" : undefined,
    }),
  );
}

const CHANGELOG = getVisibleChangelog(APP_INFO.version);

const TAG_COLORS: Record<ChangeTag, { backgroundColor: string; color: string }> = {
  Novidade: { backgroundColor: "rgba(59,130,246,0.16)", color: Colors.blueBright },
  Melhoria: { backgroundColor: "rgba(16,185,129,0.15)", color: "#5EEAD4" },
  Correção: { backgroundColor: "rgba(245,158,11,0.15)", color: "#FBBF24" },
};

function formatPublishedAt(iso: string | null): string {
  if (!iso) return "";
  try {
    return new Date(iso).toLocaleDateString(appLocale(), {
      day: "2-digit",
      month: "short",
      year: "numeric",
    });
  } catch {
    return iso;
  }
}

function formatDownloadSize(bytes: number): string {
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

// ─── Update Modal helpers (module-level keeps complexity out of the component)

async function runInstallUpdate(
  apkUrl: string,
  apkSize: number | null | undefined,
  apkSha256: string | null | undefined,
  onProgress: (progress: UpdateDownloadProgress) => void,
  onError: (msg: string) => void,
): Promise<void> {
  try {
    await downloadAndInstallUpdate(apkUrl, apkSize ?? 0, apkSha256 ?? "", onProgress);
  } catch (err) {
    logTechnicalError("UpdateModal/install", err);
    onError(err instanceof Error ? err.message : "Falha ao iniciar a instalação.");
  }
}

// Pre-compute header values at module level to keep component JSX flat.
type ModalHeader = {
  iconName: "arrow-up-circle" | "checkmark-circle";
  iconColor: string;
  title: string;
  subtitle: string;
};

function buildModalHeader(result: UpdateCheckResult): ModalHeader {
  if (result.hasUpdate) {
    return {
      iconName: "arrow-up-circle",
      iconColor: Colors.blueBright,
      title: `Nova versão: ${result.latestVersion ?? ""}`,
      subtitle: `Versão atual: ${result.currentVersion}`,
    };
  }
  return {
    iconName: "checkmark-circle",
    iconColor: Colors.green,
    title: "Você está atualizado",
    subtitle: `${APP_INFO.name} ${result.currentVersion} é a versão mais recente`,
  };
}

// Sub-component isolates the install-button JSX complexity.
function InstallButton({
  result,
  installing,
  onPress,
}: {
  result: UpdateCheckResult;
  installing: boolean;
  onPress: () => void;
}) {
  if (!result.hasUpdate || !result.apkUrl || !result.apkSha256) return null;
  return (
    <TVFocusable
      onPress={onPress}
      disabled={installing}
      style={[modalStyles.installBtn, installing && { opacity: 0.55 }]}
      accessibilityLabel="Baixar e instalar atualização"
    >
      {installing
        ? <ActivityIndicator size="small" color={Colors.background} />
        : <Ionicons name="download-outline" size={18} color={Colors.background} />}
      <AppText style={modalStyles.installText}>
        {installing ? "Abrindo download..." : "Baixar e Instalar"}
      </AppText>
    </TVFocusable>
  );
}

// ─── Update Modal ─────────────────────────────────────────────────────────────

function UpdateModal({
  result,
  visible,
  onClose,
}: {
  result: UpdateCheckResult | null;
  visible: boolean;
  onClose: () => void;
}) {
  const [installing, setInstalling] = useState(false);
  const [installError, setInstallError] = useState<string | null>(null);
  const [progress, setProgress] = useState<UpdateDownloadProgress | null>(null);

  const handleInstall = useCallback(async () => {
    setInstallError(null);
    setInstalling(true);
    setProgress(null);
    await runInstallUpdate(
      result?.apkUrl ?? "",
      result?.apkSize,
      result?.apkSha256,
      setProgress,
      setInstallError,
    );
    setInstalling(false);
  }, [result]);

  const handleCancelDownload = useCallback(() => { void cancelUpdateDownload(); }, []);

  if (!result) return null;

  const header = buildModalHeader(result);

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={onClose}
    >
      <View style={modalStyles.backdrop}>
        <View style={modalStyles.sheet}>
          {/* Header — values pre-computed to keep JSX ternary-free */}
          <View style={modalStyles.header}>
            <View style={modalStyles.headerIcon}>
              <Ionicons name={header.iconName} size={28} color={header.iconColor} />
            </View>
            <View style={modalStyles.headerCopy}>
              <AppText style={modalStyles.headerTitle}>{header.title}</AppText>
              <AppText style={modalStyles.headerSub}>{header.subtitle}</AppText>
            </View>
            <TVFocusable onPress={onClose} style={modalStyles.closeBtn} accessibilityLabel="Fechar">
              <Ionicons name="close" size={20} color={Colors.muted} />
            </TVFocusable>
          </View>

          {/* Release meta */}
          {result.latestVersion ? (
            <View style={modalStyles.metaRow}>
              <View style={modalStyles.metaItem}>
                <Ionicons name="git-branch-outline" size={14} color={Colors.blueBright} />
                <AppText style={modalStyles.metaText}>{result.releaseName ?? result.latestVersion}</AppText>
              </View>
              {result.publishedAt && (
                <View style={modalStyles.metaItem}>
                  <Ionicons name="calendar-outline" size={14} color={Colors.subtle} />
                  <AppText style={modalStyles.metaTextSub}>{formatPublishedAt(result.publishedAt)}</AppText>
                </View>
              )}
              {result.apkSize ? (
                <View style={modalStyles.metaItem}>
                  <Ionicons name="download-outline" size={14} color={Colors.subtle} />
                  <AppText style={modalStyles.metaTextSub}>{formatDownloadSize(result.apkSize)}</AppText>
                </View>
              ) : null}
            </View>
          ) : null}

          {/* Release notes */}
          {result.releaseNotes ? (
            <ScrollView
              style={modalStyles.notesScroll}
              showsVerticalScrollIndicator={false}
              contentContainerStyle={modalStyles.notesContent}
            >
              <AppText style={modalStyles.notesTitle}>Notas da versão</AppText>
              <AppText style={modalStyles.notesBody}>{result.releaseNotes}</AppText>
            </ScrollView>
          ) : null}

          {/* Error */}
          {installError ? (
            <View style={modalStyles.errorRow}>
              <Ionicons name="alert-circle-outline" size={16} color={Colors.red} />
              <AppText style={modalStyles.errorText}>{installError}</AppText>
            </View>
          ) : null}

          {installing ? <AppText style={modalStyles.progressText}>{progress?.fraction === null || progress?.fraction === undefined ? "Baixando atualização…" : `Baixando… ${Math.round(progress.fraction * 100)}%`}</AppText> : null}

          {/* Actions */}
          <View style={modalStyles.actions}>
            <InstallButton result={result} installing={installing} onPress={handleInstall} />
            {installing ? (
              <TVFocusable
                onPress={handleCancelDownload}
                style={modalStyles.releaseBtn}
                accessibilityLabel="Cancelar download"
              >
                <Ionicons name="close-outline" size={17} color={Colors.text} />
                <AppText style={modalStyles.releaseBtnText}>Cancelar</AppText>
              </TVFocusable>
            ) : null}
            <TVFocusable onPress={onClose} style={modalStyles.cancelBtn} accessibilityLabel="Fechar">
              <AppText style={modalStyles.cancelText}>Fechar</AppText>
            </TVFocusable>
          </View>
        </View>
      </View>
    </Modal>
  );
}

// ─── Main screen ──────────────────────────────────────────────────────────────
// Sobre no padrão das demais telas: destaque com o ícone do app e a versão,
// cartão de atualizações com o estado da última verificação, novidades da
// versão atual, recursos em grade e informações agrupadas.

type CheckState = "idle" | "checking" | "done";

const FEATURES: { icon: keyof typeof Ionicons.glyphMap; title: string; body: string }[] = [
  { icon: "play-circle-outline", title: "Reprodução fluida", body: "ExoPlayer com HLS adaptativo" },
  { icon: "server-outline", title: "Suas listas", body: "Xtream Codes, código e M3U" },
  { icon: "calendar-outline", title: "Guia ao vivo", body: "EPG e catch-up do provedor" },
  { icon: "film-outline", title: "Catálogo rico", body: "Capas e dados do TMDB" },
];

export default function AboutScreen() {
  const router = useRouter();
  const tvMode = useTVMode();
  const insets = useSafeAreaInsets();
  const { isTablet, isTabletLandscape } = useResponsiveLayout();
  const autoUpdate = useAppStore((state) => state.preferences["autoUpdate"]);
  const setPreference = useAppStore((state) => state.setPreference);
  const [actionError, setActionError] = useState<string | null>(null);
  const [checkState, setCheckState] = useState<CheckState>("idle");
  const [updateResult, setUpdateResult] = useState<UpdateCheckResult | null>(null);
  const [modalVisible, setModalVisible] = useState(false);
  const [showPrevious, setShowPrevious] = useState(false);

  const wide = tvMode || isTabletLandscape;
  const current = CHANGELOG[0];
  const previous = CHANGELOG[1];
  const autoUpdateOn = autoUpdate !== false;

  const handleCheckUpdates = useCallback(async () => {
    setActionError(null);
    setCheckState("checking");
    try {
      const result = await checkForPortalUpdate();
      setUpdateResult(result);
      if (result.error) {
        setActionError(result.error);
        setCheckState("idle");
        return;
      }
      setCheckState("done");
      // Com atualização disponível, a janela de download abre direto.
      if (result.hasUpdate) setModalVisible(true);
    } catch (err) {
      logTechnicalError("About/update-check", err);
      setActionError("Não foi possível verificar atualizações. Tente novamente.");
      setCheckState("idle");
    }
  }, []);

  const handleCloseModal = useCallback(() => setModalVisible(false), []);
  const openPortal = useCallback(() => {
    void Linking.openURL(PORTAL_ORIGIN).catch((error) => {
      logTechnicalError("About/openPortal", error);
      setActionError("Não há navegador disponível neste aparelho. Acesse elvanoqplay.app em outro dispositivo.");
    });
  }, []);

  // Estado da última verificação, exibido dentro do cartão (sem alertas).
  let status: { icon: keyof typeof Ionicons.glyphMap; color: string; text: string } = {
    icon: "time-outline",
    color: Colors.muted,
    text: autoUpdateOn ? "Verificação automática ao abrir o app" : "Verificação automática desligada",
  };
  if (checkState === "checking") status = { icon: "sync-outline", color: Colors.blueBright, text: "Consultando o Portal ELVANOQ Play…" };
  else if (actionError) status = { icon: "alert-circle-outline", color: "#FF8B91", text: actionError };
  else if (checkState === "done" && updateResult?.hasUpdate) status = { icon: "arrow-up-circle-outline", color: Colors.blueBright, text: `Nova versão ${updateResult.latestVersion ?? ""} disponível` };
  else if (checkState === "done") status = { icon: "checkmark-circle-outline", color: Colors.green, text: "Você está com a versão mais recente" };

  const platformLabel = tvMode ? "Android TV" : isTablet ? "Tablet Android" : "Smartphone Android";

  return (
    <View style={styles.screen}>
      <PremiumBackdrop />
      <ScrollView
        showsVerticalScrollIndicator={false}
        contentContainerStyle={[
          styles.content,
          { paddingTop: insets.top + (tvMode ? 28 : 12), paddingBottom: insets.bottom + 40 },
          tvMode && styles.tvContent,
          (isTablet || tvMode) && styles.wideContent,
        ]}
      >
        <PremiumTopBar title="Sobre" onBack={() => router.back()} />

        {/* Destaque */}
        <View style={[styles.hero, wide && styles.heroWide]}>
          <View style={styles.iconShadow}>
            <Image source={BrandAssets.icon} contentFit="cover" style={[styles.appIcon, wide && styles.appIconWide]} accessibilityLabel="Ícone do ELVANOQ" />
          </View>
          <View style={[styles.heroCopy, wide && styles.heroCopyWide]}>
            <AppText style={[styles.appName, wide && styles.appNameWide]}>{APP_INFO.name}</AppText>
            <AppText style={[styles.tagline, wide && styles.taglineWide]}>Sua mídia. Sua experiência.</AppText>
            <View style={[styles.versionRow, wide && styles.versionRowWide]}>
              <View style={styles.versionPill}>
                <AppText style={styles.versionPillText}>Versão {APP_INFO.version}</AppText>
              </View>
              <AppText style={styles.buildText}>Build {APP_INFO.build}</AppText>
            </View>
          </View>
        </View>

        {/* Atualizações */}
        <View style={styles.updateCard}>
          <View style={styles.updateHeader}>
            <View style={styles.updateIcon}><Ionicons name="cloud-download-outline" size={20} color={Colors.blueBright} /></View>
            <View style={styles.updateCopy}>
              <AppText style={styles.updateTitle}>Atualizações</AppText>
              <AppText style={styles.updateSubtitle}>Distribuídas pelo Portal ELVANOQ Play</AppText>
            </View>
          </View>
          <View style={styles.statusRow} accessibilityLiveRegion="polite">
            {checkState === "checking"
              ? <ActivityIndicator size="small" color={Colors.blueBright} />
              : <Ionicons name={status.icon} size={16} color={status.color} />}
            <AppText style={[styles.statusText, { color: status.color }]}>{status.text}</AppText>
          </View>
          <View style={[styles.updateActions, wide && styles.updateActionsWide]}>
            <TVFocusable
              accessibilityRole="button"
              hasTVPreferredFocus
              disabled={checkState === "checking"}
              onPress={handleCheckUpdates}
              focusStyle={styles.primaryFocused}
              style={({ pressed }) => [styles.primaryButton, wide && styles.primaryButtonWide, pressed && styles.pressed, checkState === "checking" && styles.disabled]}
            >
              <Ionicons name="refresh" size={17} color={Colors.background} />
              <AppText style={styles.primaryButtonText}>{checkState === "checking" ? "Verificando…" : "Verificar atualizações"}</AppText>
            </TVFocusable>
            {checkState === "done" && updateResult?.hasUpdate ? (
              <TVFocusable
                accessibilityRole="button"
                onPress={() => setModalVisible(true)}
                focusStyle={styles.secondaryFocused}
                style={({ pressed }) => [styles.secondaryButton, pressed && styles.pressed]}
              >
                <Ionicons name="download-outline" size={17} color={Colors.text} />
                <AppText style={styles.secondaryButtonText}>Ver atualização</AppText>
              </TVFocusable>
            ) : null}
          </View>
          <View style={styles.divider} />
          <TVFocusable
            accessibilityRole="switch"
            accessibilityState={{ checked: autoUpdateOn }}
            accessibilityLabel="Verificar ao abrir o app"
            onPress={() => setPreference("autoUpdate", !autoUpdateOn)}
            focusStyle={styles.rowFocused}
            style={({ pressed }) => [styles.toggleRow, pressed && styles.pressed]}
          >
            <View style={styles.rowCopy}>
              <AppText style={styles.rowTitle}>Verificar ao abrir o app</AppText>
              <AppText style={styles.rowMeta}>Avisa quando houver uma nova versão</AppText>
            </View>
            <Switch focusable={false} pointerEvents="none" value={autoUpdateOn} trackColor={{ false: "#293246", true: Colors.blue }} thumbColor={Colors.white} />
          </TVFocusable>
        </View>

        {/* Novidades */}
        {current ? (
          <>
            <GroupLabel title={`NOVIDADES DA VERSÃO ${current.version.replace(/^v/, "")}`} />
            <View style={styles.group}>
              {current.changes.map((change, index) => (
                <ChangeRow key={`${current.version}-${index}`} change={change} divider={index > 0} />
              ))}
            </View>
          </>
        ) : null}
        {previous ? (
          <>
            <TVFocusable
              accessibilityRole="button"
              accessibilityState={{ expanded: showPrevious }}
              onPress={() => setShowPrevious((value) => !value)}
              focusStyle={styles.rowFocused}
              style={({ pressed }) => [styles.previousToggle, pressed && styles.pressed]}
            >
              <AppText style={styles.previousToggleText}>{showPrevious ? "Ocultar" : "Ver"} versão anterior ({previous.version.replace(/^v/, "")})</AppText>
              <Ionicons name={showPrevious ? "chevron-up" : "chevron-down"} size={15} color={Colors.blueBright} />
            </TVFocusable>
            {showPrevious ? (
              <View style={styles.group}>
                {previous.changes.map((change, index) => (
                  <ChangeRow key={`${previous.version}-${index}`} change={change} divider={index > 0} />
                ))}
              </View>
            ) : null}
          </>
        ) : null}

        {/* Recursos */}
        <GroupLabel title="RECURSOS" />
        <View style={styles.featureGrid}>
          {FEATURES.map((feature) => (
            <View key={feature.title} style={[styles.featureTile, wide && styles.featureTileWide]}>
              <View style={styles.featureIcon}><Ionicons name={feature.icon} size={18} color={Colors.blueBright} /></View>
              <AppText numberOfLines={1} style={styles.featureTitle}>{feature.title}</AppText>
              <AppText numberOfLines={2} style={styles.featureBody}>{feature.body}</AppText>
            </View>
          ))}
        </View>

        {/* Informações */}
        <GroupLabel title="INFORMAÇÕES" />
        <View style={styles.group}>
          <InfoRow label="Versão" value={`${APP_INFO.version} (build ${APP_INFO.build})`} />
          <InfoRow label="Aparelho" value={platformLabel} divider />
          <InfoRow label="Distribuição" value="Portal ELVANOQ Play" divider />
          <TVFocusable
            accessibilityRole="link"
            accessibilityLabel="Abrir o site elvanoqplay.app"
            onPress={openPortal}
            focusStyle={styles.rowFocused}
            style={({ pressed }) => [styles.infoRow, styles.dividerTop, pressed && styles.pressed]}
          >
            <AppText style={styles.infoLabel}>Site e suporte</AppText>
            <View style={styles.linkValue}>
              <AppText style={styles.linkText}>elvanoqplay.app</AppText>
              <Ionicons name="open-outline" size={14} color={Colors.blueBright} />
            </View>
          </TVFocusable>
        </View>

        <AppText style={styles.footer}>ELVANOQ · Sua mídia. Sua experiência.</AppText>
      </ScrollView>

      <UpdateModal result={updateResult} visible={modalVisible} onClose={handleCloseModal} />
    </View>
  );
}

function GroupLabel({ title }: { title: string }) {
  return <AppText style={styles.groupLabel}>{title}</AppText>;
}

function ChangeRow({ change, divider }: { change: ChangeItem; divider: boolean }) {
  // Etiqueta desconhecida não pode derrubar a tela Sobre.
  const colors = TAG_COLORS[change.tag] ?? TAG_COLORS.Melhoria;
  return (
    <View style={[styles.changeRow, divider && styles.dividerTop]}>
      <View style={[styles.changeTag, { backgroundColor: colors.backgroundColor }]}>
        <AppText style={[styles.changeTagText, { color: colors.color }]}>{change.tag}</AppText>
      </View>
      <AppText style={styles.changeText}>{change.text}</AppText>
    </View>
  );
}

function InfoRow({ label, value, divider = false }: { label: string; value: string; divider?: boolean }) {
  return (
    <View style={[styles.infoRow, divider && styles.dividerTop]}>
      <AppText style={styles.infoLabel}>{label}</AppText>
      <AppText numberOfLines={1} style={styles.infoValue}>{value}</AppText>
    </View>
  );
}

const styles = StyleSheet.create({
  screen: { flex: 1, backgroundColor: Colors.background },
  content: { gap: 18, paddingHorizontal: 20 },
  tvContent: { paddingHorizontal: 46 },
  wideContent: { width: "100%", maxWidth: 820, alignSelf: "center" },

  hero: { alignItems: "center", gap: 14, paddingTop: 6, paddingBottom: 4 },
  heroWide: { flexDirection: "row", alignItems: "center", gap: 22 },
  iconShadow: { borderRadius: 26, shadowColor: "#147DFF", shadowOpacity: 0.45, shadowRadius: 24, shadowOffset: { width: 0, height: 10 }, elevation: 10 },
  appIcon: { width: 104, height: 104, borderRadius: 26 },
  appIconWide: { width: 96, height: 96, borderRadius: 24 },
  heroCopy: { alignItems: "center", gap: 4 },
  heroCopyWide: { alignItems: "flex-start" },
  appName: { fontFamily: "Inter_700Bold", fontSize: 32, lineHeight: 38, letterSpacing: -1, color: Colors.text },
  appNameWide: { fontSize: 30, lineHeight: 36 },
  tagline: { fontSize: 13, color: Colors.muted },
  taglineWide: { fontSize: 12 },
  versionRow: { flexDirection: "row", alignItems: "center", gap: 10, marginTop: 6 },
  versionRowWide: { marginTop: 8 },
  versionPill: { paddingHorizontal: 11, paddingVertical: 5, borderRadius: Radii.pill, borderWidth: 1, borderColor: "rgba(127,178,255,0.32)", backgroundColor: "rgba(127,178,255,0.10)" },
  versionPillText: { fontFamily: "Inter_700Bold", fontSize: 12, color: Colors.blueBright },
  buildText: { fontFamily: "Inter_500Medium", fontSize: 11, color: Colors.subtle },

  updateCard: { gap: 12, padding: 16, borderRadius: 20, borderWidth: 1, borderColor: "rgba(127,178,255,0.18)", backgroundColor: "rgba(47,123,255,0.08)" },
  updateHeader: { flexDirection: "row", alignItems: "center", gap: 12 },
  updateIcon: { width: 40, height: 40, alignItems: "center", justifyContent: "center", borderRadius: 12, backgroundColor: "rgba(127,178,255,0.12)" },
  updateCopy: { flex: 1, gap: 2 },
  updateTitle: { fontFamily: "Inter_700Bold", fontSize: 16, color: Colors.text },
  updateSubtitle: { fontSize: 12, color: Colors.muted },
  statusRow: { flexDirection: "row", alignItems: "center", gap: 8, paddingHorizontal: 12, paddingVertical: 10, borderRadius: 12, backgroundColor: "rgba(7,11,20,0.5)" },
  statusText: { flex: 1, fontFamily: "Inter_500Medium", fontSize: 12, lineHeight: 16 },
  updateActions: { gap: 8 },
  updateActionsWide: { flexDirection: "row" },
  primaryButton: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 20, borderRadius: 14, backgroundColor: BRAND.colors.textPrimary },
  primaryButtonWide: { alignSelf: "flex-start" },
  primaryButtonText: { fontFamily: "Inter_600SemiBold", fontSize: 14, color: Colors.background },
  primaryFocused: { borderWidth: 2, borderColor: Colors.blueBright, transform: [{ scale: 1.04 }] },
  secondaryButton: { minHeight: 48, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, paddingHorizontal: 20, borderRadius: 14, borderWidth: 1, borderColor: "rgba(244,248,255,0.22)", backgroundColor: "rgba(17,27,45,0.82)" },
  secondaryButtonText: { fontFamily: "Inter_600SemiBold", fontSize: 14, color: Colors.text },
  secondaryFocused: { borderWidth: 2, borderColor: Colors.blueBright, backgroundColor: "rgba(255,255,255,0.14)", transform: [{ scale: 1.04 }] },
  divider: { height: StyleSheet.hairlineWidth, backgroundColor: "rgba(190,222,255,0.16)" },
  toggleRow: { minHeight: 52, flexDirection: "row", alignItems: "center", gap: 12, borderRadius: 12 },
  rowFocused: { borderWidth: 2, borderColor: Colors.blueBright, backgroundColor: "rgba(127,178,255,0.08)", transform: [{ scale: 1 }] },
  rowCopy: { flex: 1, gap: 2 },
  rowTitle: { fontFamily: "Inter_600SemiBold", fontSize: 14, color: Colors.text },
  rowMeta: { fontSize: 11, color: Colors.muted },

  groupLabel: { marginBottom: -8, paddingHorizontal: 4, fontFamily: "Inter_700Bold", fontSize: 11, letterSpacing: 1.1, color: Colors.muted },
  group: { overflow: "hidden", borderRadius: 16, borderWidth: 1, borderColor: "rgba(190,222,255,0.10)", backgroundColor: "rgba(13,20,34,0.72)" },
  dividerTop: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(190,222,255,0.14)" },
  changeRow: { flexDirection: "row", alignItems: "flex-start", gap: 10, paddingHorizontal: 14, paddingVertical: 12 },
  changeTag: { minWidth: 68, alignItems: "center", paddingHorizontal: 6, paddingVertical: 3, borderRadius: 6 },
  changeTagText: { fontFamily: "Inter_700Bold", fontSize: 9, letterSpacing: 0.3 },
  changeText: { flex: 1, fontSize: 13, lineHeight: 18, color: "#D6DEEB" },
  previousToggle: { alignSelf: "flex-start", flexDirection: "row", alignItems: "center", gap: 6, marginTop: -6, paddingHorizontal: 8, paddingVertical: 8, borderRadius: 10 },
  previousToggleText: { fontFamily: "Inter_600SemiBold", fontSize: 12, color: Colors.blueBright },

  featureGrid: { flexDirection: "row", flexWrap: "wrap", gap: 10 },
  featureTile: { width: "48.4%", gap: 6, padding: 14, borderRadius: 16, borderWidth: 1, borderColor: "rgba(190,222,255,0.10)", backgroundColor: "rgba(13,20,34,0.72)" },
  featureTileWide: { width: "23.6%" },
  featureIcon: { width: 32, height: 32, alignItems: "center", justifyContent: "center", borderRadius: 9, backgroundColor: "rgba(127,178,255,0.10)" },
  featureTitle: { fontFamily: "Inter_600SemiBold", fontSize: 13, color: Colors.text },
  featureBody: { fontSize: 11, lineHeight: 15, color: Colors.muted },

  infoRow: { minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "space-between", gap: 12, paddingHorizontal: 14 },
  infoLabel: { fontSize: 13, color: Colors.muted },
  infoValue: { flexShrink: 1, fontFamily: "Inter_600SemiBold", fontSize: 13, color: Colors.text },
  linkValue: { flexDirection: "row", alignItems: "center", gap: 5 },
  linkText: { fontFamily: "Inter_600SemiBold", fontSize: 13, color: Colors.blueBright },
  footer: { alignSelf: "center", marginTop: 4, fontSize: 10, color: Colors.subtle },
  pressed: { opacity: 0.74, transform: [{ scale: 0.99 }] },
  disabled: { opacity: 0.55 },
});

const modalStyles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: "rgba(0,0,0,0.72)", justifyContent: "center", alignItems: "center", paddingHorizontal: 20 },
  sheet: { width: "100%", maxWidth: 480, borderRadius: 20, backgroundColor: "#0D111A", borderWidth: 1, borderColor: "rgba(255,255,255,0.12)", overflow: "hidden", ...Shadows.card },
  header: { flexDirection: "row", alignItems: "center", gap: 12, padding: 18, borderBottomWidth: 1, borderBottomColor: "rgba(255,255,255,0.08)" },
  headerIcon: { width: 46, height: 46, alignItems: "center", justifyContent: "center", borderRadius: 14, backgroundColor: "rgba(59,130,246,0.15)" },
  headerCopy: { flex: 1, gap: 3 },
  headerTitle: { fontFamily: "Inter_700Bold", fontSize: 15, color: Colors.text },
  headerSub: { fontSize: 11, color: Colors.muted },
  closeBtn: { width: 34, height: 34, alignItems: "center", justifyContent: "center", borderRadius: 10, backgroundColor: "rgba(255,255,255,0.07)" },
  metaRow: { flexDirection: "row", flexWrap: "wrap", gap: 12, paddingHorizontal: 18, paddingTop: 14 },
  metaItem: { flexDirection: "row", alignItems: "center", gap: 5 },
  metaText: { fontFamily: "Inter_600SemiBold", fontSize: 12, color: Colors.text },
  metaTextSub: { fontSize: 11, color: Colors.subtle },
  notesScroll: { maxHeight: 200 },
  notesContent: { paddingHorizontal: 18, paddingTop: 14, paddingBottom: 4, gap: 6 },
  notesTitle: { fontFamily: "Inter_600SemiBold", fontSize: 12, color: Colors.text },
  notesBody: { fontSize: 11, lineHeight: 17, color: Colors.muted },
  errorRow: { flexDirection: "row", alignItems: "flex-start", gap: 8, marginHorizontal: 18, marginTop: 12, padding: 10, borderRadius: 10, backgroundColor: "rgba(229,9,20,0.12)" },
  errorText: { flex: 1, fontSize: 11, color: "#FF8B91" },
  progressText: { fontSize: 12, color: Colors.muted, textAlign: "center", paddingHorizontal: 18 },
  actions: { gap: 8, padding: 16 },
  installBtn: { minHeight: 50, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 9, borderRadius: 14, borderWidth: 1, borderColor: "rgba(255,255,255,0.82)", backgroundColor: Colors.white },
  installText: { fontFamily: "Inter_600SemiBold", fontSize: 14, color: Colors.background },
  releaseBtn: { minHeight: 44, flexDirection: "row", alignItems: "center", justifyContent: "center", gap: 8, borderRadius: 12, borderWidth: 1, borderColor: Colors.border, backgroundColor: "rgba(255,255,255,0.05)" },
  releaseBtnText: { fontFamily: "Inter_500Medium", fontSize: 13, color: Colors.text },
  cancelBtn: { minHeight: 44, alignItems: "center", justifyContent: "center", borderRadius: 12 },
  cancelText: { fontFamily: "Inter_500Medium", fontSize: 13, color: Colors.subtle },
});
