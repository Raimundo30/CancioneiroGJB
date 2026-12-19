// cantico.js — Página de um cântico

import { getRoute, navigate, sinalPagina } from "./router.js";
import { dbApi } from "./db-init.js";
import { preferencias, visibilidade } from "./preferencias.js";
import { parseChordPro, renderizarCantico, converterAcorde } from "./parser.js";
import { abrirPainel, ajustarTamanhoLetra } from "./ui.js";
import { Pesquisa } from "./pesquisa.js";

export async function renderCantico(canticoIdParam) {
	const app = document.getElementById("app");
	if (!app) return;

	const { params } = getRoute();
	const canticoId = canticoIdParam || params.get("id");

	app.innerHTML = `
		<header class="header-grid">
			<div class="header-info">
				<button id="btn-voltar" class="btn-transparente btn-voltar">← Voltar</button>
				
				<h1 id="cantico-titulo">A carregar...</h1>
				<h2 id="cantico-subtitulo"></h2>
				
				<div id="cantico-meta">
					<span id="cantico-autor"></span>
					<span id="cantico-tom"></span>
					<span id="cantico-categorias"></span>					
				</div>
			</div>

			<div class="btn-header btn-normal">
				<button id="btn-definicoes" title="Definições">⚙</button>
				<button id="btn-exportar-cantico" title="Exportar cântico">⤓</button>
				<button id="btn-partilhar-cantico" title="Partilhar cântico">➦</button>
				<button id="btn-editar-cantico" title="Editar cântico" class="admin oculto">✎</button>
				<nav-comp id="nav-comp"></nav-comp>
			</div>
		</header>

		<main id="cantico-conteudo">
			<div class="btn-main btn-normal">
				<!-- Componente de transposição -->
				<transp-comp id="transp-comp" class="transp-comp oculto"></transp-comp>
			</div>
			<div id="cantico-letra" class="cantico-letra"> <!-- Preenchido pelo cantico.js --> </div>
		</main>
	`;

	await initCantico(canticoId);
}

async function initCantico(canticoIdParam) {
	const sinal = sinalPagina();
	// Lê o id do cântico da URL (ex: cantico?id=001)
	const { params } = getRoute();
	const canticoId = canticoIdParam || params.get("id");

	if (!canticoId) {
		document.getElementById("cantico-titulo").textContent = "Cântico não encontrado.";
		return;
	}

	// Carrega o índice do Firestore
	const indice = await dbApi.carregarIndice();
	if (sinal.aborted) return; // já se mudou de página
	const meta   = indice.find(c => c.id === canticoId);

	if (!meta) {
		document.getElementById("cantico-titulo").textContent = "Cântico não encontrado.";
		return;
	}

	// Carrega os detalhes do cântico do Firestore
	const docData = await dbApi.carregarCantico(canticoId);
	if (sinal.aborted) return;
	if (!docData) {
		document.getElementById("cantico-titulo").textContent = "Erro ao carregar ficheiro.";
		return;
	}

	// Faz parse
	const dadosCantico = parseChordPro(docData.conteudoChordPro);
	const tomOriginal  = dadosCantico.meta.key || meta.tom;

	aplicarVisibilidadeCantico();
	preencheHeader(dadosCantico, meta, tomOriginal);
	registaEventos(canticoId, indice);

	// Renderiza a letra pela primeira vez
	atualizaCantico(dadosCantico, canticoId, tomOriginal);

	// Re-renderiza quando a preferência de mostrarAcordes, a notação ou o que se vê é alterado
	document.addEventListener("preferencia-alterada", () => {
		aplicarVisibilidadeCantico();
		atualizaCantico(dadosCantico, canticoId, tomOriginal);
		preencheHeader(dadosCantico, meta, tomOriginal);
	}, { signal: sinal });

	// Re-renderiza quando a transposição é alterada
	document.addEventListener("transposicao-alterada", () => {
		atualizaCantico(dadosCantico, canticoId, tomOriginal);
	}, { signal: sinal });

	// Botão voltar
	document.getElementById("btn-voltar").addEventListener("click", () => {
		navigate("/");
	});

	// Google Analytics: envia evento de page_view depois de carregar dados
	if (window.gtag) {
		gtag('event', 'page_view', {
			page_path: `/cantico?id=${canticoId}`,
			page_title: document.title,
			cantico_id: canticoId,
			cantico_titulo: dadosCantico.meta.title || meta.titulo
		});
	}
}

// -----------------------------------------------------------------------------
// SECÇÃO 2: Renderização da letra
// -----------------------------------------------------------------------------

/**
 * Renderiza o cântico completo no elemento #cantico-letra.
 *
 * @param {object} dadosCantico - Resultado do parseChordPro()
 * @param {string} canticoId
 */
function atualizaCantico(dadosCantico, canticoId, tomOriginal) {
	const container = document.getElementById("cantico-letra");
    if (!container) return; // Página já não está ativa / DOM removido

	const desenho  = preferencias.opcoesDesenho();
	const semitons = preferencias.obterTransposicao(canticoId);

	// Transposição (o componente mostra o tom e desliga o "Repor" sozinho)
	const transp = document.getElementById("transp-comp");
	if (!transp) return;
	transp.classList.toggle("oculto", !desenho.mostrarAcordes);
	transp.configurar({ tom: tomOriginal, semitons, referencia: 0, notacao: desenho.notacao });

	// Renderiza cântico
	container.innerHTML = renderizarCantico(dadosCantico, semitons, null, desenho);
	
	// Executa depois de renderizar (o "resize" é um só para toda a app: ver ui.js)
	requestAnimationFrame(() => ajustarTamanhoLetra(container));
}

// O que se vê na página do cântico (menu "Mostrar"): uma escolha para todos os cânticos
function aplicarVisibilidadeCantico() {
	const ocultar = visibilidade.normalizar(preferencias.obter("ocultarCantico"), "cantico") || [];
	visibilidade.aplicar(ocultar);
	return ocultar;
}

// -----------------------------------------------------------------------------
// SECÇÃO 3: funções de inicialização e eventos
// -----------------------------------------------------------------------------

function registaEventos(canticoId, indice) {
	const currentIndex = indice.findIndex(c => c.id === canticoId);

	// Navegação
	const nav = document.getElementById("nav-comp");
	const btnAnterior = nav?.querySelector("#btn-anterior");
	const btnSeguinte = nav?.querySelector("#btn-seguinte");
	const btnIndice   = nav?.querySelector("#btn-indice");

	if (btnAnterior && btnSeguinte && btnIndice) {
		btnAnterior.title = "Cântico anterior";
		btnSeguinte.title = "Cântico seguinte";
		btnIndice.title = "Índice de cânticos";

		if (currentIndex <= 0) {
			btnAnterior.disabled = true;
		} else {
			btnAnterior.addEventListener("click", () => navigate("/cantico", { id: indice[currentIndex - 1].id }));
		}

		if (currentIndex === -1 || currentIndex >= indice.length - 1) {
			btnSeguinte.disabled = true;
		} else {
			btnSeguinte.addEventListener("click", () => navigate("/cantico", { id: indice[currentIndex + 1].id }));
		}

		btnIndice.addEventListener("click", () => abrirIndice(canticoId, indice));
	}

	// Transposição: o componente diz o valor novo; a preferência guarda-o e avisa a página
	document.getElementById("transp-comp")?.addEventListener("transposicao", (e) => {
		preferencias.definirTransposicao(canticoId, e.detail.semitons);
	});

	// Editar cântico
	document.getElementById("btn-editar-cantico")?.addEventListener("click", () => {
		if (dbApi.isAdminAuthenticated()) {
			navigate("/editor-cantico", { id: canticoId });
		} else {
			alert("Autenticação necessária para editar cânticos.");
		}
	});
}

// Índice: painel lateral com a pesquisa; o cântico atual fica marcado
function abrirIndice(canticoId, indice) {
	const contentor = document.createElement("div");
	contentor.className = "ui-pesquisa";
	abrirPainel({ titulo: "Índice", id: "painel-indice", conteudo: contentor });
	new Pesquisa(contentor, indice, (cantico) => navigate("/cantico", { id: cantico.id }));

	const itemAtual = contentor.querySelector(`[data-cantico-id="${CSS.escape(canticoId)}"]`);
	if (itemAtual) {
		itemAtual.classList.add("cantico-atual");
		itemAtual.scrollIntoView({ behavior: "instant", block: "center" });
	}
}

function preencheHeader(dadosCantico, meta, tomOriginal) {
	const canticoMeta = document.getElementById("cantico-meta");
	if (!canticoMeta) return;
	const notacao     = preferencias.obter("notacao");
	const ocultar     = visibilidade.normalizar(preferencias.obter("ocultarCantico"), "cantico") || [];

	// Preenche o cabeçalho
	const tituloEl = document.getElementById("cantico-titulo");
	tituloEl.textContent    = dadosCantico.meta.title || meta.titulo;
	document.title = dadosCantico.meta.title || meta.titulo;

	const subtituloEl = document.getElementById("cantico-subtitulo");
	const subtitulo = dadosCantico.meta.subtitle || meta.subtitulo;
	subtituloEl.textContent = subtitulo ? `(${subtitulo})` : "";

	// Linha "autor · tom · categorias": só com o que está visível, para não sobrar nenhum " · "
	const autorEl = document.getElementById("cantico-autor");
	const tomEl = document.getElementById("cantico-tom");
	const categoriasEl = document.getElementById("cantico-categorias");
	autorEl.textContent = dadosCantico.meta.author || meta.autor || "";
	tomEl.textContent = `Tom: ${converterAcorde(tomOriginal, notacao)}`;
	categoriasEl.textContent = Array.isArray(meta.categorias) ? meta.categorias.join(" · ") : "";

	// Os três elementos ficam sempre na página (escondidos ou não); os " · " só entre os visíveis
	const nos = [];
	let visiveis = 0;
	for (const [chave, el] of [["autor", autorEl], ["tom", tomEl], ["categorias", categoriasEl]]) {
		const visivel = el.textContent !== "" && !ocultar.includes(chave);
		el.hidden = !visivel;
		if (visivel && visiveis++ > 0) nos.push(document.createTextNode(" · "));
		nos.push(el);
	}
	canticoMeta.replaceChildren(...nos);
}