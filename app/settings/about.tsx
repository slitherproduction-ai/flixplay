import { Ionicons } from "@expo/vector-icons";
import { appLocale } from "@/core/i18n";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useRouter } from "expo-router";
import { useCallback, useState, type ReactNode } from "react";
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
import { LinearGradient } from "expo-linear-gradient";
import Svg, { Circle } from "react-native-svg";
import { PremiumTopBar } from "@/components/premium-screen";
import { TVFocusable } from "@/components/tv-focusable";
import { AppText } from "@/components/ui";
import { APP_INFO } from "@/constants/app";
import { PORTAL_ORIGIN } from "@/constants/portal";
import { Colors, Shadows } from "@/constants/theme";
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
    version: "v2.17.92",
    label: "Atual",
    date: "2026.12",
    changes: [
      { tag: "Correção", text: "Lista vencida agora aparece como \"A lista venceu\" em vez de \"A resposta não é uma lista\"." },
    ],
  },
  {
    version: "v2.17.91",
    date: "2026.12",
    changes: [
      { tag: "Correção", text: "Na TV, a barra de tempo de filmes e episódios agora recebe o foco: o botão Pausar não toma mais o foco de volta. Com os controles escondidos, ▲ vai direto para a barra." },
    ],
  },
  {
    version: "v2.17.90",
    date: "2026.12",
    changes: [
      { tag: "Novidade", text: "Nova identidade ELVANOQ Play: ícone, logo e abertura com o símbolo EP." },
      { tag: "Melhoria", text: "Aplicativo mais leve: cerca de 4 MB a menos para baixar e instalar." },
    ],
  },
  {
    version: "v2.17.89",
    date: "2026.12",
    changes: [
      { tag: "Correção", text: "Na TV, o controle remoto alcança a barra de tempo de filmes e episódios." },
    ],
  },
  {
    version: "v2.17.88",
    date: "2026.12",
    changes: [
      { tag: "Melhoria", text: "TV ao Vivo com o mesmo fundo de Filmes e Séries, duração dos filmes nos Detalhes e o foco voltando ao título ao sair dos Detalhes." },
    ],
  },
  {
    version: "v2.17.87",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Smart Connection nos Ajustes: escolha o servidor DNS, abra o diagnóstico ou restaure o padrão." },
    ],
  },
  {
    version: "v2.17.86",
    date: "2026.11",
    changes: [
      { tag: "Correção", text: "Android TV: seleção de qualidade dos canais acessível pelo controle remoto, com indicação das fontes realmente disponíveis." },
      { tag: "Melhoria", text: "Atualizações de estabilidade, desempenho e navegação do catálogo nas plataformas compatíveis." },
    ],
  },
  {
    version: "v2.17.85",
    date: "2026.11",
    changes: [
      { tag: "Novidade", text: "Visual novo na TV, o mesmo de todas as versões: Início, TV ao Vivo, Player, Detalhes, Ajustes e Sobre com textos mais calmos e foco discreto." },
    ],
  },
  {
    version: "v2.17.84",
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
// Redesign autoral (canvas "Direção autoral · Sobre"): o fundo do ELVANOQ no
// topo, a versão como título, o estado da verificação numa frase, o que mudou,
// as versões anteriores em índice e a ficha do aplicativo. Sem caixas: seções
// separadas por linhas finas.

type CheckState = "idle" | "checking" | "done";

const BACKDROP_TV = require("@/assets/images/brand/ELVANOQ_login_tv_backdrop_v5.jpg");
const BACKDROP_MOBILE = require("@/assets/images/brand/ELVANOQ_login_mobile_backdrop_v5.jpg");
const MARK = require("@/assets/images/brand/ELVANOQ_mark.png");
const WORDMARK = require("@/assets/images/brand/ELVANOQ_wordmark_white_transparent.png");
const A = { text: "#EEF2F8", sub: "#B8C1CE", muted: "#8C97A8", faint: "#7C8797", line: "rgba(238,242,248,0.10)", link: "#7FB2FF", ok: "#5EE0A8", bg: "#080B11" };

/** "2026.11" → "novembro de 2026" (no idioma do app). */
function releaseMonth(date: string): string {
  const [year, month] = date.split(".").map((part) => Number(part));
  if (!year || !month) return date;
  try {
    return new Date(year, month - 1, 1).toLocaleDateString(appLocale(), { month: "long", year: "numeric" });
  } catch {
    return date;
  }
}

function previousVersions(currentVersion: string): VersionEntry[] {
  const normalized = currentVersion.startsWith("v") ? currentVersion : `v${currentVersion}`;
  const index = VERSION_HISTORY.findIndex((entry) => entry.version === normalized);
  return VERSION_HISTORY.slice((index >= 0 ? index : 0) + 1);
}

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
  const [showAll, setShowAll] = useState(false);

  const wide = tvMode || isTabletLandscape;
  const current = CHANGELOG[0];
  const autoUpdateOn = autoUpdate !== false;
  const older = previousVersions(APP_INFO.version);
  const visibleOlder = showAll ? older : older.slice(0, 3);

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

  // Estado da última verificação, numa frase (sem alertas).
  let status: { icon: keyof typeof Ionicons.glyphMap; color: string; text: string } = {
    icon: "time-outline",
    color: A.muted,
    text: autoUpdateOn ? "Verificação automática ao abrir o app" : "Verificação automática desligada",
  };
  if (checkState === "checking") status = { icon: "sync-outline", color: A.link, text: "Consultando o Portal ELVANOQ Play…" };
  else if (actionError) status = { icon: "alert-circle-outline", color: "#FF8B91", text: actionError };
  else if (checkState === "done" && updateResult?.hasUpdate) status = { icon: "arrow-up-circle-outline", color: A.link, text: `Nova versão ${updateResult.latestVersion ?? ""} disponível` };
  else if (checkState === "done") status = { icon: "checkmark", color: A.ok, text: "É a versão mais recente. Verificado agora." };

  const device = tvMode ? "Android TV" : isTablet ? "Tablet" : "Smartphone";

  const st = tvMode ? tvStyles : styles;
  const hero = (
    <View style={st.hero}>
      <View style={st.identity}>
        <View style={st.ring}>
          <Svg width={tvMode ? 40.5 : 56} height={tvMode ? 40.5 : 56} viewBox="0 0 56 56" style={StyleSheet.absoluteFill}>
            <Circle cx={28} cy={28} r={26} fill="none" stroke={A.text} strokeWidth={1.6} />
          </Svg>
          <Image source={MARK} contentFit="contain" style={st.mark} accessibilityLabel="ELVANOQ Play" />
        </View>
        <View>
          <AppText style={st.appName}>{APP_INFO.name}</AppText>
          <AppText style={st.platform}>{`para ${device}`}</AppText>
        </View>
      </View>
      <AppText style={st.version}>{`Versão ${APP_INFO.version}`}</AppText>
      {current ? <AppText style={st.released}>{`Lançada em ${releaseMonth(current.date)}`}</AppText> : null}
      <View style={st.statusRow} accessibilityLiveRegion="polite">
        {checkState === "checking"
          ? <ActivityIndicator size="small" color={A.link} />
          : <Ionicons name={status.icon} size={tvMode ? 12 : 16} color={status.color} />}
        <AppText style={[st.statusText, actionError ? { color: status.color } : null]}>{status.text}</AppText>
      </View>
      <View style={st.actions}>
        <TVFocusable
          accessibilityRole="button"
          hasTVPreferredFocus
          disabled={checkState === "checking"}
          onPress={handleCheckUpdates}
          focusStyle={st.focus}
          style={({ pressed }) => [st.primary, pressed && st.pressed, checkState === "checking" && st.disabled]}
        >
          <AppText style={st.primaryText}>{checkState === "checking" ? "Verificando…" : "Verificar atualizações"}</AppText>
        </TVFocusable>
        {checkState === "done" && updateResult?.hasUpdate ? (
          <TVFocusable
            accessibilityRole="button"
            onPress={() => setModalVisible(true)}
            focusStyle={st.focus}
            style={({ pressed }) => [st.secondary, pressed && st.pressed]}
          >
            <AppText style={st.secondaryText}>Ver atualização</AppText>
          </TVFocusable>
        ) : null}
        <TVFocusable
          accessibilityRole="switch"
          accessibilityState={{ checked: autoUpdateOn }}
          accessibilityLabel="Verificar ao abrir o app"
          onPress={() => setPreference("autoUpdate", !autoUpdateOn)}
          focusStyle={st.focus}
          style={({ pressed }) => [st.secondary, pressed && st.pressed]}
        >
          <AppText style={st.secondaryText}>Ao abrir</AppText>
          <Switch focusable={false} pointerEvents="none" value={autoUpdateOn} trackColor={{ false: "#2A3240", true: "#2F7BFF" }} thumbColor={Colors.white} style={st.switch} />
        </TVFocusable>
      </View>
    </View>
  );

  const sections = (
    <>
      {current ? (
        <Section label="O que mudou" first={wide}>
          {current.changes.map((change, index) => (
            <AppText key={`${current.version}-${index}`} style={[st.newsText, index === 0 && st.newsLead]}>{change.text}</AppText>
          ))}
        </Section>
      ) : null}
      {older.length ? (
        <Section
          label="Versões anteriores"
          action={older.length > 3 ? { label: showAll ? "Ver menos" : "Ver todas", onPress: () => setShowAll((value) => !value) } : undefined}
        >
          {visibleOlder.map((entry, index) => (
            <View key={entry.version} style={[st.olderRow, index > 0 && st.rowDivider]}>
              <AppText style={st.olderVersion}>{entry.version.replace(/^v/, "")}</AppText>
              <AppText numberOfLines={showAll ? undefined : 2} style={st.olderText}>{entry.changes[0]?.text ?? ""}</AppText>
            </View>
          ))}
        </Section>
      ) : null}
      <Section label="Ficha do aplicativo">
        <View style={[st.credits, wide && st.creditsWide]}>
          <Credit label="Build" value={String(APP_INFO.build)} wide={wide} />
          <Credit label="Aparelho" value={device} wide={wide} />
          <Credit label="Distribuição" value="Portal ELVANOQ" wide={wide} />
          <TVFocusable
            accessibilityRole="link"
            accessibilityLabel="Abrir o site elvanoqplay.app"
            onPress={openPortal}
            focusStyle={st.focus}
            style={({ pressed }) => [st.credit, wide && st.creditWide, pressed && st.pressed]}
          >
            <AppText style={st.creditLabel}>Suporte</AppText>
            <AppText style={[st.creditValue, { color: A.link }]}>elvanoqplay.app</AppText>
          </TVFocusable>
        </View>
      </Section>
    </>
  );

  if (wide) {
    return (
      <View style={[st.screen, st.row]}>
        <View style={[st.leftColumn, tvMode && st.leftColumnTv]}>
          <Image source={BACKDROP_TV} contentFit="cover" style={[StyleSheet.absoluteFill, st.backdropImage]} />
          <LinearGradient colors={["rgba(8,11,17,0.3)", "rgba(8,11,17,0.6)", A.bg]} locations={[0, 0.45, 0.92]} style={StyleSheet.absoluteFill} />
          {!tvMode ? <PremiumTopBar title="" onBack={() => router.back()} /> : (
            <View style={st.tvTopRow}>
              <AppText style={st.tvBack}>Voltar · Ajustes</AppText>
              <Image source={WORDMARK} contentFit="contain" style={st.tvWordmark} accessibilityLabel="ELVANOQ" />
            </View>
          )}
          <View style={st.heroBottom}>{hero}</View>
        </View>
        <ScrollView showsVerticalScrollIndicator={false} style={st.rightColumn} contentContainerStyle={[st.rightContent, tvMode && st.rightContentTv, { paddingBottom: insets.bottom + 40 }]}>
          {sections}
          <AppText style={st.footer}>Sua mídia. Sua experiência.</AppText>
        </ScrollView>
        <UpdateModal result={updateResult} visible={modalVisible} onClose={handleCloseModal} />
      </View>
    );
  }

  return (
    <View style={st.screen}>
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: insets.bottom + 40 }}>
        <View style={[st.phoneTop, { paddingTop: insets.top + 8 }]}>
          <Image source={BACKDROP_MOBILE} contentFit="cover" style={[StyleSheet.absoluteFill, st.backdropImage]} />
          <LinearGradient colors={["rgba(8,11,17,0.25)", "rgba(8,11,17,0.55)", A.bg]} locations={[0, 0.45, 1]} style={StyleSheet.absoluteFill} />
          <PremiumTopBar title="" onBack={() => router.back()} />
          <View style={st.phoneHero}>{hero}</View>
        </View>
        <View style={st.phoneSections}>
          {sections}
          <AppText style={st.footer}>Sua mídia. Sua experiência.</AppText>
        </View>
      </ScrollView>
      <UpdateModal result={updateResult} visible={modalVisible} onClose={handleCloseModal} />
    </View>
  );
}

function Section({ label, children, action, first = false }: { label: string; children: ReactNode; action?: { label: string; onPress: () => void }; first?: boolean }) {
  const st = useTVMode() ? tvStyles : styles;
  return (
    <View style={[st.section, first && st.sectionFirst]}>
      <View style={st.sectionHead}>
        <AppText style={st.sectionLabel}>{label}</AppText>
        {action ? (
          <TVFocusable accessibilityRole="button" onPress={action.onPress} focusStyle={st.focus} hitSlop={10} style={({ pressed }) => [st.sectionAction, pressed && st.pressed]}>
            <AppText style={st.sectionActionText}>{action.label}</AppText>
          </TVFocusable>
        ) : null}
      </View>
      {children}
    </View>
  );
}

function Credit({ label, value, wide }: { label: string; value: string; wide: boolean }) {
  const st = useTVMode() ? tvStyles : styles;
  return (
    <View style={[st.credit, wide && st.creditWide]}>
      <AppText style={st.creditLabel}>{label}</AppText>
      <AppText numberOfLines={1} style={st.creditValue}>{value}</AppText>
    </View>
  );
}

const rawStyles = {
  screen: { flex: 1, backgroundColor: A.bg },
  row: { flexDirection: "row" },
  backdropImage: { opacity: 0.5 },

  phoneTop: { minHeight: 420, overflow: "hidden" },
  phoneHero: { paddingHorizontal: 24, paddingTop: 110 },
  phoneSections: { paddingHorizontal: 24 },

  leftColumn: { width: 460, overflow: "hidden", paddingHorizontal: 40, paddingTop: 24, paddingBottom: 40 },
  // TV: coluna da arte de 500 px do canvas, com padding 36 44 44 48 (escala abaixo).
  leftColumnTv: { width: 500, paddingTop: 36, paddingRight: 44, paddingBottom: 44, paddingLeft: 48 },
  rightContentTv: { paddingLeft: 40, paddingRight: 48, paddingTop: 36 },
  tvTopRow: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  tvBack: { fontSize: 14, color: A.faint },
  tvWordmark: { width: 80, height: 15, opacity: 0.9 },
  heroBottom: { flex: 1, justifyContent: "flex-end" },
  rightColumn: { flex: 1, borderLeftWidth: StyleSheet.hairlineWidth, borderLeftColor: A.line },
  rightContent: { paddingHorizontal: 40, paddingTop: 24 },

  hero: { gap: 0 },
  identity: { flexDirection: "row", alignItems: "center", gap: 12 },
  ring: { width: 56, height: 56, alignItems: "center", justifyContent: "center" },
  mark: { width: 24, height: 24 },
  appName: { fontFamily: "Inter_600SemiBold", fontSize: 15, color: A.text },
  platform: { marginTop: 2, fontSize: 13, color: A.muted },
  version: { marginTop: 22, fontFamily: "Inter_700Bold", fontSize: 34, lineHeight: 40, letterSpacing: -0.85, color: A.text },
  released: { marginTop: 6, fontSize: 15, color: "#A9B3C2" },
  statusRow: { marginTop: 22, flexDirection: "row", alignItems: "center", gap: 8 },
  statusText: { flex: 1, fontSize: 14, lineHeight: 19, color: "#C5CDD9" },
  actions: { marginTop: 18, flexDirection: "row", flexWrap: "wrap", gap: 10 },
  primary: { height: 44, paddingHorizontal: 18, borderRadius: 12, alignItems: "center", justifyContent: "center", backgroundColor: A.text },
  primaryText: { fontFamily: "Inter_600SemiBold", fontSize: 14, color: A.bg },
  secondary: { height: 44, paddingHorizontal: 16, borderRadius: 12, flexDirection: "row", alignItems: "center", gap: 8, borderWidth: 1, borderColor: "rgba(238,242,248,0.16)" },
  secondaryText: { fontFamily: "Inter_500Medium", fontSize: 14, color: A.text },
  switch: { transform: [{ scale: 0.8 }] },
  focus: { borderWidth: 1.5, borderColor: "rgba(238,242,248,0.6)", backgroundColor: "rgba(238,242,248,0.10)", transform: [{ scale: 1 }] },

  section: { marginTop: 40, paddingTop: 22, borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: A.line },
  sectionFirst: { marginTop: 0 },
  sectionHead: { flexDirection: "row", alignItems: "baseline", justifyContent: "space-between" },
  sectionLabel: { fontSize: 13, color: A.muted },
  sectionAction: { paddingVertical: 4, paddingHorizontal: 6, borderRadius: 8 },
  sectionActionText: { fontSize: 13, color: A.link },
  newsText: { marginTop: 10, fontSize: 15, lineHeight: 23, color: A.sub },
  newsLead: { fontFamily: "Inter_600SemiBold", fontSize: 18, lineHeight: 26, color: A.text },
  olderRow: { flexDirection: "row", gap: 14, paddingVertical: 14 },
  rowDivider: { borderTopWidth: StyleSheet.hairlineWidth, borderTopColor: "rgba(238,242,248,0.07)" },
  olderVersion: { width: 76, fontFamily: "Inter_600SemiBold", fontSize: 15, color: A.text },
  olderText: { flex: 1, fontSize: 14, lineHeight: 20, color: A.sub },
  credits: { marginTop: 18, flexDirection: "row", flexWrap: "wrap", rowGap: 20 },
  creditsWide: {},
  credit: { width: "50%", paddingRight: 12, borderRadius: 8 },
  creditWide: { width: "25%" },
  creditLabel: { fontSize: 11, letterSpacing: 0.9, color: A.faint },
  creditValue: { marginTop: 3, fontFamily: "Inter_600SemiBold", fontSize: 16, color: A.text },
  footer: { alignSelf: "center", marginTop: 44, fontSize: 13, color: A.faint },
  pressed: { opacity: 0.74 },
  disabled: { opacity: 0.55 },
} as const;

/** TV: medidas do canvas (1324×745) × 0,725 na tela de 960×540 dp. */
const SCALED_KEYS = new Set(["fontSize", "lineHeight", "letterSpacing", "width", "height", "minHeight", "gap", "rowGap", "columnGap", "borderRadius", "marginTop", "marginBottom", "paddingTop", "paddingBottom", "paddingLeft", "paddingRight", "paddingHorizontal", "paddingVertical", "paddingRight", "minWidth"]);
function scaleStyles<T extends Record<string, Record<string, unknown>>>(input: T, factor: number): T {
  const out: Record<string, Record<string, unknown>> = {};
  for (const [name, style] of Object.entries(input)) {
    const next: Record<string, unknown> = {};
    for (const [key, value] of Object.entries(style)) {
      next[key] = SCALED_KEYS.has(key) && typeof value === "number" ? Math.round(value * factor * 10) / 10 : value;
    }
    out[name] = next;
  }
  return out as T;
}

const styles = StyleSheet.create(rawStyles as never) as unknown as typeof rawStyles;
const tvStyles = StyleSheet.create(scaleStyles(rawStyles as Record<string, Record<string, unknown>>, 0.725) as never) as unknown as typeof rawStyles;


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
