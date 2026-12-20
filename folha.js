// folha.js — Página de uma folha de cânticos (fase 6a: um cântico por página)
// Também tem o que a folha e o editor da folha partilham: o estado da folha aberta,
// os cânticos lidos (cache) e o cartão de cada cântico (desenharCanticoDaFolha).

import { navigate, sinalPagina } from "./router.js";
import { dbApi } from "./db-init.js";
import * as folhas from "./folhas.js";
import { preferencias, visibilidade } from "./preferencias.js";
import { parseChordPro, renderizarCantico, lerCapo, tonalidade, descreverTom, converterAcorde, escaparHtml } from "./parser.js";
import {
	abrirJanela, criarTransposicao, ajustarTamanhoLetra, dataPorExtenso, urlQRCode, mostrarEstado,
	criarBalao, ligarGestos, ligarZoomLetra, animarEntrada, abrirCamada, definirMenuPagina, definirTamanhoProprio,
	avisar, confirmar, notificar, copiarTexto, partilharLink
} from "./ui.js";
import { abrirOverlayExportacao } from "./exportador.js";

// =============================================================================
// SECÇÃO 1: Estado da folha aberta (usado pela folha, pelo editor, pelo painel e pela exportação)
// =============================================================================

export const estadoFolha = {
	folha: null,
	indice: [],
	canticosCache: {},
	momentoAtivo: 0,
	ocultarLocal: null,	// menu "Mostrar": escolha deste dispositivo para a folha aberta (null = predefinição da folha)
	ultimo: null,		// "momentoId|canticoId" do cântico onde se estava (ao reabrir, volta-se a ele)
	tamanhos: {},		// "momentoId|canticoId" → tamanho da letra escolhido para esse cântico (px), neste dispositivo
	tonsDaFolha: {},	// tons definidos no editor da folha (para o "Repor" da transposição)
	caposDaFolha: {}	// capos definidos no editor da folha (null = o capo do cântico)
};

/** Prepara o estado para uma folha que se acabou de abrir */
export async function abrirFolhaNoEstado(folha) {
	estadoFolha.folha = folha;
	estadoFolha.momentoAtivo = 0;
	// Os cânticos são lidos de novo ao abrir uma folha (podem ter sido editados entretanto)
	estadoFolha.canticosCache = {};
	estadoFolha.indice = await dbApi.carregarIndice();
}

/** Um cântico da folha: { meta (do índice), dados (ChordPro lido), capo (do cântico) }, ou null se já não existir */
export async function carregarCantico(canticoId) {
	if (estadoFolha.canticosCache[canticoId]) return estadoFolha.canticosCache[canticoId];

	const meta = estadoFolha.indice.find(c => c.id === canticoId);
	if (!meta) return null;

	const docData = await dbApi.carregarCantico(canticoId);
	if (!docData) return null;

	const dados = parseChordPro(docData.conteudoChordPro);
	estadoFolha.canticosCache[canticoId] = { meta, dados, capo: lerCapo(dados.meta.capo || docData.capo) };
	return estadoFolha.canticosCache[canticoId];
}

export function obterEntrada(momentoId, canticoId) {
	const momento = estadoFolha.folha?.momentos.find(m => m.id === momentoId);
	return momento?.canticos.find(c => c.canticoId === canticoId) || null;
}

// =============================================================================
// SECÇÃO 2: O cartão de um cântico numa folha (folha e editor da folha)
// =============================================================================

/**
 * Desenha um cântico de uma folha.
 * @param {object} entrada - { canticoId, seccoes, tom, capo, notas } da folha
 *   tom: semitons do tom que soa; capo: capo escolhido (sem ele, o do cântico)
 * @param {object} momento - o momento onde está
 * @param {object} canticoData - de carregarCantico()
 * @param {object} opcoes
 *   edicao: true no editor (botões editar/remover; sem autor nem categorias)
 *   referencia, capoReferencia: para onde o "Repor" volta (semitons; capo, null = o do cântico)
 *   aoTranspor(semitons, capo), aoEditar(), aoRemover()
 */
export function desenharCanticoDaFolha(entrada, momento, canticoData, opcoes = {}) {
	const { edicao = false, referencia = 0, capoReferencia = null, aoTranspor = null, aoEditar = null, aoRemover = null } = opcoes;
	const desenho = preferencias.opcoesDesenho();
	const { meta, dados } = canticoData;
	const capoOriginal = canticoData.capo || 0;
	const semitons = entrada.tom || 0;
	const capo = capoDaEntrada(entrada);
	const tomOriginal = dados.meta.key || meta.tom;
	const t = tonalidade({ tom: tomOriginal, capoOriginal, semitons, capo });
	const tomCantico = descreverTom(tonalidade({ tom: tomOriginal, capoOriginal }), desenho.notacao);
	const autor = dados.meta.author || meta.autor;
	const categorias = Array.isArray(meta.categorias) ? meta.categorias : [];

	const div = document.createElement("div");
	div.className = "folha-cantico cantico-conteudo";
	div.dataset.canticoId = entrada.canticoId;
	div.dataset.momentoId = momento.id;
	div.innerHTML = `
		<div class="folha-cantico-cabecalho">
			<div class="folha-cantico-info">
				<span class="folha-cantico-titulo">${escaparHtml(dados.meta.title || meta.titulo)}</span>
				${!edicao && autor ? `<span class="folha-cantico-autor">${escaparHtml(autor)}</span>` : ""}
				${tomCantico ? `<span class="folha-cantico-tom">Tom: ${escaparHtml(tomCantico)}</span>` : ""}
				${!edicao && categorias.length ? `<span class="folha-cantico-categorias">${escaparHtml(categorias.join(" · "))}</span>` : ""}
				${entrada.notas ? `<span class="folha-cantico-notas">${escaparHtml(entrada.notas)}</span>` : ""}
			</div>
			<div class="btn-main btn-normal"></div>
		</div>
		<div class="cantico-letra">${renderizarCantico(dados, t.desvio, entrada.seccoes, { ...desenho, tom: tomOriginal })}</div>
	`;

	const botoes = div.querySelector(".btn-main");
	if (desenho.mostrarAcordes) {
		const transp = criarTransposicao({
			tom: tomOriginal, capoOriginal, semitons, capo, referencia, capoReferencia, notacao: desenho.notacao
		});
		transp.addEventListener("transposicao", (e) => aoTranspor?.(e.detail.semitons, e.detail.capo));
		botoes.appendChild(transp);
	}

	const abrir = botao("btn-abre-cantico", "Abrir cântico", "↗");
	abrir.addEventListener("click", () => {
		window.open(`#/cantico?id=${encodeURIComponent(entrada.canticoId)}`, "_blank");
	});
	botoes.appendChild(abrir);

	if (edicao) {
		const editar = botao("btn-editar-entrada", "Editar", "✎");
		editar.addEventListener("click", () => aoEditar?.());
		const remover = botao("btn-apagar btn-remover-entrada", "Remover", "✕");
		remover.addEventListener("click", () => aoRemover?.());
		botoes.append(editar, remover);
	}
	return div;
}

// Capo escolhido numa entrada da folha (null = o capo do cântico)
export function capoDaEntrada(entrada) {
	const n = entrada?.capo;
	return Number.isInteger(n) && n >= 0 && n < 12 ? n : null;
}

/** Muda o tom e o capo de uma entrada; o capo igual ao do cântico não se grava */
export function transporEntrada(entrada, semitons, capo, capoOriginal = 0) {
	entrada.tom = semitons;
	if (capo === undefined || capo === null || capo === capoOriginal) delete entrada.capo;
	else entrada.capo = capo;
}

function botao(classe, titulo, texto) {
	const b = document.createElement("button");
	b.type = "button";
	b.className = classe;
	b.title = titulo;
	b.textContent = texto;
	return b;
}

// =============================================================================
// SECÇÃO 3: Página (fase 6a: um cântico por página)
//   Barra: ← · título · ✎ · ⋮
//   Índice: ao lado em ecrãs largos; no telemóvel, flutuante (meio da navegação de baixo)
//   Navegação: ‹ momento · n de N › em baixo; deslizar e ← → também mudam de cântico
//   Balão de tom e capo em baixo à direita (aplica-se ao cântico da página)
// =============================================================================

const leitura = {
	paginas: [],	// [{ momento, entrada, pos, total }] pela ordem da folha
	atual: 0,
	balao: null,
	indiceFlutuante: null
};

export async function renderFolha(folhaId) {
	const app = document.getElementById("app");
	if (!app) return;

	app.innerHTML = `
		<header class="barra">
			<button type="button" class="icone" id="btn-voltar" title="Voltar">←</button>
			<div class="barra-titulo">
				<h1 id="folha-titulo">Folha</h1>
				<div class="barra-sub" id="folha-sub"></div>
			</div>
			<button type="button" class="icone" id="btn-editar-folha" title="Editar folha" hidden>✎</button>
			<button type="button" class="icone" id="btn-menu" title="Menu" aria-haspopup="dialog">⋮</button>
		</header>
		<div class="leitura-corpo" id="folha-corpo">
			<nav class="leitura-indice" id="folha-indice-lateral" aria-label="Índice da folha"></nav>
			<main class="leitura-pagina" id="folha-conteudo"></main>
		</div>
	`;
	document.getElementById("btn-voltar").addEventListener("click", () => navigate("/"));
	mostrarEstado(document.getElementById("folha-conteudo"), { tipo: "carregar" });

	await initFolha(folhaId);
}

async function initFolha(folhaId) {
	const sinal = sinalPagina();
	const conteudo = document.getElementById("folha-conteudo");
	const tentarOutraVez = { texto: "Tentar outra vez", acao: () => renderFolha(folhaId) };
	const irInicio = { texto: "Ir para o início", acao: () => navigate("/") };

	let folhaCarregada = null;
	try {
		folhaCarregada = await folhas.obter(folhaId);
	} catch (erro) {
		console.error("Erro ao carregar a folha:", erro);
		if (sinal.aborted) return;
		mostrarEstado(conteudo, { tipo: "erro", acoes: [tentarOutraVez, irInicio] });
		return;
	}
	if (sinal.aborted) return; // já se mudou de página

	if (!folhaCarregada) {
		document.getElementById("folha-titulo").textContent = "Folha não encontrada";
		mostrarEstado(conteudo, { tipo: "vazio", titulo: "Folha não encontrada", texto: "Pode ter sido apagada, ou o link está incompleto.", acoes: [irInicio] });
		return;
	}

	folhas.registarAbertura(folhaCarregada);

	// Tons definidos no editor da folha: é para eles que o "×" do balão volta
	guardarTonsDaFolha(folhaCarregada);

	// Preferências deste dispositivo para esta folha (tons, capos, o que se vê, último cântico)
	aplicarPrefsLocais(folhaCarregada, folhas.lerPreferencias(folhaCarregada.id));

	try {
		await abrirFolhaNoEstado(folhaCarregada);
		// Lê já todos os cânticos (vêm do pacote): o índice mostra-os todos e mudar de página é imediato
		const ids = [...new Set(folhaCarregada.momentos.flatMap(m => m.canticos.map(c => c.canticoId)))];
		await Promise.all(ids.map(id => carregarCantico(id).catch(erro => {
			console.error("Erro ao carregar o cântico", id, erro);
			return null;
		})));
	} catch (erro) {
		console.error("Erro ao carregar os cânticos da folha:", erro);
		if (sinal.aborted) return;
		mostrarEstado(conteudo, { tipo: "erro", acoes: [tentarOutraVez, irInicio] });
		return;
	}
	if (sinal.aborted) return;

	inicializarCabecalhoFolha();
	aplicarVisibilidadeFolha();
	montarLeitura(sinal);

	// Notação, acordes, o que se vê: volta a desenhar a página (o tamanho da letra é com o ui.js)
	document.addEventListener("preferencia-alterada", (e) => {
		if (e.detail?.chave === "tamanhoLetra") return;
		desenharPagina();
	}, { signal: sinal });
	document.addEventListener("visibilidade-folha-alterada", () => desenharPagina(), { signal: sinal });

	if (window.gtag) {
		gtag('event', 'page_view', {
			page_path: `/folha?id=${folhaId}`,
			page_title: document.title,
			folha_id: folhaId,
			folha_titulo: estadoFolha.folha.titulo
		});
	}
}

/** Lista das páginas (um cântico cada), sem os cânticos que já não existem */
function calcularPaginas() {
	const paginas = [];
	for (const momento of estadoFolha.folha.momentos) {
		const entradas = momento.canticos.filter(e => estadoFolha.canticosCache[e.canticoId]);
		entradas.forEach((entrada, j) => paginas.push({ momento, entrada, pos: j + 1, total: entradas.length }));
	}
	return paginas;
}

function chaveEntrada(p) {
	return p ? `${p.momento.id}|${p.entrada.canticoId}` : null;
}

function montarLeitura(sinal) {
	const app = document.getElementById("app");
	const corpo = document.getElementById("folha-corpo");
	const conteudo = document.getElementById("folha-conteudo");
	leitura.paginas = calcularPaginas();
	leitura.indiceFlutuante = null;

	if (leitura.paginas.length === 0) {
		mostrarEstado(conteudo, {
			tipo: "vazio", titulo: "Esta folha ainda não tem cânticos",
			texto: "Use o ✎ para os juntar.",
			acoes: [{ texto: "Editar folha", acao: abrirEditor }]
		});
		return;
	}

	// Volta ao cântico onde se estava da última vez
	const ultimo = leitura.paginas.findIndex(p => chaveEntrada(p) === estadoFolha.ultimo);
	leitura.atual = ultimo === -1 ? 0 : ultimo;

	corpo.classList.toggle("com-indice", true);

	const nav = document.createElement("div");
	nav.className = "nav-baixo";
	nav.innerHTML = `
		<button type="button" class="seta" data-ir="-1" title="Cântico anterior (←)" aria-label="Cântico anterior">‹</button>
		<button type="button" class="meio" id="btn-indice-folha" title="Índice da folha" aria-haspopup="true"><b></b><small></small></button>
		<button type="button" class="seta" data-ir="1" title="Cântico seguinte (→)" aria-label="Cântico seguinte">›</button>
	`;
	app.appendChild(nav);
	nav.querySelectorAll("[data-ir]").forEach(b => b.addEventListener("click", () => ir(leitura.atual + Number(b.dataset.ir))));
	nav.querySelector(".meio").addEventListener("click", alternarIndiceFlutuante);

	leitura.balao = criarBalao(app, {
		sinal,
		aoMudar: (semitons, capo) => {
			const { entrada } = leitura.paginas[leitura.atual];
			transporEntrada(entrada, semitons, capo, estadoFolha.canticosCache[entrada.canticoId]?.capo || 0);
			guardarPrefsLocais(estadoFolha.folha);
			desenharPagina();
		}
	});

	ligarGestos(corpo, (d) => ir(leitura.atual + d), sinal);
	// Zoom de dois dedos em toda a área do cântico (fora da barra, da navegação e do balão)
	ligarZoomLetra(document, sinal);

	// Tamanho da letra por cântico (ensaiado uma vez, já certo na missa); sem ele, usa-se o geral
	definirTamanhoProprio({
		obter: () => estadoFolha.tamanhos[chaveEntrada(leitura.paginas[leitura.atual])] ?? null,
		definir: (px) => {
			const chave = chaveEntrada(leitura.paginas[leitura.atual]);
			if (!chave) return;
			if (px === null) delete estadoFolha.tamanhos[chave];
			else estadoFolha.tamanhos[chave] = px;
			guardarPrefsLocais(estadoFolha.folha);
		}
	});

	definirMenuPagina({
		atalhos: [
			{ icone: "➦", texto: "Partilhar", acao: abrirJanelaPartilha },
			{ icone: "⤓", texto: "PDF", acao: abrirOverlayExportacao }
		],
		seccao: {
			titulo: "Esta folha",
			opcoes: [{ icone: "✎", texto: "Editar folha", sub: folhas.temCodigo(estadoFolha.folha) ? "Pede o código de edição" : "", acao: abrirEditor }]
		}
	});

	desenharPagina();
}

function ir(n) {
	if (n < 0 || n >= leitura.paginas.length || n === leitura.atual) return;
	const dir = n > leitura.atual ? 1 : -1;
	leitura.atual = n;
	leitura.balao?.fechar();
	fecharIndiceFlutuante();
	estadoFolha.ultimo = chaveEntrada(leitura.paginas[n]);
	guardarPrefsLocais(estadoFolha.folha);
	window.scrollTo(0, 0);
	desenharPagina(dir);
}

// =============================================================================
// SECÇÃO 4: Preferências deste dispositivo e menu "Mostrar"
// =============================================================================

// Tom definido no editor da folha (0 = tom original do cântico)
function chaveTom(momentoId, canticoId) {
	return `${momentoId}|${canticoId}`;
}

function guardarTonsDaFolha(folha) {
	estadoFolha.tonsDaFolha = {};
	estadoFolha.caposDaFolha = {};
	folha.momentos.forEach(momento => {
		momento.canticos.forEach(entrada => {
			estadoFolha.tonsDaFolha[chaveTom(momento.id, entrada.canticoId)] = entrada.tom || 0;
			estadoFolha.caposDaFolha[chaveTom(momento.id, entrada.canticoId)] = capoDaEntrada(entrada);
		});
	});
}

function tomDaFolha(momentoId, canticoId) {
	return estadoFolha.tonsDaFolha?.[chaveTom(momentoId, canticoId)] || 0;
}

function capoDaFolha(momentoId, canticoId) {
	return estadoFolha.caposDaFolha?.[chaveTom(momentoId, canticoId)] ?? null;
}

/** Grava as preferências deste dispositivo para a folha aberta */
export function guardarPrefsLocais(folha) {
	const prefs = {
		transposicoes: {},
		capos: {}
	};

	// Só se guardam o tom e o capo quando são diferentes do que o editor da folha definiu
	// (no capo, null = o capo do cântico)
	folha.momentos.forEach(momento => {
		momento.canticos.forEach(cantico => {
			if ((cantico.tom || 0) !== tomDaFolha(momento.id, cantico.canticoId)) {
				prefs.transposicoes[cantico.canticoId] = cantico.tom || 0;
			}
			if (capoDaEntrada(cantico) !== capoDaFolha(momento.id, cantico.canticoId)) {
				prefs.capos[cantico.canticoId] = capoDaEntrada(cantico);
			}
		});
	});

	// O que este dispositivo escolheu ver nesta folha (sem escolha: usa a predefinição da folha)
	if (Array.isArray(estadoFolha.ocultarLocal)) {
		prefs.ocultar = estadoFolha.ocultarLocal;
	}

	// O cântico onde se estava (ao reabrir a folha, volta-se a ele)
	if (estadoFolha.ultimo) prefs.ultimo = estadoFolha.ultimo;

	// O tamanho da letra de cada cântico (só os que foram ajustados)
	if (Object.keys(estadoFolha.tamanhos).length) prefs.tamanhos = { ...estadoFolha.tamanhos };

	folhas.gravarPreferencias(folha.id, prefs);
}

function aplicarPrefsLocais(folha, prefs) {
	estadoFolha.ocultarLocal = visibilidade.normalizar(prefs.ocultar, "folha");
	estadoFolha.ultimo = typeof prefs.ultimo === "string" ? prefs.ultimo : null;
	estadoFolha.tamanhos = {};
	if (prefs.tamanhos && typeof prefs.tamanhos === "object") {
		for (const [chave, px] of Object.entries(prefs.tamanhos)) {
			if (Number.isFinite(px) && px > 0) estadoFolha.tamanhos[chave] = px;
		}
	}

	if (prefs.transposicoes) {
		folha.momentos.forEach(momento => {
			momento.canticos.forEach(cantico => {
				if (prefs.transposicoes[cantico.canticoId] !== undefined) {
					cantico.tom = prefs.transposicoes[cantico.canticoId];
				}
			});
		});
	}

	if (prefs.capos) {
		folha.momentos.forEach(momento => {
			momento.canticos.forEach(cantico => {
				if (!(cantico.canticoId in prefs.capos)) return;
				const capo = prefs.capos[cantico.canticoId];
				if (capo === null) delete cantico.capo;
				else cantico.capo = capo;
			});
		});
	}
}

// O que a folha esconde por omissão (definido no editor da folha, igual para todos)
export function predefinicaoOcultarFolha(folha) {
	return visibilidade.normalizar(folha?.ocultar, "folha")
		?? [...visibilidade.OCULTAS_FOLHA_POR_OMISSAO];
}

// O que está escondido agora neste dispositivo
export function ocultarAtualFolha() {
	return estadoFolha.ocultarLocal ?? predefinicaoOcultarFolha(estadoFolha.folha);
}

// lista = escolha deste dispositivo; null = voltar à predefinição da folha ("Repor")
export function definirOcultarFolha(lista) {
	estadoFolha.ocultarLocal = lista === null ? null : visibilidade.normalizar(lista, "folha");
	guardarPrefsLocais(estadoFolha.folha);
	aplicarVisibilidadeFolha();
	document.dispatchEvent(new CustomEvent("visibilidade-folha-alterada"));
}

function aplicarVisibilidadeFolha() {
	visibilidade.aplicar(ocultarAtualFolha());
}

// =============================================================================
// SECÇÃO 5: Desenho da página, do índice e da navegação
// =============================================================================

/** Tom de uma entrada da folha como está agora (com as escolhas deste dispositivo) */
function tonalidadeDaEntrada(entrada) {
	const c = estadoFolha.canticosCache[entrada.canticoId];
	const tom = c.dados.meta.key || c.meta.tom;
	const capoOriginal = c.capo || 0;
	return { tom, capoOriginal, t: tonalidade({ tom, capoOriginal, semitons: entrada.tom || 0, capo: capoDaEntrada(entrada) }) };
}

/** "Tom: <b>Mi</b> (Dó · capo 4)" em HTML */
function tomEmHtml(t, notacao) {
	if (!t.soa) return "";
	const soa = escaparHtml(converterAcorde(t.soa, notacao));
	return t.capo
		? `Tom: <b>${soa}</b> (${escaparHtml(converterAcorde(t.formas, notacao))} · capo ${t.capo})`
		: `Tom: <b>${soa}</b>`;
}

function desenharPagina(dir = 0) {
	const conteudo = document.getElementById("folha-conteudo");
	if (!conteudo || !leitura.paginas.length) return; // a página já não está aberta
	const folha = estadoFolha.folha;
	const { momento, entrada, pos, total } = leitura.paginas[leitura.atual];
	const { meta, dados } = estadoFolha.canticosCache[entrada.canticoId];
	const desenho = preferencias.opcoesDesenho();
	const ocultas = new Set(ocultarAtualFolha());
	const { tom, capoOriginal, t } = tonalidadeDaEntrada(entrada);

	// Linha "autor · tom · categorias · ↗": só com o que está à vista
	const autor = dados.meta.author || meta.autor;
	const categorias = Array.isArray(meta.categorias) ? meta.categorias : [];
	const partes = [];
	if (autor && !ocultas.has("autor")) partes.push(`<span>${escaparHtml(autor)}</span>`);
	if (tom && !ocultas.has("tom")) partes.push(`<span>${tomEmHtml(t, desenho.notacao)}</span>`);
	if (categorias.length && !ocultas.has("categorias")) partes.push(`<span>${escaparHtml(categorias.join(" · "))}</span>`);
	const meta1 = partes.join("<span aria-hidden=\"true\">·</span>");

	const capa = leitura.atual === 0 ? htmlCapa(folha, "cabeca-folha") : "";
	conteudo.innerHTML = `
		${capa}
		<div class="momento-rotulo">${escaparHtml(momento.label)}${total > 1 ? ` <span>· ${pos} de ${total}</span>` : ""}</div>
		<h2 class="pagina-titulo">${escaparHtml(dados.meta.title || meta.titulo)}</h2>
		<div class="pagina-meta">${meta1}<button type="button" class="btn-abre-cantico" title="Abrir o cântico num separador novo">↗ Abrir</button></div>
		${entrada.notas ? `<div class="pagina-notas">📝 ${escaparHtml(entrada.notas)}</div>` : ""}
		<div class="pagina-letra cantico-letra">${renderizarCantico(dados, t.desvio, entrada.seccoes, { ...desenho, tom })}</div>
	`;
	conteudo.querySelector(".btn-abre-cantico").addEventListener("click", () => {
		window.open(`#/cantico?id=${encodeURIComponent(entrada.canticoId)}`, "_blank");
	});
	animarEntrada(conteudo, dir);
	const letra = conteudo.querySelector(".cantico-letra");
	requestAnimationFrame(() => ajustarTamanhoLetra(letra));

	// Navegação
	const nav = document.querySelector(".nav-baixo");
	if (nav) {
		nav.querySelector(".meio b").textContent = momento.label;
		nav.querySelector(".meio small").textContent = `${leitura.atual + 1} de ${leitura.paginas.length}`;
		nav.querySelector('[data-ir="-1"]').disabled = leitura.atual === 0;
		nav.querySelector('[data-ir="1"]').disabled = leitura.atual === leitura.paginas.length - 1;
	}

	// Índice ao lado (e o flutuante, se estiver aberto)
	desenharIndice(document.getElementById("folha-indice-lateral"), true);
	if (leitura.indiceFlutuante) desenharIndice(leitura.indiceFlutuante, false);

	// Balão: o cântico desta página; o "×" volta ao que está na folha
	const tomFolha = descreverTom(tonalidade({
		tom, capoOriginal,
		semitons: tomDaFolha(momento.id, entrada.canticoId),
		capo: capoDaFolha(momento.id, entrada.canticoId)
	}), desenho.notacao);
	leitura.balao?.configurar({
		titulo: dados.meta.title || meta.titulo,
		sub: `${momento.label}${tomFolha ? ` · na folha: ${tomFolha}` : ""}`,
		tom, capoOriginal,
		semitons: entrada.tom || 0,
		capo: capoDaEntrada(entrada),
		referencia: tomDaFolha(momento.id, entrada.canticoId),
		capoReferencia: capoDaFolha(momento.id, entrada.canticoId),
		notacao: desenho.notacao,
		visivel: desenho.mostrarAcordes
	});
}

/** Data e notas da folha (por cima do 1.º cântico, ou no topo do índice) */
function htmlCapa(folha, classe) {
	const data = dataPorExtenso(folha.data);
	if (!data && !folha.notas) return "";
	return `<div class="${classe}">${data ? `<b>${escaparHtml(data)}</b>` : ""}${data && folha.notas ? "\n" : ""}${escaparHtml(folha.notas || "")}</div>`;
}

function desenharIndice(contentor, comCapa) {
	if (!contentor) return;
	const notacao = preferencias.obter("notacao");
	let html = comCapa ? htmlCapa(estadoFolha.folha, "indice-capa") : "";
	let anterior = null;
	leitura.paginas.forEach((p, k) => {
		if (p.momento !== anterior) {
			html += `<div class="indice-grupo">${escaparHtml(p.momento.label)}</div>`;
			anterior = p.momento;
		}
		const { meta, dados } = estadoFolha.canticosCache[p.entrada.canticoId];
		const { t } = tonalidadeDaEntrada(p.entrada);
		html += `<button type="button" class="indice-item${k === leitura.atual ? " atual" : ""}" data-k="${k}"${k === leitura.atual ? ' aria-current="true"' : ""}>
			<small>${k + 1}</small><span class="indice-titulo">${escaparHtml(dados.meta.title || meta.titulo)}</span>
			<span class="indice-tom">${escaparHtml(converterAcorde(t.soa, notacao))}</span></button>`;
	});
	const scroll = contentor.scrollTop;
	contentor.innerHTML = html;
	contentor.scrollTop = scroll;
	contentor.querySelectorAll("[data-k]").forEach(b => b.addEventListener("click", () => ir(Number(b.dataset.k))));

	// O atual fica à vista (sem mexer na página)
	const atual = contentor.querySelector(".atual");
	if (atual && (atual.offsetTop < contentor.scrollTop || atual.offsetTop + atual.offsetHeight > contentor.scrollTop + contentor.clientHeight)) {
		contentor.scrollTop = atual.offsetTop - contentor.clientHeight / 2;
	}
}

function indiceAoLado() {
	const lateral = document.getElementById("folha-indice-lateral");
	return Boolean(lateral && getComputedStyle(lateral).display !== "none");
}

let _libertarIndice = null;

function alternarIndiceFlutuante() {
	if (indiceAoLado()) return; // já está à vista
	if (leitura.indiceFlutuante) {
		fecharIndiceFlutuante();
		return;
	}
	leitura.balao?.fechar();
	const caixa = document.createElement("div");
	caixa.className = "indice-flutuante";
	caixa.setAttribute("role", "dialog");
	caixa.setAttribute("aria-label", "Índice da folha");
	document.getElementById("app").appendChild(caixa);
	leitura.indiceFlutuante = caixa;
	desenharIndice(caixa, false);
	_libertarIndice = abrirCamada(fecharIndiceFlutuante);
	document.getElementById("btn-indice-folha")?.setAttribute("aria-expanded", "true");
	caixa.querySelector(".atual")?.focus({ preventScroll: true });

	// Tocar fora fecha
	const fora = (e) => {
		if (!caixa.contains(e.target) && !e.target.closest("#btn-indice-folha")) fecharIndiceFlutuante();
	};
	document.addEventListener("pointerdown", fora, { capture: true, signal: sinalPagina() });
	caixa._fora = fora;
}

function fecharIndiceFlutuante() {
	const caixa = leitura.indiceFlutuante;
	if (!caixa) return;
	leitura.indiceFlutuante = null;
	document.removeEventListener("pointerdown", caixa._fora, { capture: true });
	caixa.remove();
	document.getElementById("btn-indice-folha")?.setAttribute("aria-expanded", "false");
	_libertarIndice?.();
	_libertarIndice = null;
}

// =============================================================================
// SECÇÃO 6: Editar e partilhar
// =============================================================================

async function abrirEditor() {
	const folha = estadoFolha.folha;
	const resultado = await folhas.autorizarEdicao(folha);
	if (resultado.sucesso) {
		navigate("/editor-folha", { id: folha.id });
	} else if (!resultado.cancelado) {
		await avisar(resultado.erro || "Não foi possível autenticar.");
	}
}

let _janelaPartilha = null;

function abrirJanelaPartilha() {
	const folha = estadoFolha.folha;
	const codigoGuardado = folhas.codigos.guardado(folha);
	const admin = dbApi.isAdminAuthenticated();
	const privada = !folhas.temCodigo(folha);
	const podeMudarTipo = privada || Boolean(codigoGuardado) || admin;

	const opcaoTipo = (tipo, nome, descricao) => `
		<div class="opcao-partilha ${folha.tipo === tipo ? "opcao-selecionada" : ""}">
			<div class="opcao-info">
				<h3>${nome}</h3>
				<p>${descricao}</p>
			</div>
			<button class="btn-opcao-partilha" data-tipo="${tipo}" ${folha.tipo === tipo ? "disabled" : ""}>
				${folha.tipo === tipo ? "✓ Atual" : `Tornar ${nome.toLowerCase()}`}
			</button>
		</div>`;

	const html = `
		<div class="painel-corpo">
			${podeMudarTipo ? `
				${opcaoTipo("privada", "Privada", "Só neste dispositivo")}
				${opcaoTipo("partilhada", "Partilhada", "Quem tem o link vê; quem tem o código edita")}
				${opcaoTipo("publica", "Pública", "Todos veem na página inicial (só o admin)")}
			` : ""}

			${!privada ? `
				<div class="secao-compartilhamento">
					<h3>Partilhar esta folha</h3>
					<div class="grupo-link">
						<div class="link-container">
							<input type="text" id="inp-link-partilha" readonly value="${escaparHtml(folhas.linkPartilha(folha.id))}" aria-label="Link da folha">
							<button id="btn-copiar-link" class="btn-secundario">Copiar</button>
						</div>
						${navigator.share ? `<button id="btn-partilhar-link" class="btn-secundario">➦ Enviar…</button>` : ""}
					</div>
					<div class="grupo-qrcode">
						<div class="container-qrcode"><img class="qrcode-imagem" alt="QR code do link da folha" src="${escaparHtml(urlQRCode(folhas.linkPartilha(folha.id)))}"></div>
					</div>
				</div>

				${codigoGuardado || admin ? `
					<div class="secao-codigo">
						<h3>Código de edição</h3>
						${codigoGuardado ? `
							<div class="grupo-codigo-edicao">
								<div class="codigo-container">
									<input type="text" id="inp-codigo-edicao" readonly value="${escaparHtml(codigoGuardado)}" aria-label="Código de edição">
									<button id="btn-copiar-codigo" class="btn-secundario">Copiar</button>
								</div>
								<button id="btn-esquecer-codigo" class="btn-secundario">Esquecer neste dispositivo</button>
							</div>
						` : ""}
						<div class="editar-codigo">
							<p>Ao mudar o código, o antigo deixa de servir.</p>
							<button id="btn-alterar-codigo" class="btn-secundario">Mudar código${!codigoGuardado && admin ? " (admin)" : ""}</button>
						</div>
					</div>
				` : ""}

				<div class="secao-copiar">
					<h3>Guardar nesta app</h3>
					<p>Cria uma cópia privada desta folha neste dispositivo.</p>
					<button id="btn-copiar-folha-privada" class="btn-primario">⬇ Guardar cópia</button>
				</div>
			` : ""}
		</div>
	`;

	if (_janelaPartilha?.aberta) _janelaPartilha.fechar();
	const janela = abrirJanela({ titulo: "Partilhar folha", conteudo: html, id: "janela-partilha" });
	_janelaPartilha = janela;
	const corpo = janela.corpo;
	const reabrir = async () => { await janela.fechar(); abrirJanelaPartilha(); };

	corpo.querySelectorAll(".btn-opcao-partilha:not([disabled])").forEach(btn => {
		btn.addEventListener("click", async () => {
			if (await alterarTipoFolha(btn.dataset.tipo)) reabrir();
		});
	});

	corpo.querySelector("#btn-copiar-link")?.addEventListener("click", () => copiarTexto(corpo.querySelector("#inp-link-partilha").value, "Link copiado"));
	corpo.querySelector("#btn-partilhar-link")?.addEventListener("click", () => partilharLink(folhas.linkPartilha(folha.id), folha.titulo));
	corpo.querySelector("#btn-copiar-codigo")?.addEventListener("click", () => copiarTexto(corpo.querySelector("#inp-codigo-edicao").value, "Código copiado"));

	corpo.querySelector("#btn-esquecer-codigo")?.addEventListener("click", async () => {
		const sim = await confirmar({
			titulo: "Esquecer o código?",
			mensagem: "Este dispositivo deixa de saber o código desta folha. Para editar, vai ter de o introduzir de novo.",
			botao: "Esquecer"
		});
		if (!sim) return;
		folhas.codigos.esquecer(folha);
		reabrir();
	});

	corpo.querySelector("#btn-alterar-codigo")?.addEventListener("click", async () => {
		const novoCodigo = await folhas.codigos.pedirNovo("Novo código de edição");
		if (novoCodigo === null) return;
		const resultado = await folhas.codigos.alterar(folha, novoCodigo);
		if (resultado.sucesso) {
			await avisar(`Novo código: ${resultado.codigo}`, { titulo: "Código alterado" });
			reabrir();
		} else {
			await avisar("Não foi possível alterar o código: " + (resultado.erro || "erro desconhecido"));
		}
	});

	corpo.querySelector("#btn-copiar-folha-privada")?.addEventListener("click", async () => {
		const copia = folhas.copiarParaPrivada(estadoFolha.folha);
		if (!copia) return;
		await janela.fechar();
		notificar("Cópia guardada");
		navigate("/editor-folha", { id: copia.id });
	});
}

/** Muda o tipo da folha aberta. Devolve true se mudou. */
async function alterarTipoFolha(novoTipo) {
	const folha = estadoFolha.folha;
	if (folha.tipo === novoTipo) return false;

	const resultado = await folhas.mudarTipo(folha, novoTipo);
	if (!resultado.sucesso) {
		if (resultado.erro !== "Operação cancelada.") await avisar("Não foi possível mudar o tipo: " + (resultado.erro || "erro desconhecido"));
		return false;
	}

	// Mantém as preferências locais (tons, o que se vê) na folha no novo tipo
	const novaFolha = resultado.folha || { ...folha, tipo: novoTipo };
	aplicarPrefsLocais(novaFolha, folhas.lerPreferencias(novaFolha.id));
	estadoFolha.folha = novaFolha;
	leitura.paginas = calcularPaginas();
	inicializarCabecalhoFolha();
	desenharPagina();
	notificar("Tipo da folha alterado");
	return true;
}

// =============================================================================
// SECÇÃO 7: Barra de cima
// =============================================================================

const NOMES_TIPO = { privada: "Privada", partilhada: "Partilhada", publica: "Pública" };

function inicializarCabecalhoFolha() {
	const folha = estadoFolha.folha;
	const n = folha.momentos.reduce((s, m) => s + m.canticos.length, 0);

	document.getElementById("folha-titulo").textContent = folha.titulo;
	document.title = folha.titulo;
	document.getElementById("folha-sub").textContent =
		[NOMES_TIPO[folha.tipo], `${n} ${n === 1 ? "cântico" : "cânticos"}`].filter(Boolean).join(" · ");

	const editar = document.getElementById("btn-editar-folha");
	if (editar && !editar.dataset.ligado) {
		editar.dataset.ligado = "1";
		editar.hidden = false;
		editar.addEventListener("click", abrirEditor);
	}
}
