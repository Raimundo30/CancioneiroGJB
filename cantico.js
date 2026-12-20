// cantico.js — Página de um cântico (fase 6a)
//   Barra: ← · ✎ (admin) · ⋮
//   Navegação em baixo: ‹ ≡ Índice · n de N › (segue o índice dos cânticos); deslizar e ← → também
//   Balão de tom e capo em baixo à direita (escolha guardada neste dispositivo, por cântico)

import { getRoute, navigate, sinalPagina } from "./router.js";
import { dbApi } from "./db-init.js";
import { preferencias, visibilidade } from "./preferencias.js";
import { parseChordPro, renderizarCantico, lerCapo, tonalidade, descreverTom, converterAcorde, escaparHtml } from "./parser.js";
import {
	abrirPainel, ajustarTamanhoLetra, mostrarEstado, criarBalao, ligarGestos, ligarZoomLetra,
	animarEntrada, definirMenuPagina, partilharLink, avisar
} from "./ui.js";
import { Pesquisa } from "./pesquisa.js";

// Direção da última mudança (‹ ou ›), para a animação da página seguinte
let _direcao = 0;

export async function renderCantico(canticoIdParam) {
	const app = document.getElementById("app");
	if (!app) return;

	const { params } = getRoute();
	const canticoId = canticoIdParam || params.get("id");

	app.innerHTML = `
		<header class="barra">
			<button type="button" class="icone" id="btn-voltar" title="Voltar">←</button>
			<div class="barra-titulo"></div>
			<button type="button" class="icone admin oculto" id="btn-editar-cantico" title="Editar cântico">✎</button>
			<button type="button" class="icone" id="btn-menu" title="Menu" aria-haspopup="dialog">⋮</button>
		</header>
		<div class="leitura-corpo" id="cantico-corpo">
			<main class="leitura-pagina" id="cantico-conteudo"></main>
		</div>
	`;
	document.getElementById("btn-voltar").addEventListener("click", () => navigate("/"));
	app.querySelectorAll(".admin").forEach(el => el.classList.toggle("oculto", !dbApi.isAdminAuthenticated()));
	mostrarEstado(document.getElementById("cantico-conteudo"), { tipo: "carregar" });

	await initCantico(canticoId);
}

async function initCantico(canticoId) {
	const sinal = sinalPagina();
	const conteudo = document.getElementById("cantico-conteudo");
	const irInicio = { texto: "Ir para o início", acao: () => navigate("/") };
	const naoEncontrado = () => (document.title = "Cântico não encontrado", mostrarEstado(conteudo, {
		tipo: "vazio", titulo: "Cântico não encontrado",
		texto: "Pode ter sido apagado, ou o link está incompleto.", acoes: [irInicio]
	}));
	const direcao = _direcao;
	_direcao = 0;

	if (!canticoId) {
		naoEncontrado();
		return;
	}

	let indice, docData;
	try {
		indice = await dbApi.carregarIndice();
		if (sinal.aborted) return; // já se mudou de página
		if (!indice.some(c => c.id === canticoId)) {
			naoEncontrado();
			return;
		}
		docData = await dbApi.carregarCantico(canticoId);
	} catch (erro) {
		console.error("Erro ao carregar o cântico:", erro);
		if (sinal.aborted) return;
		mostrarEstado(conteudo, { tipo: "erro", acoes: [{ texto: "Tentar outra vez", acao: () => renderCantico(canticoId) }, irInicio] });
		return;
	}
	if (sinal.aborted) return;
	if (!docData) {
		naoEncontrado();
		return;
	}

	const meta = indice.find(c => c.id === canticoId);
	const dados = parseChordPro(docData.conteudoChordPro);
	// tomOriginal e capoOriginal: o tom das formas escritas e o capo do cântico
	const tomOriginal = dados.meta.key || meta.tom;
	const capoOriginal = lerCapo(dados.meta.capo || docData.capo);
	const titulo = dados.meta.title || meta.titulo;
	document.title = titulo;

	const pagina = { canticoId, indice, meta, dados, tomOriginal, capoOriginal, titulo };
	const app = document.getElementById("app");
	const posicao = indice.findIndex(c => c.id === canticoId);

	// Navegação: ‹ ≡ Índice · n de N ›
	const nav = document.createElement("div");
	nav.className = "nav-baixo";
	nav.innerHTML = `
		<button type="button" class="seta" data-ir="-1" title="Cântico anterior (←)" aria-label="Cântico anterior">‹</button>
		<button type="button" class="meio" title="Índice dos cânticos"><b>≡ Índice</b><small>${posicao + 1} de ${indice.length}</small></button>
		<button type="button" class="seta" data-ir="1" title="Cântico seguinte (→)" aria-label="Cântico seguinte">›</button>
	`;
	app.appendChild(nav);
	const mover = (d) => {
		const destino = indice[posicao + d];
		if (!destino) return;
		_direcao = d;
		navigate("/cantico", { id: destino.id });
	};
	nav.querySelector('[data-ir="-1"]').disabled = posicao <= 0;
	nav.querySelector('[data-ir="1"]').disabled = posicao === -1 || posicao >= indice.length - 1;
	nav.querySelectorAll("[data-ir]").forEach(b => b.addEventListener("click", () => mover(Number(b.dataset.ir))));
	nav.querySelector(".meio").addEventListener("click", () => abrirIndice(canticoId, indice));

	// Balão de tom e capo (guardado por cântico, neste dispositivo)
	pagina.balao = criarBalao(app, {
		sinal,
		aoMudar: (semitons, capo) => {
			if (semitons !== preferencias.obterTransposicao(canticoId)) preferencias.definirTransposicao(canticoId, semitons);
			if (capo !== (preferencias.obterCapo(canticoId) ?? capoOriginal)) preferencias.definirCapo(canticoId, capo, capoOriginal);
		}
	});

	ligarGestos(document.getElementById("cantico-corpo"), mover, sinal);
	ligarZoomLetra(document, sinal); // em toda a área do cântico (fora da barra, da navegação e do balão)

	definirMenuPagina({
		atalhos: [{ icone: "➦", texto: "Partilhar", acao: () => partilharLink(location.href, titulo) }],
		seccao: {
			titulo: "Este cântico",
			opcoes: [{ icone: "✎", texto: "Editar cântico", get visivel() { return dbApi.isAdminAuthenticated(); }, acao: () => editar(canticoId) }]
		}
	});

	document.getElementById("btn-editar-cantico")?.addEventListener("click", () => editar(canticoId));

	desenhar(pagina, direcao);

	// Notação, acordes, o que se vê, tom e capo: volta a desenhar (o tamanho da letra é com o ui.js)
	document.addEventListener("preferencia-alterada", (e) => {
		if (e.detail?.chave === "tamanhoLetra") return;
		desenhar(pagina);
	}, { signal: sinal });
	document.addEventListener("transposicao-alterada", () => desenhar(pagina), { signal: sinal });

	// Google Analytics: envia evento de page_view depois de carregar dados
	if (window.gtag) {
		gtag('event', 'page_view', {
			page_path: `/cantico?id=${canticoId}`,
			page_title: document.title,
			cantico_id: canticoId,
			cantico_titulo: titulo
		});
	}
}

// -----------------------------------------------------------------------------
// Desenho
// -----------------------------------------------------------------------------

function desenhar(pagina, dir = 0) {
	const conteudo = document.getElementById("cantico-conteudo");
	if (!conteudo) return; // a página já não está aberta
	const { canticoId, meta, dados, tomOriginal, capoOriginal, titulo } = pagina;

	const desenho = preferencias.opcoesDesenho();
	const ocultas = new Set(aplicarVisibilidadeCantico());
	const semitons = preferencias.obterTransposicao(canticoId);
	const capo = preferencias.obterCapo(canticoId); // null = o capo do cântico
	const t = tonalidade({ tom: tomOriginal, capoOriginal, semitons, capo });

	// Linha "autor · tom · categorias": só com o que está à vista
	const subtitulo = dados.meta.subtitle || meta.subtitulo;
	const autor = dados.meta.author || meta.autor;
	const categorias = Array.isArray(meta.categorias) ? meta.categorias : [];
	const partes = [];
	if (autor && !ocultas.has("autor")) partes.push(`<span>${escaparHtml(autor)}</span>`);
	if (t.soa && !ocultas.has("tom")) {
		const soa = escaparHtml(converterAcorde(t.soa, desenho.notacao));
		partes.push(`<span>Tom: <b>${soa}</b>${t.capo ? ` (${escaparHtml(converterAcorde(t.formas, desenho.notacao))} · capo ${t.capo})` : ""}</span>`);
	}
	if (categorias.length && !ocultas.has("categorias")) partes.push(`<span>${escaparHtml(categorias.join(" · "))}</span>`);

	conteudo.innerHTML = `
		<h2 class="pagina-titulo">${escaparHtml(titulo)}</h2>
		${subtitulo ? `<div class="pagina-subtitulo">${escaparHtml(subtitulo)}</div>` : ""}
		${partes.length ? `<div class="pagina-meta">${partes.join('<span aria-hidden="true">·</span>')}</div>` : ""}
		<div class="pagina-letra cantico-letra">${renderizarCantico(dados, t.desvio, null, { ...desenho, tom: tomOriginal })}</div>
	`;
	animarEntrada(conteudo, dir);
	const letra = conteudo.querySelector(".cantico-letra");
	requestAnimationFrame(() => ajustarTamanhoLetra(letra));

	pagina.balao.configurar({
		titulo,
		sub: `Original: ${descreverTom(tonalidade({ tom: tomOriginal, capoOriginal }), desenho.notacao)}`,
		tom: tomOriginal, capoOriginal, semitons, capo,
		referencia: 0, capoReferencia: null,
		notacao: desenho.notacao,
		visivel: desenho.mostrarAcordes
	});
}

// O que se vê na página do cântico (menu "Mostrar"): uma escolha para todos os cânticos
function aplicarVisibilidadeCantico() {
	const ocultar = visibilidade.normalizar(preferencias.obter("ocultarCantico"), "cantico") || [];
	visibilidade.aplicar(ocultar);
	return ocultar;
}

// -----------------------------------------------------------------------------
// Índice e edição
// -----------------------------------------------------------------------------

// Índice: painel com a pesquisa; o cântico atual fica marcado
function abrirIndice(canticoId, indice) {
	const contentor = document.createElement("div");
	contentor.className = "ui-pesquisa";
	abrirPainel({ titulo: "Índice", id: "painel-indice", conteudo: contentor });
	new Pesquisa(contentor, indice, (cantico) => navigate("/cantico", { id: cantico.id }));

	const itemAtual = contentor.querySelector(`[data-cantico-id="${CSS.escape(canticoId)}"]`);
	if (itemAtual) {
		itemAtual.classList.add("cantico-atual");
		itemAtual.setAttribute("aria-current", "true");
		itemAtual.scrollIntoView({ behavior: "instant", block: "center" });
	}
}

function editar(canticoId) {
	if (dbApi.isAdminAuthenticated()) {
		navigate("/editor-cantico", { id: canticoId });
	} else {
		avisar("Só o administrador pode editar cânticos.");
	}
}
